import io
import uuid
from pathlib import Path
from typing import Tuple

import fitz  # PyMuPDF
from fastapi import HTTPException, UploadFile
from PIL import Image
import pytesseract

from app.core.config import get_settings

ALLOWED_MIME_TYPES = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
}
MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB


async def save_and_extract_upload(file: UploadFile) -> Tuple[str, str, list[str]]:
    """Validate, persist safely with UUID filename, and extract text (PyMuPDF + OCR fallback)."""
    settings = get_settings()
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{content_type}'. Allowed: PDF, PNG, JPEG, WEBP.",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(raw_bytes) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds 10 MB maximum size limit.")

    upload_dir = Path(settings.UPLOAD_DIR).resolve()
    upload_dir.mkdir(parents=True, exist_ok=True)
    safe_name = f"{uuid.uuid4()}{ALLOWED_MIME_TYPES[content_type]}"
    dest_path = upload_dir / safe_name
    dest_path.write_bytes(raw_bytes)

    text, warnings = extract_text_from_file(dest_path, content_type)
    return str(dest_path), text, warnings


def extract_text_from_file(file_path: Path, content_type: str) -> Tuple[str, list[str]]:
    warnings: list[str] = []
    extracted_text = ""

    if content_type == "application/pdf":
        try:
            with fitz.open(str(file_path)) as doc:
                pages_text = [page.get_text("text") or "" for page in doc]
                extracted_text = "\n".join(pages_text).strip()
        except Exception as exc:
            warnings.append(f"PDF text extraction error: {exc}")

        if len(extracted_text) < 30:
            ocr_text, ocr_warn = _ocr_pdf_pages(file_path)
            if ocr_warn:
                warnings.append(ocr_warn)
            if len(ocr_text.strip()) > len(extracted_text):
                extracted_text = ocr_text.strip()
    else:
        ocr_text, ocr_warn = _ocr_image_file(file_path)
        if ocr_warn:
            warnings.append(ocr_warn)
        extracted_text = ocr_text.strip()

    if len(extracted_text) < 30:
        warnings.append("Extracted text is under 30 characters; manual review recommended.")

    return extracted_text, warnings


def _ocr_pdf_pages(file_path: Path) -> Tuple[str, str | None]:
    try:
        chunks: list[str] = []
        with fitz.open(str(file_path)) as doc:
            for page in doc:
                pix = page.get_pixmap(dpi=200)
                img = Image.open(io.BytesIO(pix.tobytes("png")))
                chunks.append(pytesseract.image_to_string(img))
        return "\n".join(chunks), None
    except Exception as exc:
        return "", f"OCR fallback unavailable ({exc}); marked for manual review."


def _ocr_image_file(file_path: Path) -> Tuple[str, str | None]:
    try:
        with Image.open(file_path) as img:
            return pytesseract.image_to_string(img), None
    except Exception as exc:
        return "", f"OCR fallback unavailable ({exc}); marked for manual review."
