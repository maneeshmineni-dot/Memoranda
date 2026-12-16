"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { CheckCircle2, XCircle, ShieldCheck, Bot } from "lucide-react";
import {
  api,
  formatCurrency,
  getStoredActiveUser,
  InvoiceDetail,
  InvoiceException,
  UserProfile,
} from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";
import { EvidenceCitationCard } from "@/components/EvidenceCitationCard";
import { ResolutionModal } from "@/components/ResolutionModal";

export default function InvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const invoiceId = params?.id;

  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);
  const [activeUser, setActiveUser] = useState<UserProfile | null>(null);
  const [resolvingExc, setResolvingExc] = useState<InvoiceException | null>(null);
  const [approvalComment, setApprovalComment] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!invoiceId) return;
    try {
      const data = await api.getInvoice(invoiceId);
      setInvoice(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load invoice");
    }
  }, [invoiceId]);

  useEffect(() => {
    load();
    setActiveUser(getStoredActiveUser());
    const handler = () => setActiveUser(getStoredActiveUser());
    window.addEventListener("memora-user-changed", handler);
    return () => window.removeEventListener("memora-user-changed", handler);
  }, [load]);

  const handleDecision = async (decision: "APPROVED" | "REJECTED") => {
    if (!invoice || !activeUser) return;
    setError(null);
    setActionLoading(true);
    try {
      const updated = await api.approveInvoice(
        invoice.id,
        decision,
        approvalComment,
        activeUser.id,
        activeUser.role
      );
      setInvoice(updated);
      setApprovalComment("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval action failed");
    } finally {
      setActionLoading(false);
    }
  };

  if (!invoice) {
    return (
      <div className="max-w-6xl mx-auto">
        {error ? (
          <div className="p-4 rounded-md bg-rose-50 border border-rose-200 text-sm text-rose-700">
            {error}
          </div>
        ) : (
          <div className="text-sm text-slate-500">Loading invoice details...</div>
        )}
      </div>
    );
  }

  const canApproveRole =
    activeUser?.role === "finance_manager" || activeUser?.role === "financial_controller";
  const hasOpenExceptions = invoice.exceptions.some((e) => e.status === "OPEN");

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-slate-900 tabular-nums">
              {invoice.invoice_number || invoice.id}
            </h1>
            <StatusBadge status={invoice.status} />
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            Vendor: {invoice.vendor_name || invoice.extracted_vendor_name || "Unmatched"} · PO:{" "}
            {invoice.purchase_order_number || "None"} · Date: {invoice.invoice_date || "N/A"}
          </p>
        </div>

        <div className="text-right">
          <div className="text-xs uppercase text-slate-500">Invoice Total</div>
          <div className="text-2xl font-semibold text-slate-900 tabular-nums">
            {formatCurrency(invoice.total, invoice.currency)}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-md bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Canonical Financial Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Subtotal</div>
          <div className="text-lg font-semibold text-slate-900 tabular-nums mt-1">
            {formatCurrency(invoice.subtotal, invoice.currency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Tax Total</div>
          <div className="text-lg font-semibold text-slate-900 tabular-nums mt-1">
            {formatCurrency(invoice.tax_total, invoice.currency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Due Date</div>
          <div className="text-lg font-semibold text-slate-900 tabular-nums mt-1">
            {invoice.due_date || "—"}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Extraction Confidence</div>
          <div className="text-lg font-semibold text-slate-900 tabular-nums mt-1">
            {invoice.extraction_confidence !== null && invoice.extraction_confidence !== undefined
              ? `${Math.round(invoice.extraction_confidence * 100)}%`
              : "—"}
          </div>
        </div>
      </div>

      {/* Exceptions & AI Recommendation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Validation Exceptions ({invoice.exceptions.length})
            </h2>
          </div>

          {invoice.exceptions.length === 0 ? (
            <div className="p-4 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
              No exceptions flagged for this invoice.
            </div>
          ) : (
            <div className="space-y-3">
              {invoice.exceptions.map((exc) => (
                <div
                  key={exc.id}
                  className="p-4 rounded-md border border-slate-200 bg-slate-50 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900">{exc.category}</span>
                      <StatusBadge status={exc.severity} />
                    </div>
                    <StatusBadge status={exc.status} />
                  </div>
                  <p className="text-xs text-slate-700">{exc.description}</p>

                  {exc.status === "RESOLVED" ? (
                    <div className="mt-2 p-2.5 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                      <div className="font-semibold flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Employee-Confirmed Resolution: {exc.resolution_type}
                      </div>
                      <div className="mt-1">{exc.resolution_comment}</div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setResolvingExc(exc)}
                      className="mt-1 px-3 py-1.5 rounded bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
                    >
                      Resolve Exception
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {invoice.recalled_evidence_json.length > 0 && (
            <div className="pt-2 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Hindsight Recalled Evidence
              </h3>
              {invoice.recalled_evidence_json.map((m, i) => (
                <EvidenceCitationCard key={m.id || i} memory={m} />
              ))}
            </div>
          )}
        </div>

        <div className="space-y-6">
          {/* AI Advisory Panel */}
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center gap-2 mb-3">
              <Bot className="w-4 h-4 text-slate-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                AI Advisory Recommendation (Non-Binding)
              </h2>
            </div>
            <pre className="text-xs text-slate-800 whitespace-pre-wrap font-sans leading-relaxed bg-slate-50 border border-slate-200 rounded-md p-4">
              {invoice.ai_recommendation || "Run analysis from Invoice Processing to generate recommendation."}
            </pre>
          </div>

          {/* Human Governance Approval Box */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-slate-800" />
              <h2 className="text-sm font-semibold text-slate-900">
                Human Financial Approval
              </h2>
            </div>

            {invoice.approvals.length > 0 && (
              <div className="space-y-2">
                {invoice.approvals.map((app) => (
                  <div
                    key={app.id}
                    className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-900">
                      <span>
                        {app.approver_name || app.approver_user_id} — {app.decision}
                      </span>
                      <span className="text-slate-400 tabular-nums">
                        {new Date(app.decided_at).toLocaleString()}
                      </span>
                    </div>
                    {app.comment && <div className="mt-1 text-slate-600">{app.comment}</div>}
                  </div>
                ))}
              </div>
            )}

            {canApproveRole ? (
              <div className="space-y-3 pt-1">
                <input
                  value={approvalComment}
                  onChange={(e) => setApprovalComment(e.target.value)}
                  placeholder="Optional approval/rejection comment..."
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    disabled={actionLoading || hasOpenExceptions}
                    onClick={() => handleDecision("APPROVED")}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Approve Invoice
                  </button>
                  <button
                    disabled={actionLoading}
                    onClick={() => handleDecision("REJECTED")}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-rose-700 text-white text-sm font-medium hover:bg-rose-800 disabled:opacity-50"
                  >
                    <XCircle className="w-4 h-4" />
                    Reject Invoice
                  </button>
                </div>
                {hasOpenExceptions && (
                  <p className="text-xs text-amber-700">
                    Resolve all OPEN exceptions before approving this invoice.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Current role ({activeUser?.role.replace(/_/g, " ") || "unassigned"}) cannot approve payments. Switch to Finance Manager or Financial Controller in Settings.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Audit Trail */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Audit Trail</h2>
        <div className="space-y-2 text-xs">
          {invoice.audit_logs.map((log) => (
            <div
              key={log.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-none"
            >
              <div>
                <span className="font-semibold text-slate-800">{log.action}</span>
                <span className="text-slate-500"> · Actor: {log.actor_name || "System"}</span>
              </div>
              <span className="text-slate-400 tabular-nums">
                {new Date(log.created_at).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </div>

      {resolvingExc && (
        <ResolutionModal
          exception={resolvingExc}
          onClose={() => setResolvingExc(null)}
          onResolved={() => {
            setResolvingExc(null);
            load();
          }}
        />
      )}
    </div>
  );
}
