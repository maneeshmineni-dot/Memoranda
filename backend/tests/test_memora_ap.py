import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from datetime import datetime, timezone
from app.core.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.domain import (  # noqa: E402
    Invoice,
    InvoiceException,
    MemoryEvent,
    Organization,
    PurchaseOrder,
    User,
    Vendor,
)
from app.schemas.ap import ExtractedInvoiceSchema  # noqa: E402


def _create_test_fixtures(db):
    org = Organization(id="org-test", name="Acme FinOps India Pvt Ltd")
    db.add(org)
    db.flush()

    db.add_all([
        User(id="user-priya", organization_id=org.id, name="Priya Nair", email="priya@test.in", role="ap_executive"),
        User(id="user-rohan", organization_id=org.id, name="Rohan Mehta", email="rohan@test.in", role="finance_manager"),
        Vendor(id="vendor-dell", organization_id=org.id, name="Dell", tax_id="29AAACD1234F1Z5", expected_tax_rate=0.18),
        Vendor(id="vendor-cisco", organization_id=org.id, name="Cisco Systems", tax_id="27AABCC1234M1Z2", expected_tax_rate=0.18),
        PurchaseOrder(
            id="po-dell-01", organization_id=org.id, vendor_id="vendor-dell",
            po_number="PO-DELL-2026-01", currency="INR", subtotal=10000.0, tax_total=1800.0, total=11800.0,
        ),
        PurchaseOrder(
            id="po-cisco-01", organization_id=org.id, vendor_id="vendor-cisco",
            po_number="PO-CISCO-2026-04", currency="INR", subtotal=45000.0, tax_total=8100.0, total=53100.0,
        ),
        Invoice(
            id="inv-dell-104", organization_id=org.id, vendor_id="vendor-dell",
            extracted_vendor_name="Dell", invoice_number="INV-104", invoice_date="2026-01-12",
            currency="INR", subtotal=10000.0, tax_total=2400.0, total=12400.0,
            purchase_order_number="PO-DELL-2026-01", status="READY_FOR_APPROVAL",
        ),
        InvoiceException(
            id="exc-dell-104-tax", invoice_id="inv-dell-104", category="TAX_MISMATCH",
            severity="HIGH", description="Tax billed at 24% instead of 18%", status="RESOLVED",
            resolution_type="REQUEST_CORRECTION", resolution_comment="Requested corrected invoice",
            resolved_at=datetime.now(timezone.utc),
        ),
        Invoice(
            id="inv-cisco-201", organization_id=org.id, vendor_id="vendor-cisco",
            extracted_vendor_name="Cisco Systems", invoice_number="INV-201", invoice_date="2026-01-20",
            currency="INR", subtotal=45000.0, tax_total=8100.0, total=53100.0,
            purchase_order_number="PO-CISCO-2026-04", status="APPROVED",
        ),
    ])
    db.commit()


@pytest.fixture()
def client(tmp_path):
    db_file = tmp_path / "test_memora.db"
    test_engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    db = TestingSessionLocal()
    _create_test_fixtures(db)
    db.close()

    with TestClient(app) as tc:
        yield tc, TestingSessionLocal

    app.dependency_overrides.clear()


