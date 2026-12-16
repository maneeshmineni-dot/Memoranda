"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { api, formatCurrency, RecalledMemoryItem, VendorSummary } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";
import { EvidenceCitationCard } from "@/components/EvidenceCitationCard";

interface VendorHistory {
  vendor_id: string;
  vendor_name: string;
  invoices: Array<{
    id: string;
    invoice_number?: string;
    invoice_date?: string;
    purchase_order_number?: string;
    currency: string;
    subtotal?: number;
    tax_total?: number;
    total?: number;
    status: string;
  }>;
  exceptions: Array<{
    id: string;
    invoice_id: string;
    invoice_number?: string;
    invoice_date?: string;
    category: string;
    severity: string;
    description: string;
    status: string;
    resolution_type?: string;
    resolution_comment?: string;
  }>;
}

export default function VendorIntelligencePage() {
  const [vendors, setVendors] = useState<VendorSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [history, setHistory] = useState<VendorHistory | null>(null);
  const [insights, setInsights] = useState<{
    available: boolean;
    pattern_summary: string;
    facts: RecalledMemoryItem[];
    message?: string;
  } | null>(null);
  const [reflecting, setReflecting] = useState(false);

  useEffect(() => {
    api.listVendors().then((list) => {
      setVendors(list);
      if (list.length > 0) setSelectedId(list[0].id);
    });
  }, []);

  const loadHistory = useCallback(async (vid: string) => {
    if (!vid) return;
    setInsights(null);
    const hist = (await api.getVendorHistory(vid)) as unknown as VendorHistory;
    setHistory(hist);
  }, []);

  useEffect(() => {
    if (selectedId) loadHistory(selectedId);
  }, [selectedId, loadHistory]);

  const handleReflect = async () => {
    if (!selectedId) return;
    setReflecting(true);
    try {
      const res = await api.getVendorInsights(selectedId);
      setInsights(res);
    } finally {
      setReflecting(false);
    }
  };

  const activeVendor = vendors.find((v) => v.id === selectedId);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Vendor Intelligence
          </h1>
          <p className="text-sm text-slate-500">
            Master vendor profiles, chronological invoice timelines, and Hindsight pattern synthesis.
          </p>
        </div>

        <select
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-900"
        >
          {vendors.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} ({v.invoice_count} invoices, {v.open_exception_count} open)
            </option>
          ))}
        </select>
      </div>

      {activeVendor && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Tax ID / GSTIN</div>
            <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">
              {activeVendor.tax_id || "—"}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Expected Tax Rate</div>
            <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">
              {(activeVendor.expected_tax_rate * 100).toFixed(0)}%
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Payment Terms</div>
            <div className="text-sm font-semibold text-slate-900 mt-1">
              {activeVendor.payment_terms}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Total Exceptions</div>
            <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">
              {activeVendor.total_exception_count} ({activeVendor.open_exception_count} open)
            </div>
          </div>
        </div>
      )}

      {/* Hindsight Reflect Panel */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Recurring Pattern Synthesis (Hindsight Reflect)
            </h2>
            <p className="text-xs text-slate-500">
              Synthesize behavioral observations across historical invoices and employee resolutions.
            </p>
          </div>
          <button
            onClick={handleReflect}
            disabled={reflecting || !selectedId}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" />
            {reflecting ? "Reflecting..." : "Synthesize Vendor Patterns"}
          </button>
        </div>

        {insights && (
          <div className="space-y-3 pt-2 border-t border-slate-200">
            {!insights.available ? (
              <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800">
                Hindsight reflect unavailable: {insights.message || "Check HINDSIGHT_API_KEY configuration."}
              </div>
            ) : (
              <>
                <div className="p-4 rounded-md bg-slate-50 border border-slate-200 text-sm text-slate-800 whitespace-pre-wrap">
                  {insights.pattern_summary}
                </div>
                {insights.facts.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold uppercase text-slate-500">
                      Cited Historical Facts
                    </div>
                    {insights.facts.map((f, i) => (
                      <EvidenceCitationCard key={f.id || i} memory={f} />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Chronological Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Invoice Timeline</h2>
          <div className="space-y-2.5">
            {history?.invoices.map((inv) => (
              <div
                key={inv.id}
                className="p-3 rounded-md border border-slate-200 flex items-center justify-between text-xs"
              >
                <div>
                  <Link
                    href={`/invoices/${inv.id}`}
                    className="font-semibold text-slate-900 hover:underline tabular-nums"
                  >
                    {inv.invoice_number || inv.id.slice(0, 8)}
                  </Link>
                  <div className="text-slate-500 mt-0.5 tabular-nums">
                    {inv.invoice_date || "N/A"} · PO {inv.purchase_order_number || "None"}
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <div className="font-semibold text-slate-900 tabular-nums">
                    {formatCurrency(inv.total, inv.currency)}
                  </div>
                  <StatusBadge status={inv.status} />
                </div>
              </div>
            ))}
            {(!history || history.invoices.length === 0) && (
              <div className="text-xs text-slate-400">No invoices for this vendor.</div>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Exception &amp; Resolution History</h2>
          <div className="space-y-2.5">
            {history?.exceptions.map((exc) => (
              <div key={exc.id} className="p-3 rounded-md border border-slate-200 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">
                    {exc.invoice_number} · {exc.category}
                  </span>
                  <StatusBadge status={exc.status} />
                </div>
                <div className="text-slate-600">{exc.description}</div>
                {exc.resolution_comment && (
                  <div className="p-2 rounded bg-emerald-50 border border-emerald-200 text-emerald-900">
                    <span className="font-semibold">{exc.resolution_type}:</span>{" "}
                    {exc.resolution_comment}
                  </div>
                )}
              </div>
            ))}
            {(!history || history.exceptions.length === 0) && (
              <div className="text-xs text-slate-400">No exceptions recorded for this vendor.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
