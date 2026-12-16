import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.domain import Invoice, InvoiceException, MemoryEvent, User, Vendor
from app.schemas.ap import InvoiceExceptionOut, ResolveExceptionRequest
from app.services.audit_service import record_audit_log
from app.services.hindsight_service import HindsightService

router = APIRouter(prefix="/exceptions", tags=["exceptions"])


@router.get("")
def list_exceptions(
    status: Optional[str] = None,
    category: Optional[str] = None,
    severity: Optional[str] = None,
    vendor_id: Optional[str] = None,
    db: Session = Depends(get_db),
):
    q = db.query(InvoiceException, Invoice).join(Invoice, InvoiceException.invoice_id == Invoice.id)
    if status:
        q = q.filter(InvoiceException.status == status)
    if category:
        q = q.filter(InvoiceException.category == category)
    if severity:
        q = q.filter(InvoiceException.severity == severity)
    if vendor_id:
        q = q.filter(Invoice.vendor_id == vendor_id)

    rows = q.order_by(InvoiceException.detected_at.desc()).all()
    vendors = {v.id: v.name for v in db.query(Vendor).all()}

    results = []
    for exc, inv in rows:
        item = InvoiceExceptionOut.model_validate(exc).model_dump()
        item["invoice_number"] = inv.invoice_number
        item["invoice_date"] = inv.invoice_date
        item["vendor_id"] = inv.vendor_id
        item["vendor_name"] = vendors.get(inv.vendor_id) if inv.vendor_id else inv.extracted_vendor_name
        item["currency"] = inv.currency
        item["total"] = inv.total
        results.append(item)
    return results


@router.post("/{exception_id}/resolve", response_model=InvoiceExceptionOut)
def resolve_exception(
    exception_id: str,
    payload: ResolveExceptionRequest,
    db: Session = Depends(get_db),
):
    exc = db.query(InvoiceException).filter(InvoiceException.id == exception_id).first()
    if not exc:
        raise HTTPException(status_code=404, detail="Exception not found.")
    if exc.status == "RESOLVED":
        raise HTTPException(status_code=400, detail="Exception is already resolved.")

    actor = db.query(User).filter(User.id == payload.actor_user_id).first()
    if not actor:
        raise HTTPException(status_code=404, detail="Actor user not found.")

    invoice = db.query(Invoice).filter(Invoice.id == exc.invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Parent invoice not found.")

    vendor = db.query(Vendor).filter(Vendor.id == invoice.vendor_id).first() if invoice.vendor_id else None
    vendor_label = (vendor.name if vendor else invoice.extracted_vendor_name) or "Unknown Vendor"
    vendor_slug = "".join(c if c.isalnum() else "-" for c in vendor_label.lower()).strip("-") or "unknown"

    # 1. Commit DB resolution, invoice status update, MemoryEvent(PENDING), and AuditLog in ONE transaction
    exc.status = "RESOLVED"
    exc.resolution_type = payload.resolution_type
    exc.resolution_comment = payload.employee_comment
    exc.resolved_at = datetime.now(timezone.utc)

    remaining_open = (
        db.query(InvoiceException)
        .filter(
            InvoiceException.invoice_id == invoice.id,
            InvoiceException.id != exc.id,
            InvoiceException.status == "OPEN",
        )
        .count()
    )
    if remaining_open == 0 and invoice.status == "EXCEPTION_FOUND":
        invoice.status = "READY_FOR_APPROVAL"

    doc_id = f"resolution_confirmed-{exc.id}-{uuid.uuid4().hex[:8]}"
    content = (
        f"Employee-confirmed resolution by {actor.name} ({actor.role}) for {vendor_label} "
        f"invoice {invoice.invoice_number or invoice.id} (dated {invoice.invoice_date or 'N/A'}): "
        f"Exception [{exc.category}] resolved as {payload.resolution_type}. "
        f"Comment: {payload.employee_comment}"
    )
    tags = [
        f"vendor:{vendor_slug}",
        f"category:{exc.category.lower()}",
        "type:resolution_confirmed",
        f"resolution:{payload.resolution_type.lower()}",
    ]

    mem_event = MemoryEvent(
        organization_id=invoice.organization_id,
        vendor_id=invoice.vendor_id,
        invoice_id=invoice.id,
        event_type="resolution_confirmed",
        hindsight_document_id=doc_id,
        payload_content=content,
        payload_context=f"Employee-confirmed resolution for {vendor_label}",
        payload_tags=tags,
        sync_status="PENDING",
    )
    db.add(mem_event)

    record_audit_log(
        db,
        organization_id=invoice.organization_id,
        actor_user_id=actor.id,
        action="EXCEPTION_RESOLVED",
        entity_type="invoice_exception",
        entity_id=exc.id,
        details={
            "invoice_id": invoice.id,
            "invoice_number": invoice.invoice_number,
            "category": exc.category,
            "resolution_type": payload.resolution_type,
            "employee_comment": payload.employee_comment,
        },
    )

    db.commit()
    db.refresh(exc)
    db.refresh(mem_event)

    # 2. Synchronize to Hindsight AFTER DB commit (failures mark FAILED, never roll back DB)
    hindsight = HindsightService()
    hindsight.retain_event(
        db=db,
        memory_event=mem_event,
        content=content,
        context=mem_event.payload_context or "Employee-confirmed resolution",
        timestamp=datetime.now(timezone.utc).isoformat(),
        tags=tags,
    )

    return InvoiceExceptionOut.model_validate(exc)