def test_arithmetic_tax_po_and_duplicate_validation(client):
    tc, _ = client

    # 1. Arithmetic + Tax + PO mismatch
    res = tc.post(
        "/api/v1/invoices",
        json={
            "raw_text": (
                "Vendor: Dell\n"
                "Invoice Number: INV-999\n"
                "Invoice Date: 2026-03-01\n"
                "PO Number: PO-DELL-2026-01\n"
                "Currency: INR\n"
                "Subtotal: 10000.00\n"
                "Tax: 2400.00\n"
                "Total: 15000.00"
            )
        },
    )
    assert res.status_code == 201
    inv_id = res.json()["id"]

    analyzed = tc.post(f"/api/v1/invoices/{inv_id}/analyze").json()
    categories = {e["category"] for e in analyzed["exceptions"]}
    assert "TOTAL_MISMATCH" in categories
    assert "TAX_MISMATCH" in categories
    assert analyzed["status"] == "EXCEPTION_FOUND"

    # 2. Unknown PO mismatch
    res_po = tc.post(
        "/api/v1/invoices",
        json={
            "raw_text": (
                "Vendor: Dell\n"
                "Invoice Number: INV-998\n"
                "Invoice Date: 2026-03-02\n"
                "PO Number: PO-NONEXISTENT-99\n"
                "Currency: INR\n"
                "Subtotal: 10000.00\n"
                "Tax: 1800.00\n"
                "Total: 11800.00"
            )
        },
    )
    inv_po_id = res_po.json()["id"]
    analyzed_po = tc.post(f"/api/v1/invoices/{inv_po_id}/analyze").json()
    assert any(e["category"] == "PO_MISMATCH" for e in analyzed_po["exceptions"])

    # 3. Duplicate invoice candidate (matches seeded Cisco INV-201)
    res_dup = tc.post(
        "/api/v1/invoices",
        json={
            "raw_text": (
                "Vendor: Cisco Systems\n"
                "Invoice Number: INV-201\n"
                "Invoice Date: 2026-01-20\n"
                "PO Number: PO-CISCO-2026-04\n"
                "Currency: INR\n"
                "Subtotal: 45000.00\n"
                "Tax: 8100.00\n"
                "Total: 53100.00"
            )
        },
    )
    inv_dup_id = res_dup.json()["id"]
    analyzed_dup = tc.post(f"/api/v1/invoices/{inv_dup_id}/analyze").json()
    assert any(e["category"] == "DUPLICATE_INVOICE" for e in analyzed_dup["exceptions"])


def test_transactional_outbox_survives_hindsight_failure(client):
    tc, SessionLocal = client

    # Create and analyze an exception invoice
    res = tc.post(
        "/api/v1/invoices",
        json={
            "raw_text": (
                "Vendor: Dell\n"
                "Invoice Number: INV-505\n"
                "Invoice Date: 2026-02-20\n"
                "PO Number: PO-DELL-2026-01\n"
                "Currency: INR\n"
                "Subtotal: 10000.00\n"
                "Tax: 2400.00\n"
                "Total: 12400.00"
            )
        },
    )
    inv_id = res.json()["id"]
    analyzed = tc.post(f"/api/v1/invoices/{inv_id}/analyze").json()
    exc_id = analyzed["exceptions"][0]["id"]

    # Force Hindsight retain to raise an exception during resolution
    mock_client = MagicMock()
    mock_client.retain.side_effect = RuntimeError("Hindsight Cloud 503 Unavailable")

    with patch("app.services.hindsight_service.HindsightService._get_client", return_value=mock_client):
        resolve_res = tc.post(
            f"/api/v1/exceptions/{exc_id}/resolve",
            json={
                "resolution_type": "REQUEST_CORRECTION",
                "employee_comment": "Requested corrected GST invoice from Dell.",
                "actor_user_id": "user-priya",
            },
        )

    assert resolve_res.status_code == 200
    assert resolve_res.json()["status"] == "RESOLVED"

    # Verify DB persisted resolution, updated invoice status, and MemoryEvent is FAILED (not rolled back)
    db = SessionLocal()
    try:
        exc_row = db.query(InvoiceException).filter(InvoiceException.id == exc_id).first()
        inv_row = db.query(Invoice).filter(Invoice.id == inv_id).first()
        mem_row = (
            db.query(MemoryEvent)
            .filter(
                MemoryEvent.invoice_id == inv_id,
                MemoryEvent.event_type == "resolution_confirmed",
            )
            .first()
        )
        assert exc_row.status == "RESOLVED"
        assert inv_row.status == "READY_FOR_APPROVAL"
        assert mem_row is not None
        assert mem_row.sync_status == "FAILED"
        assert "503" in (mem_row.error_message or "")
    finally:
        db.close()


