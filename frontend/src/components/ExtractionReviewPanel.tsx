"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, PlayCircle, Save } from "lucide-react";
import { api, getStoredActiveUser, InvoiceDetail } from "@/lib/api";
import { StatusBadge } from "./StatusBadge";

interface Props {
  invoice: InvoiceDetail;
  onUpdated: (invoice: InvoiceDetail) => void;
  onAnalyzed: (invoice: InvoiceDetail) => void;
}

export function ExtractionReviewPanel({ invoice, onUpdated, onAnalyzed }: Props) {
  const [vendorName, setVendorName] = useState(invoice.extracted_vendor_name || "");
  const [invoiceNumber, setInvoiceNumber] = useState(invoice.invoice_number || "");
  const [invoiceDate, setInvoiceDate] = useState(invoice.invoice_date || "");
  const [dueDate, setDueDate] = useState(invoice.due_date || "");
  const [poNumber, setPoNumber] = useState(invoice.purchase_order_number || "");
  const [currency, setCurrency] = useState(invoice.currency || "INR");
  const [subtotal, setSubtotal] = useState(invoice.subtotal?.toString() || "");
  const [taxTotal, setTaxTotal] = useState(invoice.tax_total?.toString() || "");
  const [total, setTotal] = useState(invoice.total?.toString() || "");
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setVendorName(invoice.extracted_vendor_name || "");
    setInvoiceNumber(invoice.invoice_number || "");
    setInvoiceDate(invoice.invoice_date || "");
    setDueDate(invoice.due_date || "");
    setPoNumber(invoice.purchase_order_number || "");
    setCurrency(invoice.currency || "INR");
    setSubtotal(invoice.subtotal?.toString() || "");
    setTaxTotal(invoice.tax_total?.toString() || "");
    setTotal(invoice.total?.toString() || "");
  }, [invoice]);

  const handleSaveCorrections = async () => {
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const user = getStoredActiveUser();
      const updated = await api.patchInvoice(invoice.id, {
        extracted_vendor_name: vendorName || null,
        invoice_number: invoiceNumber || null,
        invoice_date: invoiceDate || null,
        due_date: dueDate || null,
        purchase_order_number: poNumber || null,
        currency: currency || "INR",
        subtotal: subtotal ? parseFloat(subtotal) : null,
        tax_total: taxTotal ? parseFloat(taxTotal) : null,
        total: total ? parseFloat(total) : null,
        actor_user_id: user?.id,
      });
      onUpdated(updated);
      setMessage("Extracted fields saved and audited.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save fields");
    } finally {
      setSaving(false);
    }
  };

  const handleAnalyze = async () => {
    setError(null);
    setMessage(null);
    setAnalyzing(true);
    try {
      const user = getStoredActiveUser();
      await api.patchInvoice(invoice.id, {
        extracted_vendor_name: vendorName || null,
        invoice_number: invoiceNumber || null,
        invoice_date: invoiceDate || null,
        due_date: dueDate || null,
        purchase_order_number: poNumber || null,
        currency: currency || "INR",
        subtotal: subtotal ? parseFloat(subtotal) : null,
        tax_total: taxTotal ? parseFloat(taxTotal) : null,
        total: total ? parseFloat(total) : null,
        actor_user_id: user?.id,
      });
      const analyzed = await api.analyzeInvoice(invoice.id);
      onAnalyzed(analyzed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Validation failed");
    } finally {
      setAnalyzing(false);
    }
  };

  const confidencePct =
    invoice.extraction_confidence !== null && invoice.extraction_confidence !== undefined
      ? Math.round(invoice.extraction_confidence * 100)
      : null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">2. Review & Correct Extracted Fields</h2>
          <p className="text-xs text-slate-500">
            Verify OCR/LLM extracted values before running deterministic validation & Hindsight recall.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {confidencePct !== null && (
            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-xs font-medium text-slate-700 tabular-nums">
              Confidence: {confidencePct}%
            </span>
          )}
          <StatusBadge status={invoice.status} />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-sm">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Vendor Name</label>
          <input
            value={vendorName}
            onChange={(e) => setVendorName(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Invoice Number</label>
          <input
            value={invoiceNumber}
            onChange={(e) => setInvoiceNumber(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 tabular-nums"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Invoice Date (YYYY-MM-DD)</label>
          <input
            value={invoiceDate}
            onChange={(e) => setInvoiceDate(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 tabular-nums"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Due Date (YYYY-MM-DD)</label>
          <input
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 tabular-nums"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">PO Number</label>
          <input
            value={poNumber}
            onChange={(e) => setPoNumber(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 tabular-nums"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Currency</label>
          <input
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Subtotal</label>
          <input
            type="number"
            step="0.01"
            value={subtotal}
            onChange={(e) => setSubtotal(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 tabular-nums"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Tax Total</label>
          <input
            type="number"
            step="0.01"
            value={taxTotal}
            onChange={(e) => setTaxTotal(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 tabular-nums"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-slate-600 mb-1">Invoice Total</label>
          <input
            type="number"
            step="0.01"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-900 tabular-nums"
          />
        </div>
      </div>

      {message && (
        <div className="mt-3 p-2.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4" />
          {message}
        </div>
      )}
      {error && (
        <div className="mt-3 p-2.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {error}
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleSaveCorrections}
          disabled={saving || analyzing}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? "Saving..." : "Save Field Edits"}
        </button>

        <button
          type="button"
          onClick={handleAnalyze}
          disabled={analyzing || saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
        >
          <PlayCircle className="w-4 h-4" />
          {analyzing ? "Validating & Recalling Memory..." : "Run Validation & Memory Check"}
        </button>
      </div>
    </div>
  );
}
