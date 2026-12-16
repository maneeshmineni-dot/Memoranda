import json
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.domain import (
    Approval,
    AuditLog,
    Invoice,
    InvoiceException,
    MemoryEvent,
    Organization,
    User,
    Vendor,
)
from app.schemas.ap import (
    ApprovalOut,
    ApproveRequest,
    AuditLogOut,
    InvoiceExceptionOut,
    InvoiceListItem,
    InvoiceOut,
    InvoicePatch,
)
from app.services.audit_service import record_audit_log
from app.services.hindsight_service import HindsightService
from app.services.invoice_parser import save_and_extract_upload
from app.services.llm_service import LLMService
from app.services.validation_service import match_vendor, replace_open_exceptions, validate_invoice

router = APIRouter(prefix="/invoices", tags=["invoices"])


def _get_default_org(db: Session) -> Organization:
    org = db.query(Organization).first()
    if not org:
        org = Organization(name="Default Organization")
        db.add(org)
        db.commit()
        db.refresh(org)
    return org


def _build_invoice_out(db: Session, invoice: Invoice) -> InvoiceOut:
    vendor = db.query(Vendor).filter(Vendor.id == invoice.vendor_id).first() if invoice.vendor_id else None
    exceptions = (
        db.query(InvoiceException)
        .filter(InvoiceException.invoice_id == invoice.id)
        .order_by(InvoiceException.detected_at.asc())
        .all()
    )
    approvals = (
        db.query(Approval)
        .filter(Approval.invoice_id == invoice.id)
        .order_by(Approval.decided_at.desc())
        .all()
    )
    user_map = {
        u.id: u.name
        for u in db.query(User).filter(User.organization_id == invoice.organization_id).all()
    }
    audit_logs = (
        db.query(AuditLog)
        .filter(
            AuditLog.organization_id == invoice.organization_id,
            AuditLog.entity_id == invoice.id,
        )
        .order_by(AuditLog.created_at.desc())
        .all()
    )

    return InvoiceOut(
        id=invoice.id,
        organization_id=invoice.organization_id,
        vendor_id=invoice.vendor_id,
        vendor_name=vendor.name if vendor else None,
        extracted_vendor_name=invoice.extracted_vendor_name,
        invoice_number=invoice.invoice_number,
        invoice_date=invoice.invoice_date,
        due_date=invoice.due_date,
        currency=invoice.currency,
        subtotal=invoice.subtotal,
        tax_total=invoice.tax_total,
        total=invoice.total,
        purchase_order_number=invoice.purchase_order_number,
        status=invoice.status,
        extraction_confidence=invoice.extraction_confidence,
        ai_recommendation=invoice.ai_recommendation,
        recalled_evidence_json=invoice.recalled_evidence_json or [],
        file_path=invoice.file_path,
        raw_text=invoice.raw_text,
        created_at=invoice.created_at,
        exceptions=[InvoiceExceptionOut.model_validate(e) for e in exceptions],
        approvals=[
            ApprovalOut(
                id=a.id,
                invoice_id=a.invoice_id,
                approver_user_id=a.approver_user_id,
                approver_name=user_map.get(a.approver_user_id),
                decision=a.decision,
                comment=a.comment,
                decided_at=a.decided_at,
            )
            for a in approvals
        ],
        audit_logs=[
            AuditLogOut(
                id=log.id,
                organization_id=log.organization_id,
                actor_user_id=log.actor_user_id,
                actor_name=user_map.get(log.actor_user_id) if log.actor_user_id else "System",
                action=log.action,
                entity_type=log.entity_type,
                entity_id=log.entity_id,
                details_json=log.details_json or {},
                created_at=log.created_at,
            )
            for log in audit_logs
        ],
    )