def test_human_approval_governance_enforced(client):
    tc, _ = client

    # Create clean invoice
    res = tc.post(
        "/api/v1/invoices",
        json={
            "raw_text": (
                "Vendor: Dell\n"
                "Invoice Number: INV-777\n"
                "Invoice Date: 2026-03-05\n"
                "PO Number: PO-DELL-2026-01\n"
                "Currency: INR\n"
                "Subtotal: 10000.00\n"
                "Tax: 1800.00\n"
                "Total: 11800.00"
            )
        },
    )
    inv_id = res.json()["id"]
    analyzed = tc.post(f"/api/v1/invoices/{inv_id}/analyze").json()
    # Must stop at READY_FOR_APPROVAL, never autonomously APPROVED or PAID
    assert analyzed["status"] == "READY_FOR_APPROVAL"

    # AP Executive cannot approve
    forbidden = tc.post(
        f"/api/v1/invoices/{inv_id}/approve",
        json={"decision": "APPROVED", "comment": "Try approve", "actor_user_id": "user-priya"},
    )
    assert forbidden.status_code == 403

    # Finance Manager can explicitly approve
    approved = tc.post(
        f"/api/v1/invoices/{inv_id}/approve",
        json={"decision": "APPROVED", "comment": "Verified PO & GST.", "actor_user_id": "user-rohan"},
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "APPROVED"
    assert len(approved.json()["approvals"]) == 1


def test_dell_jan_feb_mar_hindsight_scenario(client):
    tc, _ = client

    # January INV-104 is pre-seeded with resolved TAX_MISMATCH
    jan = tc.get("/api/v1/invoices/inv-dell-104").json()
    assert jan["invoice_number"] == "INV-104"
    assert jan["exceptions"][0]["status"] == "RESOLVED"

    # Mock Hindsight client for Feb recall & Mar reflect
    mock_client = MagicMock()
    mock_recall_item = MagicMock()
    mock_recall_item.id = "mem-dell-104-res"
    mock_recall_item.text = (
        "Employee-confirmed resolution by Priya Nair for Dell invoice INV-104 (2026-01-12): "
        "TAX_MISMATCH resolved as REQUEST_CORRECTION (24% billed instead of 18% GST)."
    )
    mock_recall_item.context = "Employee-confirmed resolution for Dell"
    mock_recall_item.occurred_start = "2026-01-12T14:30:00Z"
    mock_recall_item.type = "experience"
    mock_recall_item.tags = ["vendor:dell", "category:tax_mismatch"]
    mock_client.recall.return_value = MagicMock(results=[mock_recall_item])

    mock_reflect_res = MagicMock()
    mock_reflect_res.text = (
        "Recurring pattern for Dell: Invoices INV-104 (2026-01-12), INV-118 (2026-02-14), and "
        "INV-131 (2026-03-11) repeatedly billed 24% GST instead of contracted 18% GST on PO-DELL-2026-01."
    )
    mock_reflect_res.based_on = [mock_recall_item]
    mock_client.reflect.return_value = mock_reflect_res

    feb_extracted = ExtractedInvoiceSchema(
        vendor_name="Dell",
        invoice_number="INV-118",
        invoice_date="2026-02-14",
        due_date="2026-03-16",
        currency="INR",
        subtotal=10000.0,
        tax_total=2400.0,
        total=12400.0,
        purchase_order_number="PO-DELL-2026-01",
        confidence=0.98,
    )
    mar_extracted = ExtractedInvoiceSchema(
        vendor_name="Dell",
        invoice_number="INV-131",
        invoice_date="2026-03-11",
        due_date="2026-04-10",
        currency="INR",
        subtotal=10000.0,
        tax_total=2400.0,
        total=12400.0,
        purchase_order_number="PO-DELL-2026-01",
        confidence=0.98,
    )

    with (
        patch("app.services.hindsight_service.HindsightService._get_client", return_value=mock_client),
        patch("app.services.llm_service.LLMService.extract_invoice_fields", side_effect=[feb_extracted, mar_extracted]),
    ):
        # February INV-118
        feb_up = tc.post("/api/v1/invoices", json={"raw_text": "Dell INV-118 Feb 2026"}).json()
        feb_analyzed = tc.post(f"/api/v1/invoices/{feb_up['id']}/analyze").json()
        assert feb_analyzed["status"] == "EXCEPTION_FOUND"
        assert feb_analyzed["exceptions"][0]["category"] == "TAX_MISMATCH"
        assert len(feb_analyzed["recalled_evidence_json"]) == 1
        assert "INV-104" in feb_analyzed["ai_recommendation"]

        # March INV-131
        mar_up = tc.post("/api/v1/invoices", json={"raw_text": "Dell INV-131 Mar 2026"}).json()
        mar_analyzed = tc.post(f"/api/v1/invoices/{mar_up['id']}/analyze").json()
        assert mar_analyzed["status"] == "EXCEPTION_FOUND"

        # Vendor Intelligence reflect on Dell
        insights = tc.get("/api/v1/vendors/vendor-dell/insights").json()
        assert insights["available"] is True
        assert "INV-104" in insights["pattern_summary"]
        assert "INV-131" in insights["pattern_summary"]
