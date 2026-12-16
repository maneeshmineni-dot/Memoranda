"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { api, formatCurrency, InvoiceException } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";
import { ResolutionModal } from "@/components/ResolutionModal";

export default function ExceptionCenterPage() {
  const [exceptions, setExceptions] = useState<InvoiceException[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [selectedExc, setSelectedExc] = useState<InvoiceException | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.listExceptions({
        status: statusFilter === "ALL" ? undefined : statusFilter,
        category: categoryFilter === "ALL" ? undefined : categoryFilter,
      });
      setExceptions(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load exceptions");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Exception Center
          </h1>
          <p className="text-sm text-slate-500">
            Review flagged invoice discrepancies and commit employee-confirmed resolutions.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
          >
            <option value="ALL">All Statuses</option>
            <option value="OPEN">Open Only</option>
            <option value="RESOLVED">Resolved Only</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
          >
            <option value="ALL">All Categories</option>
            <option value="TAX_MISMATCH">TAX_MISMATCH</option>
            <option value="PO_MISMATCH">PO_MISMATCH</option>
            <option value="DUPLICATE_INVOICE">DUPLICATE_INVOICE</option>
            <option value="TOTAL_MISMATCH">TOTAL_MISMATCH</option>
            <option value="VENDOR_MISMATCH">VENDOR_MISMATCH</option>
            <option value="MISSING_FIELD">MISSING_FIELD</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-md bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Invoice</th>
                <th className="px-5 py-3 font-medium">Vendor</th>
                <th className="px-5 py-3 font-medium">Category</th>
                <th className="px-5 py-3 font-medium">Severity</th>
                <th className="px-5 py-3 font-medium">Description</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {exceptions.map((exc) => (
                <tr key={exc.id} className="hover:bg-slate-50 align-top">
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <Link
                      href={`/invoices/${exc.invoice_id}`}
                      className="font-medium text-slate-900 hover:underline tabular-nums"
                    >
                      {exc.invoice_number || exc.invoice_id.slice(0, 8)}
                    </Link>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {formatCurrency(exc.total, exc.currency || "INR")}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                    {exc.vendor_name || "Unknown"}
                  </td>
                  <td className="px-5 py-3.5 font-mono text-xs text-slate-800 whitespace-nowrap">
                    {exc.category}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <StatusBadge status={exc.severity} />
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-700 max-w-md">
                    <div>{exc.description}</div>
                    {exc.status === "RESOLVED" && (
                      <div className="mt-2 p-2 rounded bg-emerald-50 border border-emerald-200 text-emerald-900">
                        <div className="font-semibold flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {exc.resolution_type}
                        </div>
                        <div className="mt-0.5">{exc.resolution_comment}</div>
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <StatusBadge status={exc.status} />
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    {exc.status === "OPEN" ? (
                      <button
                        onClick={() => setSelectedExc(exc)}
                        className="px-3 py-1.5 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
                      >
                        Resolve
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">Confirmed</span>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && exceptions.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-sm text-slate-400">
                    No exceptions match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedExc && (
        <ResolutionModal
          exception={selectedExc}
          onClose={() => setSelectedExc(null)}
          onResolved={() => {
            setSelectedExc(null);
            load();
          }}
        />
      )}
    </div>
  );
}
