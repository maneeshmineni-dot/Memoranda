"use client";

import React, { useState } from "react";
import { X, ShieldAlert } from "lucide-react";
import { api, getStoredActiveUser, InvoiceException } from "@/lib/api";

interface Props {
  exception: InvoiceException;
  onClose: () => void;
  onResolved: (updated: InvoiceException) => void;
}

export function ResolutionModal({ exception, onClose, onResolved }: Props) {
  const [resolutionType, setResolutionType] = useState<string>("REQUEST_CORRECTION");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = getStoredActiveUser();
    if (!user) {
      setError("Please select an active employee persona in Settings first.");
      return;
    }
    if (comment.trim().length < 3) {
      setError("Please enter a brief justification comment (at least 3 characters).");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const updated = await api.resolveException(exception.id, {
        resolution_type: resolutionType,
        employee_comment: comment.trim(),
        actor_user_id: user.id,
      });
      onResolved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Resolution failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full shadow-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Employee-Confirmed Exception Resolution
            </h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
            <div className="font-semibold text-slate-900">
              {exception.category} · {exception.invoice_number || exception.invoice_id}
            </div>
            <div>{exception.description}</div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Resolution Action
            </label>
            <select
              value={resolutionType}
              onChange={(e) => setResolutionType(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white"
            >
              <option value="REQUEST_CORRECTION">REQUEST_CORRECTION — Request corrected invoice from vendor</option>
              <option value="ACCEPT_EXPLANATION">ACCEPT_EXPLANATION — Accept documented explanation</option>
              <option value="MARK_FALSE_POSITIVE">MARK_FALSE_POSITIVE — Flagged in error / false positive</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Employee Justification (Committed to Ledger & Retained to Hindsight)
            </label>
            <textarea
              rows={3}
              required
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="e.g. Tax billed at 24% instead of contracted 18% GST on PO-DELL-2026-01; requested corrected invoice from Dell."
              className="w-full rounded-md border border-slate-300 p-2.5 text-sm text-slate-900"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-md border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              {submitting ? "Committing & Syncing..." : "Confirm Resolution"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
