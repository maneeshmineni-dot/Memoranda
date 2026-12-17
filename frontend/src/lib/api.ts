export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";

export type UserRole = "ap_executive" | "finance_manager" | "financial_controller";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface InvoiceException {
  id: string;
  invoice_id: string;
  category: string;
  severity: "LOW" | "MEDIUM" | "HIGH";
  description: string;
  status: "OPEN" | "RESOLVED";
  resolution_type?: string | null;
  resolution_comment?: string | null;
  detected_at: string;
  resolved_at?: string | null;
  invoice_number?: string | null;
  invoice_date?: string | null;
  vendor_id?: string | null;
  vendor_name?: string | null;
  currency?: string;
  total?: number | null;
}

export interface ApprovalRecord {
  id: string;
  invoice_id: string;
  approver_user_id: string;
  approver_name?: string | null;
  decision: "APPROVED" | "REJECTED";
  comment?: string | null;
  decided_at: string;
}

export interface AuditLogEntry {
  id: string;
  organization_id?: string;
  actor_user_id?: string | null;
  actor_name?: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  details_json: Record<string, unknown>;
  created_at: string;
}

export interface RecalledMemoryItem {
  id?: string;
  content: string;
  context?: string;
  timestamp?: string;
  type?: string;
  tags?: string[];
}

export interface InvoiceDetail {
  id: string;
  organization_id: string;
  vendor_id?: string | null;
  vendor_name?: string | null;
  extracted_vendor_name?: string | null;
  invoice_number?: string | null;
  invoice_date?: string | null;
  due_date?: string | null;
  currency: string;
  subtotal?: number | null;
  tax_total?: number | null;
  total?: number | null;
  purchase_order_number?: string | null;
  status: string;
  extraction_confidence?: number | null;
  ai_recommendation?: string | null;
  recalled_evidence_json: RecalledMemoryItem[];
  file_path?: string | null;
  raw_text?: string | null;
  created_at: string;
  exceptions: InvoiceException[];
  approvals: ApprovalRecord[];
  audit_logs: AuditLogEntry[];
}

export interface InvoiceListItem {
  id: string;
  organization_id: string;
  vendor_id?: string | null;
  vendor_name?: string | null;
  extracted_vendor_name?: string | null;
  invoice_number?: string | null;
  invoice_date?: string | null;
  due_date?: string | null;
  currency: string;
  subtotal?: number | null;
  tax_total?: number | null;
  total?: number | null;
  purchase_order_number?: string | null;
  status: string;
  extraction_confidence?: number | null;
  open_exception_count: number;
  created_at: string;
}

export interface VendorSummary {
  id: string;
  organization_id: string;
  name: string;
  tax_id?: string | null;
  contact_email?: string | null;
  expected_tax_rate: number;
  payment_terms: string;
  invoice_count: number;
  open_exception_count: number;
  total_exception_count: number;
  created_at: string;
}

export interface MemoryEventItem {
  id: string;
  organization_id: string;
  vendor_id?: string | null;
  vendor_name?: string | null;
  invoice_id?: string | null;
  event_type: string;
  hindsight_document_id: string;
  payload_content?: string | null;
  payload_context?: string | null;
  payload_tags: string[];
  sync_status: "PENDING" | "SYNCED" | "FAILED";
  error_message?: string | null;
  created_at: string;
  synced_at?: string | null;
}

export interface DashboardSummary {
  kpis: {
    total_invoices: number;
    open_exceptions: number;
    resolved_count: number;
    duplicate_count: number;
    ready_for_approval: number;
    approved_count: number;
    failed_memory_events: number;
  };
  vendor_breakdown: Array<{ vendor: string; open: number; resolved: number; total: number }>;
  category_breakdown: Array<{ category: string; count: number }>;
  resolution_breakdown: Array<{ resolution_type: string; count: number }>;
  recent_audit_logs: AuditLogEntry[];
}

const ACTIVE_USER_STORAGE_KEY = "memora_ap_active_user";