@router.post("", response_model=InvoiceOut, status_code=201)
async def create_invoice(request: Request, db: Session = Depends(get_db)):
    org = _get_default_org(db)
    content_type = (request.headers.get("content-type") or "").lower()

    file_path: Optional[str] = None
    raw_text = ""
    warnings: list[str] = []
    actor_user_id: Optional[str] = request.headers.get("x-actor-user-id")

    if "application/json" in content_type:
        body = await request.json()
        raw_text = (body.get("raw_text") or "").strip()
        if not raw_text:
            raise HTTPException(status_code=400, detail="raw_text is required for JSON invoice upload.")
        actor_user_id = body.get("actor_user_id") or actor_user_id
    elif "multipart/form-data" in content_type:
        form = await request.form()
        upload = form.get("file")
        if not isinstance(upload, UploadFile) and not hasattr(upload, "read"):
            raise HTTPException(status_code=400, detail="Multipart 'file' field is required.")
        actor_user_id = form.get("actor_user_id") or actor_user_id
        file_path, raw_text, warnings = await save_and_extract_upload(upload)
    else:
        raise HTTPException(status_code=415, detail="Use multipart/form-data or application/json.")

    invoice = Invoice(
        organization_id=org.id,
        status="RECEIVED",
        file_path=file_path,
        raw_text=raw_text,
        recalled_evidence_json=[],
    )
    db.add(invoice)
    db.flush()

    # Run initial extraction immediately so the UI's Extracted Fields Editor is populated
    llm = LLMService()
    extracted = llm.extract_invoice_fields(raw_text)
    matched_vendor = match_vendor(db, org.id, extracted.vendor_name)

    invoice.extracted_vendor_name = extracted.vendor_name
    invoice.vendor_id = matched_vendor.id if matched_vendor else None
    invoice.invoice_number = extracted.invoice_number
    invoice.invoice_date = extracted.invoice_date
    invoice.due_date = extracted.due_date
    invoice.currency = extracted.currency or "INR"
    invoice.subtotal = extracted.subtotal
    invoice.tax_total = extracted.tax_total
    invoice.total = extracted.total
    invoice.purchase_order_number = extracted.purchase_order_number
    invoice.extraction_confidence = extracted.confidence
    invoice.status = "NEEDS_REVIEW" if (extracted.confidence < 0.4 or warnings) else "RECEIVED"

    record_audit_log(
        db,
        organization_id=org.id,
        actor_user_id=actor_user_id,
        action="INVOICE_RECEIVED",
        entity_type="invoice",
        entity_id=invoice.id,
        details={
            "file_path": file_path,
            "extraction_confidence": extracted.confidence,
            "warnings": warnings + extracted.warnings,
        },
    )
    db.commit()
    db.refresh(invoice)
    return _build_invoice_out(db, invoice)


@router.get("", response_model=list[InvoiceListItem])
def list_invoices(
    status: Optional[str] = None,
    vendor_id: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
):
    q = db.query(Invoice)
    if status:
        q = q.filter(Invoice.status == status)
    if vendor_id:
        q = q.filter(Invoice.vendor_id == vendor_id)
    if date_from:
        q = q.filter(Invoice.invoice_date >= date_from)
    if date_to:
        q = q.filter(Invoice.invoice_date <= date_to)

    invoices = q.order_by(Invoice.created_at.desc()).offset(offset).limit(min(limit, 200)).all()
    vendors = {v.id: v.name for v in db.query(Vendor).all()}

    items: list[InvoiceListItem] = []
    for inv in invoices:
        open_exc = (
            db.query(InvoiceException)
            .filter(InvoiceException.invoice_id == inv.id, InvoiceException.status == "OPEN")
            .count()
        )
        items.append(
            InvoiceListItem(
                id=inv.id,
                organization_id=inv.organization_id,
                vendor_id=inv.vendor_id,
                vendor_name=vendors.get(inv.vendor_id) if inv.vendor_id else None,
                extracted_vendor_name=inv.extracted_vendor_name,
                invoice_number=inv.invoice_number,
                invoice_date=inv.invoice_date,
                due_date=inv.due_date,
                currency=inv.currency,
                subtotal=inv.subtotal,
                tax_total=inv.tax_total,
                total=inv.total,
                purchase_order_number=inv.purchase_order_number,
                status=inv.status,
                extraction_confidence=inv.extraction_confidence,
                open_exception_count=open_exc,
                created_at=inv.created_at,
            )
        )
    return items


