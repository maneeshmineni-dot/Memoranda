import io
import sys
from pathlib import Path
from unittest.mock import patch

import openpyxl
import pytest
from docx import Document as DocxDocument
from fastapi.testclient import TestClient
from qdrant_client import QdrantClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.api.v1.sales_rag import get_sales_rag_service  # noqa: E402
from app.core.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.domain import Organization  # noqa: E402
from app.services.sales_rag_service import SalesRAGService  # noqa: E402


@pytest.fixture()
def sales_rag_client(tmp_path):
    db_path = tmp_path / "test_sales_rag.db"
    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
    Base.metadata.create_all(bind=engine)

    with TestingSessionLocal() as db:
        db.add(Organization(id="org-sales-test", name="Acme Sales Org"))
        db.commit()

    qdrant = QdrantClient(":memory:")
    rag_service = SalesRAGService(qdrant_client=qdrant)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    def override_rag_service():
        return rag_service

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_sales_rag_service] = override_rag_service

    # Force deterministic offline embedding & synthesis in tests regardless of .env
    with patch("app.services.sales_rag_service._has_valid_llm_key", return_value=False):
        with TestClient(app) as client:
            yield client

    app.dependency_overrides.clear()


def test_csv_ingest_dedup_query_and_delete(sales_rag_client: TestClient):
    csv_bytes = (
        "deal_id,account,stage,region,amount\n"
        "DL-101,Acme Corp,Negotiation,APAC,125000\n"
        "DL-102,Globex Ltd,Closed Won,EMEA,85000\n"
        "DL-103,Initech,Discovery,NA,40000\n"
    ).encode("utf-8")

    # 1. Ingest CSV
    res = sales_rag_client.post(
        "/api/v1/sales-rag/ingest",
        data={"category": "pipeline"},
        files={"file": ("q4_pipeline.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["deduplicated"] is False
    assert body["chunks_indexed"] == 2  # 1 dataset summary + 1 row batch
    doc_id = body["document"]["id"]
    assert body["document"]["row_count"] == 3
    assert body["document"]["source_type"] == "csv"

    # 2. Deduplicate identical upload
    dup_res = sales_rag_client.post(
        "/api/v1/sales-rag/ingest",
        data={"category": "pipeline"},
        files={"file": ("q4_pipeline_copy.csv", csv_bytes, "text/csv")},
    )
    assert dup_res.status_code == 200
    assert dup_res.json()["deduplicated"] is True
    assert dup_res.json()["chunks_indexed"] == 0

    # 3. Inspect chunks
    chunks_res = sales_rag_client.get(f"/api/v1/sales-rag/documents/{doc_id}/chunks")
    assert chunks_res.status_code == 200
    chunks = chunks_res.json()
    assert len(chunks) == 2
    assert "Metric 'amount': count=3, sum=250,000.00" in chunks[0]["content"]

    # 4. Hybrid query
    q_res = sales_rag_client.post(
        "/api/v1/sales-rag/query",
        json={"query": "Acme Corp Negotiation APAC deal amount", "top_k": 3, "category": "pipeline"},
    )
    assert q_res.status_code == 200, q_res.text
    q_body = q_res.json()
    assert len(q_body["citations"]) >= 1
    assert q_body["citations"][0]["filename"] == "q4_pipeline.csv"
    assert q_body["retrieval_stats"]["bm25_hits"] >= 1
    assert q_body["retrieval_stats"]["dense_hits"] >= 1

    # 5. Delete document
    del_res = sales_rag_client.delete(f"/api/v1/sales-rag/documents/{doc_id}")
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True

    list_res = sales_rag_client.get("/api/v1/sales-rag/documents")
    assert list_res.status_code == 200
    assert list_res.json() == []


def test_xlsx_docx_and_markdown_ingestion(sales_rag_client: TestClient):
    # Build XLSX in memory
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Orders"
    ws.append(["order_id", "customer", "total"])
    ws.append(["ORD-900", "Stark Industries", 54000])
    xlsx_buf = io.BytesIO()
    wb.save(xlsx_buf)

    res_xlsx = sales_rag_client.post(
        "/api/v1/sales-rag/ingest",
        data={"category": "orders"},
        files={"file": ("orders.xlsx", xlsx_buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert res_xlsx.status_code == 200, res_xlsx.text
    assert res_xlsx.json()["document"]["row_count"] == 1

    # Build DOCX in memory
    docx_obj = DocxDocument()
    docx_obj.add_paragraph("Enterprise Proposal for Stark Industries: 15% volume discount on annual renewal.")
    docx_buf = io.BytesIO()
    docx_obj.save(docx_buf)

    res_docx = sales_rag_client.post(
        "/api/v1/sales-rag/ingest",
        data={"category": "proposals"},
        files={"file": ("stark_proposal.docx", docx_buf.getvalue(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert res_docx.status_code == 200, res_docx.text
    assert res_docx.json()["document"]["source_type"] == "docx"

    # Markdown playbook
    md_bytes = b"# Enterprise Playbook\nAlways offer net-30 terms for Tier 1 accounts.\n"
    res_md = sales_rag_client.post(
        "/api/v1/sales-rag/ingest",
        data={"category": "playbooks"},
        files={"file": ("playbook.md", md_bytes, "text/markdown")},
    )
    assert res_md.status_code == 200, res_md.text

    # Category-filtered query should only return proposals
    q_res = sales_rag_client.post(
        "/api/v1/sales-rag/query",
        json={"query": "Stark Industries volume discount", "category": "proposals"},
    )
    assert q_res.status_code == 200
    cits = q_res.json()["citations"]
    assert len(cits) == 1
    assert cits[0]["filename"] == "stark_proposal.docx"


def test_rejects_unsupported_and_empty_files(sales_rag_client: TestClient):
    bad_ext = sales_rag_client.post(
        "/api/v1/sales-rag/ingest",
        data={"category": "general"},
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
    )
    assert bad_ext.status_code == 400

    empty_csv = sales_rag_client.post(
        "/api/v1/sales-rag/ingest",
        data={"category": "general"},
        files={"file": ("empty.csv", b"", "text/csv")},
    )
    assert empty_csv.status_code == 400
