"use client";

import React, { useState } from "react";
import { UploadCloud, FileText } from "lucide-react";
import { api, getStoredActiveUser, InvoiceDetail } from "@/lib/api";

interface Props {
  onUploaded: (invoice: InvoiceDetail) => void;
}

export function InvoiceUploadForm({ onUploaded }: Props) {
  const [dragging, setDragging] = useState(false);
  const [rawText, setRawText] = useState("");
  const [mode, setMode] = useState<"file" | "text">("file");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File) => {
    setError(null);
    setLoading(true);
    try {
      const user = getStoredActiveUser();
      const inv = await api.uploadInvoiceFile(file, user?.id);
      onUploaded(inv);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setLoading(false);
    }
  };

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawText.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const user = getStoredActiveUser();
      const inv = await api.uploadInvoiceText(rawText, user?.id);
      onUploaded(inv);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">1. Ingest Invoice</h2>
          <p className="text-xs text-slate-500">
            Upload a PDF/image invoice or paste raw invoice text for extraction.
          </p>
        </div>
        <div className="inline-flex rounded-md border border-slate-200 p-0.5 bg-slate-50 text-xs">
          <button
            type="button"
            onClick={() => setMode("file")}
            className={`px-2.5 py-1 rounded font-medium ${
              mode === "file" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
            }`}
          >
            PDF / Image
          </button>
          <button
            type="button"
            onClick={() => setMode("text")}
            className={`px-2.5 py-1 rounded font-medium ${
              mode === "text" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
            }`}
          >
            Raw Text
          </button>
        </div>
      </div>

      {mode === "file" ? (
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) handleFile(file);
          }}
          className={`flex flex-col items-center justify-center border-2 border-dashed rounded-lg p-8 cursor-pointer transition-colors ${
            dragging ? "border-slate-900 bg-slate-50" : "border-slate-300 hover:border-slate-400"
          }`}
        >
          <UploadCloud className="w-8 h-8 text-slate-400 mb-2" />
          <span className="text-sm font-medium text-slate-700">
            {loading ? "Uploading & extracting fields..." : "Drop invoice PDF or image here, or click to browse"}
          </span>
          <span className="text-xs text-slate-400 mt-1">PDF, PNG, JPEG, WEBP up to 10 MB</span>
          <input
            type="file"
            accept=".pdf,image/png,image/jpeg,image/webp"
            className="hidden"
            disabled={loading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile(file);
            }}
          />
        </label>
      ) : (
        <form onSubmit={handleTextSubmit} className="space-y-3">
          <textarea
            rows={7}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`Vendor: Dell\nInvoice Number: INV-118\nInvoice Date: 2026-02-14\nPO Number: PO-DELL-2026-01\nCurrency: INR\nSubtotal: 10000.00\nTax: 2400.00\nTotal: 12400.00`}
            className="w-full rounded-md border border-slate-300 p-3 text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
          <button
            type="submit"
            disabled={loading || !rawText.trim()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
          >
            <FileText className="w-4 h-4" />
            {loading ? "Extracting..." : "Extract Fields"}
          </button>
        </form>
      )}

      {error && (
        <div className="mt-3 p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {error}
        </div>
      )}
    </div>
  );
}
