from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


InvoiceStatus = Literal[
    "RECEIVED",
    "EXTRACTING",
    "NEEDS_REVIEW",
    "VALIDATING",
    "EXCEPTION_FOUND",
    "READY_FOR_APPROVAL",
    "APPROVED",
    "REJECTED",
    "PAID",
]

ExceptionCategory = Literal[
    "DUPLICATE_INVOICE",
    "VENDOR_MISMATCH",
    "PO_MISMATCH",
    "TAX_MISMATCH",
    "TOTAL_MISMATCH",
    "MISSING_FIELD",
    "PAYMENT_TERMS_MISMATCH",
    "OTHER",
]

ExceptionSeverity = Literal["LOW", "MEDIUM", "HIGH"]
ResolutionType = Literal["REQUEST_CORRECTION", "ACCEPT_EXPLANATION", "MARK_FALSE_POSITIVE"]
UserRole = Literal["ap_executive", "finance_manager", "financial_controller"]


class ExtractedInvoiceSchema(BaseModel):
    vendor_name: Optional[str] = None
    invoice_number: Optional[str] = None
    invoice_date: Optional[str] = None
    due_date: Optional[str] = None
    currency: str = "INR"
    subtotal: Optional[float] = None
    tax_total: Optional[float] = None
    total: Optional[float] = None
    purchase_order_number: Optional[str] = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    warnings: list[str] = Field(default_factory=list)


class InvoiceJsonCreate(BaseModel):
    raw_text: str = Field(..., min_length=1)
    filename: str = "manual_input.txt"
    actor_user_id: Optional[str] = None


class InvoicePatch(BaseModel):
    vendor_id: Optional[str] = None
    extracted_vendor_name: Optional[str] = None
    invoice_number: Optional[str] = None
    invoice_date: Optional[str] = None
    due_date: Optional[str] = None
    currency: Optional[str] = None
    subtotal: Optional[float] = None
    tax_total: Optional[float] = None
    total: Optional[float] = None
    purchase_order_number: Optional[str] = None
    actor_user_id: Optional[str] = None


class InvoiceExceptionOut(BaseModel):
    id: str
    invoice_id: str
    category: str
    severity: str
    description: str
    status: str
    resolution_type: Optional[str] = None
    resolution_comment: Optional[str] = None
    detected_at: datetime
    resolved_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class ApprovalOut(BaseModel):
    id: str
    invoice_id: str
    approver_user_id: str
    approver_name: Optional[str] = None
    decision: str
    comment: Optional[str] = None
    decided_at: datetime


class AuditLogOut(BaseModel):
    id: str
    organization_id: str
    actor_user_id: Optional[str] = None
    actor_name: Optional[str] = None
    action: str
    entity_type: str
    entity_id: str
    details_json: dict[str, Any]
    created_at: datetime


class InvoiceOut(BaseModel):
    id: str
    organization_id: str
    vendor_id: Optional[str] = None
    vendor_name: Optional[str] = None
    extracted_vendor_name: Optional[str] = None
    invoice_number: Optional[str] = None
    invoice_date: Optional[str] = None
    due_date: Optional[str] = None
    currency: str
    subtotal: Optional[float] = None
    tax_total: Optional[float] = None
    total: Optional[float] = None
    purchase_order_number: Optional[str] = None
    status: str
    extraction_confidence: Optional[float] = None
    ai_recommendation: Optional[str] = None
    recalled_evidence_json: list[dict[str, Any]] = Field(default_factory=list)
    file_path: Optional[str] = None
    raw_text: Optional[str] = None
    created_at: datetime
    exceptions: list[InvoiceExceptionOut] = Field(default_factory=list)
    approvals: list[ApprovalOut] = Field(default_factory=list)
    audit_logs: list[AuditLogOut] = Field(default_factory=list)


class InvoiceListItem(BaseModel):
    id: str
    organization_id: str
    vendor_id: Optional[str] = None
    vendor_name: Optional[str] = None
    extracted_vendor_name: Optional[str] = None
    invoice_number: Optional[str] = None
    invoice_date: Optional[str] = None
    due_date: Optional[str] = None
    currency: str
    subtotal: Optional[float] = None
    tax_total: Optional[float] = None
    total: Optional[float] = None
    purchase_order_number: Optional[str] = None
    status: str
    extraction_confidence: Optional[float] = None
    open_exception_count: int = 0
    created_at: datetime


class ApproveRequest(BaseModel):
    decision: Literal["APPROVED", "REJECTED"]
    comment: Optional[str] = ""
    actor_user_id: str


class ResolveExceptionRequest(BaseModel):
    resolution_type: ResolutionType
    employee_comment: str = Field(..., min_length=3)
    actor_user_id: str


class MemoryRecallRequest(BaseModel):
    query: str = Field(..., min_length=1)
    vendor_name: Optional[str] = None
    category: Optional[str] = None


class MemoryReflectRequest(BaseModel):
    query: str = Field(..., min_length=1)
    vendor_name: Optional[str] = None
