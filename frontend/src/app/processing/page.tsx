"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { InvoiceDetail } from "@/lib/api";
import { InvoiceUploadForm } from "@/components/InvoiceUploadForm";
import { ExtractionReviewPanel } from "@/components/ExtractionReviewPanel";
import { StatusBadge } from "@/components/StatusBadge";
import { EvidenceCitationCard } from "@/components/EvidenceCitationCard";

export default function InvoiceProcessingPage() {
  const [currentInvoice, setCurrentInvoice] = useState<InvoiceDetail | null>(null);
  const [analyzedInvoice, setAnalyzedInvoice] = useState<InvoiceDetail | null>(null);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
          Invoice Processing
        </h1>
        <p className="text-sm text-slate-500">
          Upload PDF/image invoices, verify extracted fields, and run deterministic validation + Hindsight recall.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="space-y-6">
          <InvoiceUploadForm
            onUploaded={(inv) => {
              setCurrentInvoice(inv);
              setAnalyzedInvoice(null);
            }}
          />

          {currentInvoice?.raw_text && (
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Extracted Raw Document Text
              </h3>
              <pre className="text-xs font-mono text-slate-700 whitespace-pre-wrap bg-slate-50 border border-slate-200 rounded p-3 max-h-64 overflow-y-auto">
                {currentInvoice.raw_text}
              </pre>
            </div>
          )}
        </div>

        <div>
          {currentInvoice ? (
            <ExtractionReviewPanel
              invoice={currentInvoice}
              onUpdated={(inv) => setCurrentInvoice(inv)}
              onAnalyzed={(inv) => {
                setCurrentInvoice(inv);
                setAnalyzedInvoice(inv);
              }}
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-400">
              Upload or paste an invoice on the left to inspect and edit extracted fields.
            </div>
          )}
        </div>
      </div>

      {analyzedInvoice && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                3. Validation &amp; Memory Check Results
              </h2>
              <StatusBadge status={analyzedInvoice.status} />
            </div>
            <Link
              href={`/invoices/${analyzedInvoice.id}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
            >
              Open Full Invoice Details <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Deterministic Validation Findings ({analyzedInvoice.exceptions.length})
              </h3>
              {analyzedInvoice.exceptions.length === 0 ? (
                <div className="p-3.5 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
                  All deterministic checks passed. Invoice is ready for human approval.
                </div>
              ) : (
                analyzedInvoice.exceptions.map((exc) => (
                  <div
                    key={exc.id}
                    className="p-3.5 rounded-md border border-rose-200 bg-rose-50/50 text-sm space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-rose-900">{exc.category}</span>
                      <StatusBadge status={exc.severity} />
                    </div>
                    <p className="text-slate-700 text-xs">{exc.description}</p>
                  </div>
                ))
              )}

              {analyzedInvoice.recalled_evidence_json.length > 0 && (
                <div className="space-y-2 pt-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Recalled Historical Evidence
                  </h3>
                  {analyzedInvoice.recalled_evidence_json.map((m, idx) => (
                    <EvidenceCitationCard key={m.id || idx} memory={m} />
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                AI Advisory Recommendation (Non-Binding)
              </div>
              <pre className="text-xs text-slate-800 whitespace-pre-wrap font-sans leading-relaxed">
                {analyzedInvoice.ai_recommendation || "No recommendation generated."}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