@router.get("/{invoice_id}", response_model=InvoiceOut)
def get_invoice(invoice_id: str, db: Session = Depends(get_db)):
    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found.")
    return _build_invoice_out(db, invoice)


@router.patch("/{invoice_id}", response_model=InvoiceOut)
def patch_invoice(invoice_id: str, payload: InvoicePatch, db: Session = Depends(get_db)):
    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found.")

    update_data = payload.model_dump(exclude_unset=True, exclude={"actor_user_id"})
    changed: dict[str, dict] = {}
    for field, new_val in update_data.items():
        old_val = getattr(invoice, field)
        if old_val != new_val:
            changed[field] = {"old": old_val, "new": new_val}
            setattr(invoice, field, new_val)

    if "extracted_vendor_name" in update_data and "vendor_id" not in update_data:
        matched = match_vendor(db, invoice.organization_id, invoice.extracted_vendor_name)
        invoice.vendor_id = matched.id if matched else None

    if changed:
        record_audit_log(
            db,
            organization_id=invoice.organization_id,
            actor_user_id=payload.actor_user_id,
            action="INVOICE_FIELDS_CORRECTED",
            entity_type="invoice",
            entity_id=invoice.id,
            details={"changes": changed},
        )
        db.commit()
        db.refresh(invoice)

    return _build_invoice_out(db, invoice)


@router.post("/{invoice_id}/analyze", response_model=InvoiceOut)
def analyze_invoice(invoice_id: str, db: Session = Depends(get_db)):
    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found.")

    llm = LLMService()
    hindsight = HindsightService()

    # Extract if fields are still unpopulated and raw_text exists
    if not invoice.invoice_number and not invoice.extracted_vendor_name and invoice.raw_text:
        extracted = llm.extract_invoice_fields(invoice.raw_text)
        invoice.extracted_vendor_name = extracted.vendor_name
        invoice.invoice_number = extracted.invoice_number
        invoice.invoice_date = extracted.invoice_date
        invoice.due_date = extracted.due_date
        invoice.currency = extracted.currency or "INR"
        invoice.subtotal = extracted.subtotal
        invoice.tax_total = extracted.tax_total
        invoice.total = extracted.total
        invoice.purchase_order_number = extracted.purchase_order_number
        invoice.extraction_confidence = extracted.confidence

    # Deterministic validation
    matched_vendor, findings = validate_invoice(db, invoice)
    if matched_vendor:
        invoice.vendor_id = matched_vendor.id
    created_exceptions = replace_open_exceptions(db, invoice, findings)

    vendor_label = (matched_vendor.name if matched_vendor else invoice.extracted_vendor_name) or "Unknown Vendor"
    categories_str = ", ".join({f.category for f in findings}) if findings else "clean validation"

    # Contextual recall from Hindsight
    recall_res = hindsight.recall_vendor_history(
        vendor_name=vendor_label,
        query=f"Prior invoices, {categories_str}, tax mismatches, PO discrepancies, and resolutions for {vendor_label}",
        category=findings[0].category if findings else None,
    )
    recalled_memories = recall_res.get("memories", [])
    invoice.recalled_evidence_json = recalled_memories

    # Draft explainable recommendation
    invoice_facts = {
        "vendor_name": vendor_label,
        "invoice_number": invoice.invoice_number,
        "invoice_date": invoice.invoice_date,
        "purchase_order_number": invoice.purchase_order_number,
        "currency": invoice.currency,
        "subtotal": invoice.subtotal,
        "tax_total": invoice.tax_total,
        "total": invoice.total,
    }
    exc_dicts = [
        {"category": f.category, "severity": f.severity, "description": f.description}
        for f in findings
    ]
    recommendation = llm.draft_recommendation(invoice_facts, exc_dicts, recalled_memories)
    if not recall_res.get("available"):
        recommendation += "\n\n> *Note: Hindsight historical memory was temporarily unavailable during this analysis; validation ran deterministically.*"

    invoice.ai_recommendation = recommendation
    invoice.status = "EXCEPTION_FOUND" if findings else "READY_FOR_APPROVAL"

    # Transactional outbox: create MemoryEvent(PENDING) + AuditLog in same commit
    event_type = "invoice_exception" if findings else "invoice_received"
    vendor_slug = "".join(c if c.isalnum() else "-" for c in vendor_label.lower()).strip("-") or "unknown"
    doc_id = f"{event_type}-{invoice.id}-{uuid.uuid4().hex[:8]}"

    if findings:
        summary_text = (
            f"Invoice {invoice.invoice_number or invoice.id} from {vendor_label} "
            f"(dated {invoice.invoice_date or 'N/A'}, PO {invoice.purchase_order_number or 'N/A'}, "
            f"subtotal {invoice.currency} {invoice.subtotal}, tax {invoice.currency} {invoice.tax_total}, "
            f"total {invoice.currency} {invoice.total}) triggered exception(s): "
            + "; ".join(f"[{f.category}] {f.description}" for f in findings)
        )
        tags = [f"vendor:{vendor_slug}", f"category:{findings[0].category.lower()}", "type:invoice_exception"]
    else:
        summary_text = (
            f"Invoice {invoice.invoice_number or invoice.id} from {vendor_label} "
            f"(dated {invoice.invoice_date or 'N/A'}, total {invoice.currency} {invoice.total}) "
            f"passed deterministic validation cleanly."
        )
        tags = [f"vendor:{vendor_slug}", "category:clean", "type:invoice_received"]

    mem_event = MemoryEvent(
        organization_id=invoice.organization_id,
        vendor_id=invoice.vendor_id,
        invoice_id=invoice.id,
        event_type=event_type,
        hindsight_document_id=doc_id,
        payload_content=summary_text,
        payload_context=f"Memora AP {event_type} for {vendor_label}",
        payload_tags=tags,
        sync_status="PENDING",
    )
    db.add(mem_event)

    record_audit_log(
        db,
        organization_id=invoice.organization_id,
        action="INVOICE_ANALYZED",
        entity_type="invoice",
        entity_id=invoice.id,
        details={
            "status": invoice.status,
            "exception_count": len(created_exceptions),
            "categories": [f.category for f in findings],
            "hindsight_available": recall_res.get("available", False),
        },
    )
    db.commit()
    db.refresh(invoice)
    db.refresh(mem_event)

    # Sync to Hindsight AFTER DB commit
    hindsight.retain_event(
        db=db,
        memory_event=mem_event,
        content=summary_text,
        context=mem_event.payload_context or "Memora AP invoice event",
        timestamp=f"{invoice.invoice_date}T00:00:00Z" if invoice.invoice_date else None,
        tags=tags,
    )

    return _build_invoice_out(db, invoice)


