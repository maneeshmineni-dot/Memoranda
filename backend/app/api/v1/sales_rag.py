from typing import Optional

from fastapi import APIRouter, Depends, Form, HTTPException, Request, UploadFile
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.domain import Organization, SalesChunk, SalesDocument
from app.schemas.sales_rag import (
    SalesCategory,
    SalesChunkOut,
    SalesDocumentOut,
    SalesIngestResponse,
    SalesQueryRequest,
    SalesQueryResponse,
)
from app.services.audit_service import record_audit_log
from app.services.sales_rag_service import SalesRAGService

router = APIRouter(prefix="/sales-rag", tags=["sales-rag"])


def _get_default_org(db: Session) -> Organization:
    org = db.query(Organization).first()
    if not org:
        org = Organization(name="Default Organization")
        db.add(org)
        db.commit()
        db.refresh(org)
    return org


def get_sales_rag_service() -> SalesRAGService:
    return SalesRAGService()


@router.post("/ingest", response_model=SalesIngestResponse)
async def ingest_sales_document(
    request: Request,
    file: UploadFile,
    category: SalesCategory = Form(default="general"),
    db: Session = Depends(get_db),
    rag_service: SalesRAGService = Depends(get_sales_rag_service),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Filename is required.")

    raw_bytes = await file.read()
    org = _get_default_org(db)
    actor_user_id = request.headers.get("X-User-Id")

    try:
        result = rag_service.ingest_file(
            db=db,
            organization_id=org.id,
            filename=file.filename,
            raw_bytes=raw_bytes,
            category=category,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    record_audit_log(
        db=db,
        organization_id=org.id,
        actor_user_id=actor_user_id,
        action="SALES_DOCUMENT_INGESTED" if not result.deduplicated else "SALES_DOCUMENT_DEDUPLICATED",
        entity_type="sales_document",
        entity_id=result.document.id,
        details={
            "filename": result.document.filename,
            "source_type": result.document.source_type,
            "category": result.document.category,
            "chunks_indexed": result.chunks_indexed,
            "deduplicated": result.deduplicated,
        },
    )
    db.commit()
    return result


@router.get("/documents", response_model=list[SalesDocumentOut])
def list_sales_documents(
    category: Optional[str] = None,
    source_type: Optional[str] = None,
    db: Session = Depends(get_db),
):
    org = _get_default_org(db)
    q = db.query(SalesDocument).filter(SalesDocument.organization_id == org.id)
    if category:
        q = q.filter(SalesDocument.category == category)
    if source_type:
        q = q.filter(SalesDocument.source_type == source_type)
    docs = q.order_by(SalesDocument.created_at.desc()).all()
    return [SalesDocumentOut.model_validate(d) for d in docs]


@router.get("/documents/{document_id}/chunks", response_model=list[SalesChunkOut])
def list_document_chunks(document_id: str, db: Session = Depends(get_db)):
    org = _get_default_org(db)
    doc = (
        db.query(SalesDocument)
        .filter(SalesDocument.id == document_id, SalesDocument.organization_id == org.id)
        .first()
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Sales document not found.")
    chunks = (
        db.query(SalesChunk)
        .filter(SalesChunk.document_id == doc.id)
        .order_by(SalesChunk.chunk_index.asc())
        .all()
    )
    return [SalesChunkOut.model_validate(c) for c in chunks]


@router.delete("/documents/{document_id}")
def delete_sales_document(
    request: Request,
    document_id: str,
    db: Session = Depends(get_db),
    rag_service: SalesRAGService = Depends(get_sales_rag_service),
):
    org = _get_default_org(db)
    deleted = rag_service.delete_document(db=db, organization_id=org.id, document_id=document_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Sales document not found.")

    record_audit_log(
        db=db,
        organization_id=org.id,
        actor_user_id=request.headers.get("X-User-Id"),
        action="SALES_DOCUMENT_DELETED",
        entity_type="sales_document",
        entity_id=document_id,
        details={},
    )
    db.commit()
    return {"deleted": True, "document_id": document_id}


@router.post("/query", response_model=SalesQueryResponse)
def query_sales_rag(
    payload: SalesQueryRequest,
    db: Session = Depends(get_db),
    rag_service: SalesRAGService = Depends(get_sales_rag_service),
):
    org = _get_default_org(db)
    return rag_service.query(db=db, organization_id=org.id, req=payload)
