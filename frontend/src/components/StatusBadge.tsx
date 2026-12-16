"use client";

import React from "react";

const STATUS_STYLES: Record<string, string> = {
  RECEIVED: "bg-slate-100 text-slate-700 border-slate-200",
  EXTRACTING: "bg-sky-50 text-sky-700 border-sky-200",
  NEEDS_REVIEW: "bg-amber-50 text-amber-800 border-amber-200",
  VALIDATING: "bg-indigo-50 text-indigo-700 border-indigo-200",
  EXCEPTION_FOUND: "bg-rose-50 text-rose-700 border-rose-200",
  READY_FOR_APPROVAL: "bg-emerald-50 text-emerald-700 border-emerald-200",
  APPROVED: "bg-emerald-100 text-emerald-800 border-emerald-300",
  REJECTED: "bg-red-100 text-red-800 border-red-300",
  PAID: "bg-teal-100 text-teal-800 border-teal-300",
  OPEN: "bg-rose-50 text-rose-700 border-rose-200",
  RESOLVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  HIGH: "bg-rose-100 text-rose-800 border-rose-200",
  MEDIUM: "bg-amber-50 text-amber-800 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
  SYNCED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PENDING: "bg-amber-50 text-amber-800 border-amber-200",
  FAILED: "bg-rose-100 text-rose-800 border-rose-200",
};

export function StatusBadge({ status }: { status: string }) {
  const style = STATUS_STYLES[status] || "bg-slate-100 text-slate-700 border-slate-200";
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${style}`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}
