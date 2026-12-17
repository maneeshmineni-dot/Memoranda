from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


SalesCategory = Literal[
    "orders",
    "deals",
    "pipeline",
    "proposals",
    "contracts",
    "playbooks",
    "general",
]


class SalesDocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    organization_id: str
    filename: str
    source_type: str
    category: str
    content_hash: str
    row_count: int | None = None
    chunk_count: int
    status: str
    metadata_json: dict[str, Any] = Field(default_factory=dict)
    error_message: str | None = None
    created_at: datetime
    updated_at: datetime


class SalesChunkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    document_id: str
    chunk_index: int
    content: str
    token_estimate: int
    metadata_json: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class SalesIngestResponse(BaseModel):
    document: SalesDocumentOut
    deduplicated: bool = False
    chunks_indexed: int


class SalesQueryRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=2000)
    top_k: int = Field(default=6, ge=1, le=20)
    category: SalesCategory | None = None
    source_type: str | None = None
    document_ids: list[str] | None = None
    hybrid_alpha: float = Field(default=0.6, ge=0.0, le=1.0)


class SalesCitation(BaseModel):
    citation_number: int
    chunk_id: str
    document_id: str
    filename: str
    category: str
    source_type: str
    score: float
    dense_score: float | None = None
    bm25_score: float | None = None
    excerpt: str
    metadata: dict[str, Any] = Field(default_factory=dict)


class SalesQueryResponse(BaseModel):
    answer: str
    citations: list[SalesCitation] = Field(default_factory=list)
    model_used: str
    retrieval_stats: dict[str, Any] = Field(default_factory=dict)
