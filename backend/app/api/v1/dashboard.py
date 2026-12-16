from collections import defaultdict
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.domain import AuditLog, Invoice, InvoiceException, MemoryEvent, User, Vendor

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("/summary")
def get_dashboard_summary(db: Session = Depends(get_db)):
    total_invoices = db.query(Invoice).count()
    open_exceptions = db.query(InvoiceException).filter(InvoiceException.status == "OPEN").count()
    resolved_count = db.query(InvoiceException).filter(InvoiceException.status == "RESOLVED").count()
    duplicate_count = (
        db.query(InvoiceException)
        .filter(InvoiceException.category == "DUPLICATE_INVOICE")
        .count()
    )
    ready_for_approval = db.query(Invoice).filter(Invoice.status == "READY_FOR_APPROVAL").count()
    approved_count = db.query(Invoice).filter(Invoice.status == "APPROVED").count()

    vendors = {v.id: v.name for v in db.query(Vendor).all()}
    all_exceptions = (
        db.query(InvoiceException, Invoice)
        .join(Invoice, InvoiceException.invoice_id == Invoice.id)
        .all()
    )

    vendor_breakdown_map: dict[str, dict[str, int]] = defaultdict(lambda: {"open": 0, "resolved": 0, "total": 0})
    category_breakdown_map: dict[str, int] = defaultdict(int)
    resolution_breakdown_map: dict[str, int] = defaultdict(int)

    for exc, inv in all_exceptions:
        v_name = vendors.get(inv.vendor_id) if inv.vendor_id else (inv.extracted_vendor_name or "Unknown")
        vendor_breakdown_map[v_name]["total"] += 1
        if exc.status == "OPEN":
            vendor_breakdown_map[v_name]["open"] += 1
        else:
            vendor_breakdown_map[v_name]["resolved"] += 1
            if exc.resolution_type:
                resolution_breakdown_map[exc.resolution_type] += 1
        category_breakdown_map[exc.category] += 1

    vendor_breakdown = [
        {"vendor": name, "open": counts["open"], "resolved": counts["resolved"], "total": counts["total"]}
        for name, counts in sorted(vendor_breakdown_map.items(), key=lambda x: x[1]["total"], reverse=True)
    ]

    category_breakdown = [
        {"category": cat, "count": count}
        for cat, count in sorted(category_breakdown_map.items(), key=lambda x: x[1], reverse=True)
    ]

    resolution_breakdown = [
        {"resolution_type": rtype, "count": count}
        for rtype, count in sorted(resolution_breakdown_map.items(), key=lambda x: x[1], reverse=True)
    ]

    user_map = {u.id: u.name for u in db.query(User).all()}
    recent_logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(15).all()

    failed_memory_events = db.query(MemoryEvent).filter(MemoryEvent.sync_status == "FAILED").count()

    return {
        "kpis": {
            "total_invoices": total_invoices,
            "open_exceptions": open_exceptions,
            "resolved_count": resolved_count,
            "duplicate_count": duplicate_count,
            "ready_for_approval": ready_for_approval,
            "approved_count": approved_count,
            "failed_memory_events": failed_memory_events,
        },
        "vendor_breakdown": vendor_breakdown,
        "category_breakdown": category_breakdown,
        "resolution_breakdown": resolution_breakdown,
        "recent_audit_logs": [
            {
                "id": log.id,
                "action": log.action,
                "entity_type": log.entity_type,
                "entity_id": log.entity_id,
                "actor_name": user_map.get(log.actor_user_id) if log.actor_user_id else "System",
                "details_json": log.details_json or {},
                "created_at": log.created_at,
            }
            for log in recent_logs
        ],
    }
