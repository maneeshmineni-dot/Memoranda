from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.domain import MemoryEvent, Vendor
from app.schemas.ap import MemoryRecallRequest, MemoryReflectRequest
from app.services.hindsight_service import HindsightService

router = APIRouter(prefix="/memory", tags=["memory"])


@router.post("/recall")
def recall_memory(payload: MemoryRecallRequest):
    hindsight = HindsightService()
    return hindsight.recall_vendor_history(
        vendor_name=payload.vendor_name or "",
        query=payload.query,
        category=payload.category,
    )


@router.post("/reflect")
def reflect_memory(payload: MemoryReflectRequest):
    hindsight = HindsightService()
    return hindsight.reflect_vendor_patterns(
        vendor_name=payload.vendor_name or "all vendors",
        query=payload.query,
    )


@router.get("/events")
def list_memory_events(
    sync_status: Optional[str] = None,
    vendor_id: Optional[str] = None,
    db: Session = Depends(get_db),
):
    q = db.query(MemoryEvent)
    if sync_status:
        q = q.filter(MemoryEvent.sync_status == sync_status)
    if vendor_id:
        q = q.filter(MemoryEvent.vendor_id == vendor_id)
    events = q.order_by(MemoryEvent.created_at.desc()).limit(200).all()
    vendors = {v.id: v.name for v in db.query(Vendor).all()}
    return [
        {
            "id": e.id,
            "organization_id": e.organization_id,
            "vendor_id": e.vendor_id,
            "vendor_name": vendors.get(e.vendor_id) if e.vendor_id else None,
            "invoice_id": e.invoice_id,
            "event_type": e.event_type,
            "hindsight_document_id": e.hindsight_document_id,
            "payload_content": e.payload_content,
            "payload_context": e.payload_context,
            "payload_tags": e.payload_tags or [],
            "sync_status": e.sync_status,
            "error_message": e.error_message,
            "created_at": e.created_at,
            "synced_at": e.synced_at,
        }
        for e in events
    ]


@router.post("/events/{event_id}/retry")
def retry_memory_event(event_id: str, db: Session = Depends(get_db)):
    event = db.query(MemoryEvent).filter(MemoryEvent.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Memory event not found.")

    hindsight = HindsightService()
    updated = hindsight.retain_event(
        db=db,
        memory_event=event,
        content=event.payload_content or f"{event.event_type} event {event.hindsight_document_id}",
        context=event.payload_context or "Memora AP retry sync",
        tags=event.payload_tags or [],
    )
    return {
        "id": updated.id,
        "sync_status": updated.sync_status,
        "error_message": updated.error_message,
        "synced_at": updated.synced_at,
    }