export function getStoredActiveUser(): UserProfile | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(ACTIVE_USER_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export function setStoredActiveUser(user: UserProfile): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(ACTIVE_USER_STORAGE_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event("memora-user-changed"));
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    cache: "no-store",
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      msg = data.detail || msg;
    } catch {
      // ignore parse failure
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => apiFetch<{ status: string; environment: string; hindsight: Record<string, unknown> }>("/health"),
  getDashboardSummary: () => apiFetch<DashboardSummary>("/dashboard/summary"),
  getSystemConfig: () =>
    apiFetch<{
      organization: { id: string; name: string } | null;
      users: UserProfile[];
      llm: { provider: string; model: string; fallback_model: string; configured: boolean };
      hindsight: Record<string, unknown>;
    }>("/system/config"),

  listInvoices: (params?: { status?: string; vendor_id?: string }) => {
    const sp = new URLSearchParams();
    if (params?.status) sp.set("status", params.status);
    if (params?.vendor_id) sp.set("vendor_id", params.vendor_id);
    const qs = sp.toString();
    return apiFetch<InvoiceListItem[]>(`/invoices${qs ? `?${qs}` : ""}`);
  },
  getInvoice: (id: string) => apiFetch<InvoiceDetail>(`/invoices/${id}`),
  uploadInvoiceFile: (file: File, actorUserId?: string) => {
    const fd = new FormData();
    fd.append("file", file);
    if (actorUserId) fd.append("actor_user_id", actorUserId);
    return apiFetch<InvoiceDetail>("/invoices", { method: "POST", body: fd });
  },
  uploadInvoiceText: (rawText: string, actorUserId?: string) =>
    apiFetch<InvoiceDetail>("/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ raw_text: rawText, actor_user_id: actorUserId }),
    }),
  patchInvoice: (id: string, payload: Record<string, unknown>) =>
    apiFetch<InvoiceDetail>(`/invoices/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  analyzeInvoice: (id: string) =>
    apiFetch<InvoiceDetail>(`/invoices/${id}/analyze`, { method: "POST" }),
  approveInvoice: (id: string, decision: "APPROVED" | "REJECTED", comment: string, actorUserId: string, role: UserRole) =>
    apiFetch<InvoiceDetail>(`/invoices/${id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": role },
      body: JSON.stringify({ decision, comment, actor_user_id: actorUserId }),
    }),

  listExceptions: (params?: { status?: string; category?: string; severity?: string }) => {
    const sp = new URLSearchParams();
    if (params?.status) sp.set("status", params.status);
    if (params?.category) sp.set("category", params.category);
    if (params?.severity) sp.set("severity", params.severity);
    const qs = sp.toString();
    return apiFetch<InvoiceException[]>(`/exceptions${qs ? `?${qs}` : ""}`);
  },
  resolveException: (
    exceptionId: string,
    payload: { resolution_type: string; employee_comment: string; actor_user_id: string }
  ) =>
    apiFetch<InvoiceException>(`/exceptions/${exceptionId}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  listVendors: () => apiFetch<VendorSummary[]>("/vendors"),
  getVendor: (id: string) => apiFetch<Record<string, unknown>>(`/vendors/${id}`),
  getVendorHistory: (id: string) => apiFetch<Record<string, unknown>>(`/vendors/${id}/history`),
  getVendorInsights: (id: string) =>
    apiFetch<{
      vendor_id: string;
      vendor_name: string;
      available: boolean;
      pattern_summary: string;
      facts: RecalledMemoryItem[];
      message?: string;
    }>(`/vendors/${id}/insights`),

  listMemoryEvents: (syncStatus?: string) =>
    apiFetch<MemoryEventItem[]>(`/memory/events${syncStatus ? `?sync_status=${syncStatus}` : ""}`),
  retryMemoryEvent: (eventId: string) =>
    apiFetch<{ id: string; sync_status: string; error_message?: string | null }>(`/memory/events/${eventId}/retry`, {
      method: "POST",
    }),
  recallMemory: (query: string, vendorName?: string, category?: string) =>
    apiFetch<{ available: boolean; memories: RecalledMemoryItem[]; message?: string }>("/memory/recall", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, vendor_name: vendorName || null, category: category || null }),
    }),
  reflectMemory: (query: string, vendorName?: string) =>
    apiFetch<{ available: boolean; text: string; facts: RecalledMemoryItem[]; message?: string }>("/memory/reflect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, vendor_name: vendorName || null }),
    }),

  ingestSalesDocument: (file: File, category: SalesCategory, actorUserId?: string) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("category", category);
    const headers: Record<string, string> = {};
    if (actorUserId) headers["X-User-Id"] = actorUserId;
    return apiFetch<SalesIngestResponse>("/sales-rag/ingest", {
      method: "POST",
      headers,
      body: fd,
    });
  },
  listSalesDocuments: (params?: { category?: string; source_type?: string }) => {
    const sp = new URLSearchParams();
    if (params?.category) sp.set("category", params.category);
    if (params?.source_type) sp.set("source_type", params.source_type);
    const qs = sp.toString();
    return apiFetch<SalesDocumentItem[]>(`/sales-rag/documents${qs ? `?${qs}` : ""}`);
  },
  listSalesChunks: (documentId: string) =>
    apiFetch<SalesChunkItem[]>(`/sales-rag/documents/${documentId}/chunks`),
  deleteSalesDocument: (documentId: string, actorUserId?: string) => {
    const headers: Record<string, string> = {};
    if (actorUserId) headers["X-User-Id"] = actorUserId;
    return apiFetch<{ deleted: boolean; document_id: string }>(`/sales-rag/documents/${documentId}`, {
      method: "DELETE",
      headers,
    });
  },
  querySalesRag: (payload: {
    query: string;
    top_k?: number;
    category?: SalesCategory | null;
    source_type?: string | null;
    document_ids?: string[] | null;
    hybrid_alpha?: number;
  }) =>
    apiFetch<SalesQueryResponse>("/sales-rag/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
};

export type SalesCategory =
  | "orders"
  | "deals"
  | "pipeline"
  | "proposals"
  | "contracts"
  | "playbooks"
  | "general";

export interface SalesDocumentItem {
  id: string;
  organization_id: string;
  filename: string;
  source_type: string;
  category: SalesCategory;
  content_hash: string;
  row_count?: number | null;
  chunk_count: number;
  status: string;
  metadata_json: Record<string, unknown>;
  error_message?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SalesChunkItem {
  id: string;
  document_id: string;
  chunk_index: number;
  content: string;
  token_estimate: number;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

export interface SalesIngestResponse {
  document: SalesDocumentItem;
  deduplicated: boolean;
  chunks_indexed: number;
}

export interface SalesCitation {
  citation_number: number;
  chunk_id: string;
  document_id: string;
  filename: string;
  category: string;
  source_type: string;
  score: number;
  dense_score?: number | null;
  bm25_score?: number | null;
  excerpt: string;
  metadata: Record<string, unknown>;
}

export interface SalesQueryResponse {
  answer: string;
  citations: SalesCitation[];
  model_used: string;
  retrieval_stats: Record<string, unknown>;
}

export function formatCurrency(amount: number | null | undefined, currency = "INR"): string {
  if (amount === null || amount === undefined) return "—";
  return `${currency} ${amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
