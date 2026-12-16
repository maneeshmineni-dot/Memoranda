from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.domain import Invoice, InvoiceException, MemoryEvent, PurchaseOrder, Vendor
from app.services.hindsight_service import HindsightService

router = APIRouter(prefix="/vendors", tags=["vendors"])


@router.get("")
def list_vendors(db: Session = Depends(get_db)):
    vendors = db.query(Vendor).order_by(Vendor.name.asc()).all()
    results = []
    for v in vendors:
        inv_count = db.query(Invoice).filter(Invoice.vendor_id == v.id).count()
        open_exc_count = (
            db.query(InvoiceException)
            .join(Invoice, InvoiceException.invoice_id == Invoice.id)
            .filter(Invoice.vendor_id == v.id, InvoiceException.status == "OPEN")
            .count()
        )
        total_exc_count = (
            db.query(InvoiceException)
            .join(Invoice, InvoiceException.invoice_id == Invoice.id)
            .filter(Invoice.vendor_id == v.id)
            .count()
        )
        results.append(
            {
                "id": v.id,
                "organization_id": v.organization_id,
                "name": v.name,
                "tax_id": v.tax_id,
                "contact_email": v.contact_email,
                "expected_tax_rate": v.expected_tax_rate,
                "payment_terms": v.payment_terms,
                "invoice_count": inv_count,
                "open_exception_count": open_exc_count,
                "total_exception_count": total_exc_count,
                "created_at": v.created_at,
            }
        )
    return results


@router.get("/{vendor_id}")
def get_vendor(vendor_id: str, db: Session = Depends(get_db)):
    v = db.query(Vendor).filter(Vendor.id == vendor_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vendor not found.")

    invoices = db.query(Invoice).filter(Invoice.vendor_id == v.id).all()
    pos = db.query(PurchaseOrder).filter(PurchaseOrder.vendor_id == v.id).all()
    open_exc = (
        db.query(InvoiceException)
        .join(Invoice, InvoiceException.invoice_id == Invoice.id)
        .filter(Invoice.vendor_id == v.id, InvoiceException.status == "OPEN")
        .count()
    )
    resolved_exc = (
        db.query(InvoiceException)
        .join(Invoice, InvoiceException.invoice_id == Invoice.id)
        .filter(Invoice.vendor_id == v.id, InvoiceException.status == "RESOLVED")
        .count()
    )
    total_spend = sum(inv.total or 0.0 for inv in invoices)

    return {
        "id": v.id,
        "organization_id": v.organization_id,
        "name": v.name,
        "tax_id": v.tax_id,
        "contact_email": v.contact_email,
        "expected_tax_rate": v.expected_tax_rate,
        "payment_terms": v.payment_terms,
        "invoice_count": len(invoices),
        "open_exception_count": open_exc,
        "resolved_exception_count": resolved_exc,
        "total_billed": round(total_spend, 2),
        "purchase_orders": [
            {
                "id": po.id,
                "po_number": po.po_number,
                "currency": po.currency,
                "subtotal": po.subtotal,
                "tax_total": po.tax_total,
                "total": po.total,
            }
            for po in pos
        ],
        "created_at": v.created_at,
    }


@router.get("/{vendor_id}/history")
def get_vendor_history(vendor_id: str, db: Session = Depends(get_db)):
    v = db.query(Vendor).filter(Vendor.id == vendor_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vendor not found.")

    invoices = (
        db.query(Invoice)
        .filter(Invoice.vendor_id == v.id)
        .order_by(Invoice.invoice_date.asc(), Invoice.created_at.asc())
        .all()
    )
    exceptions = (
        db.query(InvoiceException, Invoice)
        .join(Invoice, InvoiceException.invoice_id == Invoice.id)
        .filter(Invoice.vendor_id == v.id)
        .order_by(InvoiceException.detected_at.asc())
        .all()
    )
    memory_events = (
        db.query(MemoryEvent)
        .filter(MemoryEvent.vendor_id == v.id)
        .order_by(MemoryEvent.created_at.asc())
        .all()
    )

    return {
        "vendor_id": v.id,
        "vendor_name": v.name,
        "invoices": [
            {
                "id": inv.id,
                "invoice_number": inv.invoice_number,
                "invoice_date": inv.invoice_date,
                "purchase_order_number": inv.purchase_order_number,
                "currency": inv.currency,
                "subtotal": inv.subtotal,
                "tax_total": inv.tax_total,
                "total": inv.total,
                "status": inv.status,
            }
            for inv in invoices
        ],
        "exceptions": [
            {
                "id": exc.id,
                "invoice_id": exc.invoice_id,
                "invoice_number": inv.invoice_number,
                "invoice_date": inv.invoice_date,
                "category": exc.category,
                "severity": exc.severity,
                "description": exc.description,
                "status": exc.status,
                "resolution_type": exc.resolution_type,
                "resolution_comment": exc.resolution_comment,
                "detected_at": exc.detected_at,
                "resolved_at": exc.resolved_at,
            }
            for exc, inv in exceptions
        ],
        "memory_events": [
            {
                "id": me.id,
                "invoice_id": me.invoice_id,
                "event_type": me.event_type,
                "hindsight_document_id": me.hindsight_document_id,
                "sync_status": me.sync_status,
                "error_message": me.error_message,
                "created_at": me.created_at,
                "synced_at": me.synced_at,
            }
            for me in memory_events
        ],
    }


@router.get("/{vendor_id}/insights")
def get_vendor_insights(vendor_id: str, db: Session = Depends(get_db)):
    v = db.query(Vendor).filter(Vendor.id == vendor_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vendor not found.")

    hindsight = HindsightService()
    reflection = hindsight.reflect_vendor_patterns(v.name)
    return {
        "vendor_id": v.id,
        "vendor_name": v.name,
        "available": reflection.get("available", False),
        "pattern_summary": reflection.get("text", ""),
        "facts": reflection.get("facts", []),
        "message": reflection.get("message"),
    }