@router.post("/{invoice_id}/approve", response_model=InvoiceOut)
def approve_invoice(
    invoice_id: str,
    payload: ApproveRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found.")

    actor = db.query(User).filter(User.id == payload.actor_user_id).first()
    if not actor:
        raise HTTPException(status_code=404, detail="Approving user not found.")

    role_header = request.headers.get("x-user-role")
    effective_role = role_header or actor.role
    if effective_role not in ("finance_manager", "financial_controller"):
        raise HTTPException(
            status_code=403,
            detail="Only Finance Manager or Financial Controller roles can approve or reject invoices.",
        )

    open_exceptions = (
        db.query(InvoiceException)
        .filter(InvoiceException.invoice_id == invoice.id, InvoiceException.status == "OPEN")
        .count()
    )
    if payload.decision == "APPROVED" and open_exceptions > 0:
        raise HTTPException(
            status_code=400,
            detail="Cannot approve an invoice with unresolved OPEN exceptions.",
        )

    approval = Approval(
        invoice_id=invoice.id,
        approver_user_id=actor.id,
        decision=payload.decision,
        comment=payload.comment,
    )
    db.add(approval)
    invoice.status = payload.decision

    record_audit_log(
        db,
        organization_id=invoice.organization_id,
        actor_user_id=actor.id,
        action=f"INVOICE_{payload.decision}",
        entity_type="invoice",
        entity_id=invoice.id,
        details={"decision": payload.decision, "comment": payload.comment, "role": actor.role},
    )
    db.commit()
    db.refresh(invoice)
    return _build_invoice_out(db, invoice)
