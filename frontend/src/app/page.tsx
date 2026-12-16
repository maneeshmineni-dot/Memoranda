"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { api, DashboardSummary, InvoiceListItem, formatCurrency } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

export default function OverviewDashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [invoices, setInvoices] = useState<InvoiceListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumData, invData] = await Promise.all([
        api.getDashboardSummary(),
        api.listInvoices(),
      ]);
      setSummary(sumData);
      setInvoices(invData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Accounts Payable Overview
          </h1>
          <p className="text-sm text-slate-500">
            Canonical ledger metrics from SQLite and live audit trail.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-md bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Total Invoices
          </div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
            {summary ? summary.kpis.total_invoices : "—"}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Open Exceptions
          </div>
          <div className="mt-1 text-2xl font-semibold text-rose-600 tabular-nums">
            {summary ? summary.kpis.open_exceptions : "—"}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Resolved Cases
          </div>
          <div className="mt-1 text-2xl font-semibold text-emerald-600 tabular-nums">
            {summary ? summary.kpis.resolved_count : "—"}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Duplicates Caught
          </div>
          <div className="mt-1 text-2xl font-semibold text-amber-600 tabular-nums">
            {summary ? summary.kpis.duplicate_count : "—"}
          </div>
        </div>
      </div>

      {/* Chart & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">
            Exceptions by Vendor
          </h2>
          {summary && summary.vendor_breakdown.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.vendor_breakdown}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="vendor" tick={{ fontSize: 12, fill: "#475569" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#475569" }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="open" name="Open" fill="#E11D48" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="resolved" name="Resolved" fill="#059669" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-sm text-slate-400">
              {loading ? "Loading chart..." : "No exception data recorded yet."}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Recent Audit Trail</h2>
          <div className="flex-1 space-y-2.5 overflow-y-auto max-h-64 pr-1">
            {summary?.recent_audit_logs.map((log) => (
              <div
                key={log.id}
                className="border-b border-slate-100 pb-2 last:border-none text-xs"
              >
                <div className="flex items-center justify-between font-medium text-slate-800">
                  <span>{log.action.replace(/_/g, " ")}</span>
                  <span className="text-slate-400 tabular-nums">
                    {new Date(log.created_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
                <div className="text-slate-500 mt-0.5">
                  Actor: {log.actor_name || "System"} · {log.entity_type}
                </div>
              </div>
            ))}
            {(!summary || summary.recent_audit_logs.length === 0) && (
              <div className="text-xs text-slate-400">No audit entries yet.</div>
            )}
          </div>
        </div>
      </div>

      {/* Recent Invoices Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Recent Invoices</h2>
          <Link
            href="/processing"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
          >
            Process new invoice <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Invoice #</th>
                <th className="px-5 py-3 font-medium">Vendor</th>
                <th className="px-5 py-3 font-medium">Date</th>
                <th className="px-5 py-3 font-medium">PO #</th>
                <th className="px-5 py-3 font-medium text-right">Total</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-medium text-slate-900 tabular-nums">
                    {inv.invoice_number || inv.id.slice(0, 8)}
                  </td>
                  <td className="px-5 py-3 text-slate-700">
                    {inv.vendor_name || inv.extracted_vendor_name || "Unmatched"}
                  </td>
                  <td className="px-5 py-3 text-slate-600 tabular-nums">
                    {inv.invoice_date || "—"}
                  </td>
                  <td className="px-5 py-3 text-slate-600 tabular-nums">
                    {inv.purchase_order_number || "—"}
                  </td>
                  <td className="px-5 py-3 text-right font-medium text-slate-900 tabular-nums">
                    {formatCurrency(inv.total, inv.currency)}
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge status={inv.status} />
                  </td>
                  <td className="px-5 py-3 text-right">
                    <Link
                      href={`/invoices/${inv.id}`}
                      className="text-xs font-medium text-slate-700 hover:text-slate-900 underline"
                    >
                      Inspect
                    </Link>
                  </td>
                </tr>
              ))}
              {invoices.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-sm text-slate-400">
                    No invoices in ledger. Upload an invoice from Invoice Processing to begin.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
