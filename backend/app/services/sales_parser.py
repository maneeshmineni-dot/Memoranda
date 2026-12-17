import csv
import hashlib
import io
import re
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import openpyxl
import pymupdf
from docx import Document as DocxDocument

SUPPORTED_EXTENSIONS = {".csv", ".xlsx", ".xlsm", ".pdf", ".docx", ".md", ".txt"}
TABULAR_ROWS_PER_CHUNK = 12
TEXT_CHUNK_SIZE = 900
TEXT_CHUNK_OVERLAP = 150


@dataclass
class ParsedChunk:
    chunk_index: int
    content: str
    token_estimate: int
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass
class ParsedSalesFile:
    source_type: str
    content_hash: str
    row_count: int | None
    metadata: dict[str, Any]
    chunks: list[ParsedChunk]


def compute_sha256(raw_bytes: bytes) -> str:
    return hashlib.sha256(raw_bytes).hexdigest()


def _estimate_tokens(text: str) -> int:
    return max(1, len(text) // 4)


def _try_float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip()
    if not text:
        return None
    cleaned = re.sub(r"[$€£₹,\s]", "", text)
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def _summarize_table(
    filename: str,
    sheet_name: str,
    headers: list[str],
    rows: list[dict[str, str]],
) -> str:
    lines = [
        f"Sales Dataset Summary | File: {filename} | Sheet: {sheet_name}",
        f"Total Rows: {len(rows)} | Columns: {', '.join(headers)}",
    ]

    for col in headers:
        values = [r.get(col, "").strip() for r in rows if r.get(col, "").strip()]
        if not values:
            continue
        nums = [_try_float(v) for v in values]
        valid_nums = [n for n in nums if n is not None]
        # Treat column as numeric if >= 80% of non-empty values parse as numbers and not an ID/date-like column
        if valid_nums and len(valid_nums) >= 0.8 * len(values) and not re.search(r"(id|phone|zip|code|date)$", col, re.I):
            total = sum(valid_nums)
            avg = total / len(valid_nums)
            lines.append(
                f"Metric '{col}': count={len(valid_nums)}, sum={total:,.2f}, avg={avg:,.2f}, "
                f"min={min(valid_nums):,.2f}, max={max(valid_nums):,.2f}"
            )
        else:
            counts = Counter(values)
            if 1 <= len(counts) <= 12:
                top_str = ", ".join(f"{k} ({v})" for k, v in counts.most_common(8))
                lines.append(f"Dimension '{col}': {top_str}")

    return "\n".join(lines)


def _chunk_tabular_rows(
    filename: str,
    sheet_name: str,
    headers: list[str],
    rows: list[dict[str, str]],
    start_chunk_index: int,
) -> list[ParsedChunk]:
    chunks: list[ParsedChunk] = []
    if not rows:
        return chunks

    summary_text = _summarize_table(filename, sheet_name, headers, rows)
    chunks.append(
        ParsedChunk(
            chunk_index=start_chunk_index,
            content=summary_text,
            token_estimate=_estimate_tokens(summary_text),
            metadata={
                "filename": filename,
                "sheet": sheet_name,
                "chunk_kind": "dataset_summary",
                "row_count": len(rows),
            },
        )
    )

    idx = start_chunk_index + 1
    for start in range(0, len(rows), TABULAR_ROWS_PER_CHUNK):
        batch = rows[start : start + TABULAR_ROWS_PER_CHUNK]
        row_start = start + 1
        row_end = start + len(batch)
        formatted_rows = [f"File: {filename} | Sheet: {sheet_name} | Rows {row_start}-{row_end}"]
        for offset, row in enumerate(batch, start=row_start):
            pairs = [f"{h}: {row[h]}" for h in headers if row.get(h, "").strip()]
            if pairs:
                formatted_rows.append(f"Row {offset}: " + " | ".join(pairs))

        content = "\n".join(formatted_rows)
        chunks.append(
            ParsedChunk(
                chunk_index=idx,
                content=content,
                token_estimate=_estimate_tokens(content),
                metadata={
                    "filename": filename,
                    "sheet": sheet_name,
                    "chunk_kind": "tabular_rows",
                    "row_start": row_start,
                    "row_end": row_end,
                },
            )
        )
        idx += 1

    return chunks


def _parse_csv(filename: str, raw_bytes: bytes) -> ParsedSalesFile:
    text = raw_bytes.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    headers = [h.strip() for h in (reader.fieldnames or []) if h and h.strip()]
    if not headers:
        raise ValueError("CSV file has no header columns.")

    rows: list[dict[str, str]] = []
    for raw_row in reader:
        cleaned = {
            (k.strip() if k else ""): (str(v).strip() if v is not None else "")
            for k, v in raw_row.items()
            if k and k.strip()
        }
        if any(cleaned.values()):
            rows.append(cleaned)

    if not rows:
        raise ValueError("CSV file contains no data rows.")

    chunks = _chunk_tabular_rows(filename, "default", headers, rows, start_chunk_index=0)
    return ParsedSalesFile(
        source_type="csv",
        content_hash=compute_sha256(raw_bytes),
        row_count=len(rows),
        metadata={"columns": headers, "sheets": ["default"]},
        chunks=chunks,
    )


def _parse_xlsx(filename: str, raw_bytes: bytes, ext: str) -> ParsedSalesFile:
    wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
    all_chunks: list[ParsedChunk] = []
    total_rows = 0
    sheet_names: list[str] = []
    columns_by_sheet: dict[str, list[str]] = {}

    try:
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            row_iter = ws.iter_rows(values_only=True)
            header_row = next(row_iter, None)
            if not header_row:
                continue
            headers = [
                str(cell).strip() if cell is not None and str(cell).strip() else f"col_{i+1}"
                for i, cell in enumerate(header_row)
            ]
            # Trim trailing placeholder columns if all empty
            rows: list[dict[str, str]] = []
            for values in row_iter:
                row_dict = {
                    headers[i]: (str(values[i]).strip() if i < len(values) and values[i] is not None else "")
                    for i in range(len(headers))
                }
                if any(row_dict.values()):
                    rows.append(row_dict)

            if not rows:
                continue

            sheet_names.append(sheet_name)
            columns_by_sheet[sheet_name] = headers
            total_rows += len(rows)
            sheet_chunks = _chunk_tabular_rows(
                filename, sheet_name, headers, rows, start_chunk_index=len(all_chunks)
            )
            all_chunks.extend(sheet_chunks)
    finally:
        wb.close()

    if not all_chunks:
        raise ValueError("Excel workbook contains no non-empty sheets or data rows.")

    return ParsedSalesFile(
        source_type=ext.lstrip("."),
        content_hash=compute_sha256(raw_bytes),
        row_count=total_rows,
        metadata={"sheets": sheet_names, "columns_by_sheet": columns_by_sheet},
        chunks=all_chunks,
    )


def _split_text_with_overlap(text: str, chunk_size: int = TEXT_CHUNK_SIZE, overlap: int = TEXT_CHUNK_OVERLAP) -> list[str]:
    cleaned = re.sub(r"\n{3,}", "\n\n", text).strip()
    if not cleaned:
        return []
    if len(cleaned) <= chunk_size:
        return [cleaned]

    chunks: list[str] = []
    start = 0
    length = len(cleaned)
    while start < length:
        end = min(length, start + chunk_size)
        if end < length:
            # Prefer breaking at paragraph, sentence, or whitespace boundary
            for sep in ("\n\n", "\n", ". ", " "):
                split_at = cleaned.rfind(sep, start + chunk_size // 2, end)
                if split_at != -1:
                    end = split_at + len(sep)
                    break
        segment = cleaned[start:end].strip()
        if segment:
            chunks.append(segment)
        if end >= length:
            break
        start = max(start + 1, end - overlap)
    return chunks


def _parse_pdf(filename: str, raw_bytes: bytes) -> ParsedSalesFile:
    chunks: list[ParsedChunk] = []
    page_count = 0
    with pymupdf.open(stream=raw_bytes, filetype="pdf") as doc:
        page_count = len(doc)
        for page_num, page in enumerate(doc, start=1):
            page_text = (page.get_text("text") or "").strip()
            if not page_text:
                continue
            for segment in _split_text_with_overlap(page_text):
                chunks.append(
                    ParsedChunk(
                        chunk_index=len(chunks),
                        content=f"[File: {filename} | Page {page_num}]\n{segment}",
                        token_estimate=_estimate_tokens(segment),
                        metadata={"filename": filename, "page": page_num, "chunk_kind": "document_text"},
                    )
                )

    if not chunks:
        raise ValueError("PDF contains no extractable text.")

    return ParsedSalesFile(
        source_type="pdf",
        content_hash=compute_sha256(raw_bytes),
        row_count=None,
        metadata={"page_count": page_count},
        chunks=chunks,
    )


def _parse_docx(filename: str, raw_bytes: bytes) -> ParsedSalesFile:
    doc = DocxDocument(io.BytesIO(raw_bytes))
    parts: list[str] = []
    for para in doc.paragraphs:
        text = para.text.strip()
        if text:
            parts.append(text)
    for table in doc.tables:
        for row in table.rows:
            cells = [c.text.strip().replace("\n", " ") for c in row.cells]
            if any(cells):
                parts.append(" | ".join(cells))

    full_text = "\n\n".join(parts)
    segments = _split_text_with_overlap(full_text)
    if not segments:
        raise ValueError("DOCX file contains no extractable text.")

    chunks = [
        ParsedChunk(
            chunk_index=i,
            content=f"[File: {filename}]\n{seg}",
            token_estimate=_estimate_tokens(seg),
            metadata={"filename": filename, "chunk_kind": "document_text"},
        )
        for i, seg in enumerate(segments)
    ]
    return ParsedSalesFile(
        source_type="docx",
        content_hash=compute_sha256(raw_bytes),
        row_count=None,
        metadata={"paragraph_count": len(doc.paragraphs), "table_count": len(doc.tables)},
        chunks=chunks,
    )


def _parse_text_or_markdown(filename: str, raw_bytes: bytes, ext: str) -> ParsedSalesFile:
    text = raw_bytes.decode("utf-8-sig", errors="replace").strip()
    if not text:
        raise ValueError("Document is empty.")

    # Split markdown by top/second-level headings when present to keep sections coherent
    sections = re.split(r"(?m)^(?=#{1,3}\s+)", text) if ext == ".md" else [text]
    chunks: list[ParsedChunk] = []
    for section in sections:
        sec = section.strip()
        if not sec:
            continue
        heading_match = re.match(r"^(#{1,3}\s+[^\n]+)", sec)
        heading = heading_match.group(1).strip() if heading_match else None
        for seg in _split_text_with_overlap(sec):
            meta: dict[str, Any] = {"filename": filename, "chunk_kind": "document_text"}
            if heading:
                meta["section"] = heading
            chunks.append(
                ParsedChunk(
                    chunk_index=len(chunks),
                    content=f"[File: {filename}]\n{seg}",
                    token_estimate=_estimate_tokens(seg),
                    metadata=meta,
                )
            )

    if not chunks:
        raise ValueError("Document contains no extractable text.")

    return ParsedSalesFile(
        source_type=ext.lstrip("."),
        content_hash=compute_sha256(raw_bytes),
        row_count=None,
        metadata={"char_count": len(text)},
        chunks=chunks,
    )


def parse_sales_file(filename: str, raw_bytes: bytes) -> ParsedSalesFile:
    if not raw_bytes:
        raise ValueError("Uploaded file is empty.")

    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        supported = ", ".join(sorted(SUPPORTED_EXTENSIONS))
        raise ValueError(f"Unsupported file type '{ext}'. Supported types: {supported}")

    if ext == ".csv":
        return _parse_csv(filename, raw_bytes)
    if ext in {".xlsx", ".xlsm"}:
        return _parse_xlsx(filename, raw_bytes, ext)
    if ext == ".pdf":
        return _parse_pdf(filename, raw_bytes)
    if ext == ".docx":
        return _parse_docx(filename, raw_bytes)
    return _parse_text_or_markdown(filename, raw_bytes, ext)
