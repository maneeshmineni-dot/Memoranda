from dataclasses import dataclass
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.domain import Invoice, InvoiceException, PurchaseOrder, Vendor


@dataclass
class ValidationFinding:
    category: str
    severity: str
    description: str


def _normalize_invoice_number(inv_no: Optional[str]) -> str:
    if not inv_no:
        return ""
    return "".join(ch for ch in inv_no.upper() if ch.isalnum())


def match_vendor(db: Session, organization_id: str, vendor_name: Optional[str]) -> Optional[Vendor]:
    if not vendor_name:
        return None
    cleaned = vendor_name.strip().lower()
    vendors = db.query(Vendor).filter(Vendor.organization_id == organization_id).all()
    for v in vendors:
        if v.name.strip().lower() == cleaned:
            return v
    for v in vendors:
        v_lower = v.name.strip().lower()
        if v_lower in cleaned or cleaned in v_lower:
            return v
    return None


def validate_invoice(db: Session, invoice: Invoice) -> tuple[Optional[Vendor], list[ValidationFinding]]:
    findings: list[ValidationFinding] = []

    # 1. Required fields check
    missing: list[str] = []
    if not (invoice.extracted_vendor_name or invoice.vendor_id):
        missing.append("vendor_name")
    if not invoice.invoice_number:
        missing.append("invoice_number")
    if not invoice.invoice_date:
        missing.append("invoice_date")
    if invoice.total is None:
        missing.append("total")

    if missing:
        findings.append(
            ValidationFinding(
                category="MISSING_FIELD",
                severity="HIGH",
                description=f"Missing required invoice field(s): {', '.join(missing)}.",
            )
        )

    # 2. Vendor master match
    vendor: Optional[Vendor] = None
    if invoice.vendor_id:
        vendor = db.query(Vendor).filter(
            Vendor.id == invoice.vendor_id,
            Vendor.organization_id == invoice.organization_id,
        ).first()
    if not vendor and invoice.extracted_vendor_name:
        vendor = match_vendor(db, invoice.organization_id, invoice.extracted_vendor_name)

    if not vendor and invoice.extracted_vendor_name:
        findings.append(
            ValidationFinding(
                category="VENDOR_MISMATCH",
                severity="HIGH",
                description=f"Extracted vendor '{invoice.extracted_vendor_name}' does not match any approved vendor in master records.",
            )
        )

    # 3. Arithmetic check
    if invoice.subtotal is not None and invoice.tax_total is not None and invoice.total is not None:
        expected_total = invoice.subtotal + invoice.tax_total
        if abs(expected_total - invoice.total) > 0.02:
            findings.append(
                ValidationFinding(
                    category="TOTAL_MISMATCH",
                    severity="HIGH",
                    description=(
                        f"Arithmetic mismatch: subtotal ({invoice.subtotal:.2f}) + tax ({invoice.tax_total:.2f}) "
                        f"= {expected_total:.2f}, but invoice total is {invoice.total:.2f}."
                    ),
                )
            )

    # 4. Purchase Order check
    linked_po: Optional[PurchaseOrder] = None
    if invoice.purchase_order_number:
        linked_po = (
            db.query(PurchaseOrder)
            .filter(
                PurchaseOrder.organization_id == invoice.organization_id,
                func.upper(PurchaseOrder.po_number) == invoice.purchase_order_number.strip().upper(),
            )
            .first()
        )
        if not linked_po:
            findings.append(
                ValidationFinding(
                    category="PO_MISMATCH",
                    severity="HIGH",
                    description=f"Referenced PO '{invoice.purchase_order_number}' was not found in purchase orders.",
                )
            )
        elif vendor and linked_po.vendor_id != vendor.id:
            findings.append(
                ValidationFinding(
                    category="PO_MISMATCH",
                    severity="HIGH",
                    description=f"PO '{linked_po.po_number}' belongs to another vendor, not '{vendor.name}'.",
                )
            )
        elif invoice.subtotal is not None and abs(invoice.subtotal - linked_po.subtotal) > 0.02:
            findings.append(
                ValidationFinding(
                    category="PO_MISMATCH",
                    severity="MEDIUM",
                    description=(
                        f"Invoice subtotal ({invoice.currency} {invoice.subtotal:.2f}) does not match "
                        f"PO {linked_po.po_number} subtotal ({linked_po.currency} {linked_po.subtotal:.2f})."
                    ),
                )
            )

    # 5. Tax check against vendor expected_tax_rate or linked PO tax_total
    if invoice.subtotal is not None and invoice.tax_total is not None and invoice.subtotal > 0:
        actual_rate = invoice.tax_total / invoice.subtotal
        if linked_po and abs(invoice.tax_total - linked_po.tax_total) > 0.02:
            expected_pct = (linked_po.tax_total / linked_po.subtotal * 100) if linked_po.subtotal else 0.0
            actual_pct = actual_rate * 100
            findings.append(
                ValidationFinding(
                    category="TAX_MISMATCH",
                    severity="HIGH",
                    description=(
                        f"Tax billed at {actual_pct:.1f}% ({invoice.currency} {invoice.tax_total:.2f}) instead of "
                        f"contracted {expected_pct:.1f}% ({linked_po.currency} {linked_po.tax_total:.2f}) on {linked_po.po_number}."
                    ),
                )
            )
        elif vendor and not linked_po:
            expected_tax = invoice.subtotal * vendor.expected_tax_rate
            if abs(invoice.tax_total - expected_tax) > 0.02:
                findings.append(
                    ValidationFinding(
                        category="TAX_MISMATCH",
                        severity="HIGH",
                        description=(
                            f"Tax billed at {actual_rate * 100:.1f}% ({invoice.currency} {invoice.tax_total:.2f}) "
                            f"vs vendor master expected rate {vendor.expected_tax_rate * 100:.1f}% ({invoice.currency} {expected_tax:.2f})."
                        ),
                    )
                )

    # 6. Duplicate candidate check
    norm_no = _normalize_invoice_number(invoice.invoice_number)
    if norm_no and vendor and invoice.total is not None:
        candidates = (
            db.query(Invoice)
            .filter(
                Invoice.organization_id == invoice.organization_id,
                Invoice.vendor_id == vendor.id,
                Invoice.id != invoice.id,
                Invoice.currency == invoice.currency,
            )
            .all()
        )
        for cand in candidates:
            if (
                _normalize_invoice_number(cand.invoice_number) == norm_no
                and cand.total is not None
                and abs(cand.total - invoice.total) <= 0.02
            ):
                findings.append(
                    ValidationFinding(
                        category="DUPLICATE_INVOICE",
                        severity="HIGH",
                        description=(
                            f"Duplicate invoice candidate: matches existing invoice {cand.invoice_number} "
                            f"(ID {cand.id[:8]}, {cand.currency} {cand.total:.2f}, status {cand.status})."
                        ),
                    )
                )
                break

    return vendor, findings


def replace_open_exceptions(db: Session, invoice: Invoice, findings: list[ValidationFinding]) -> list[InvoiceException]:
    """Clear prior OPEN exceptions on re-analysis and persist new deterministic findings."""
    db.query(InvoiceException).filter(
        InvoiceException.invoice_id == invoice.id,
        InvoiceException.status == "OPEN",
    ).delete(synchronize_session=False)

    created: list[InvoiceException] = []
    for f in findings:
        exc = InvoiceException(
            invoice_id=invoice.id,
            category=f.category,
            severity=f.severity,
            description=f.description,
            status="OPEN",
        )
        db.add(exc)
        created.append(exc)
    return created
