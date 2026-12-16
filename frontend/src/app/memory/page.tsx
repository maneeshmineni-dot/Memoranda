"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, Search, Sparkles } from "lucide-react";
import { api, MemoryEventItem, RecalledMemoryItem } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";
import { EvidenceCitationCard } from "@/components/EvidenceCitationCard";

export default function MemoryExplorerPage() {
  const [events, setEvents] = useState<MemoryEventItem[]>([]);
  const [query, setQuery] = useState("Dell tax mismatch GST");
  const [vendorName, setVendorName] = useState("Dell");
  const [mode, setMode] = useState<"recall" | "reflect">("recall");
  const [recallResults, setRecallResults] = useState<RecalledMemoryItem[]>([]);
  const [reflectText, setReflectText] = useState<string>("");
  const [queryStatus, setQueryStatus] = useState<string | null>(null);
  const [querying, setQuerying] = useState(false);

  const loadEvents = useCallback(async () => {
    const data = await api.listMemoryEvents();
    setEvents(data);
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const handleRetry = async (eventId: string) => {
    await api.retryMemoryEvent(eventId);
    await loadEvents();
  };

  const handleQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuerying(true);
    setQueryStatus(null);
    try {
      if (mode === "recall") {
        const res = await api.recallMemory(query, vendorName);
        setRecallResults(res.memories || []);
        setReflectText("");
        if (!res.available) setQueryStatus(res.message || "Hindsight unavailable");
      } else {
        const res = await api.reflectMemory(query, vendorName);
        setReflectText(res.text || "");
        setRecallResults(res.facts || []);
        if (!res.available) setQueryStatus(res.message || "Hindsight unavailable");
      }
    } finally {
      setQuerying(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
          Memory Explorer (`memora-ap-demo`)
        </h1>
        <p className="text-sm text-slate-500">
          Inspect transactional outbox synchronization and query Hindsight across World, Experience, and Observation layers.
        </p>
      </div>

      {/* Interactive Recall / Reflect Console */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Hindsight Query Console</h2>
          <div className="inline-flex rounded-md border border-slate-200 p-0.5 bg-slate-50 text-xs">
            <button
              type="button"
              onClick={() => setMode("recall")}
              className={`px-3 py-1 rounded font-medium ${
                mode === "recall" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
              }`}
            >
              Recall (Experience / World)
            </button>
            <button
              type="button"
              onClick={() => setMode("reflect")}
              className={`px-3 py-1 rounded font-medium ${
                mode === "reflect" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
              }`}
            >
              Reflect (Observation)
            </button>
          </div>
        </div>

        <form onSubmit={handleQuery} className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            value={vendorName}
            onChange={(e) => setVendorName(e.target.value)}
            placeholder="Vendor filter (optional)"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ask Hindsight..."
            className="md:col-span-2 rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={querying}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
          >
            {mode === "recall" ? <Search className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
            {querying ? "Querying..." : mode === "recall" ? "Recall" : "Reflect"}
          </button>
        </form>

        {queryStatus && (
          <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800">
            {queryStatus}
          </div>
        )}

        {reflectText && (
          <div className="p-4 rounded-md bg-slate-50 border border-slate-200 text-sm text-slate-800 whitespace-pre-wrap">
            {reflectText}
          </div>
        )}

        {recallResults.length > 0 && (
          <div className="space-y-2">
            {recallResults.map((m, idx) => (
              <EvidenceCitationCard key={m.id || idx} memory={m} />
            ))}
          </div>
        )}
      </div>

      {/* Outbox Sync Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Transactional Outbox (`memory_events`)
          </h2>
          <button
            onClick={loadEvents}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Event Type</th>
                <th className="px-5 py-3 font-medium">Vendor</th>
                <th className="px-5 py-3 font-medium">Document ID</th>
                <th className="px-5 py-3 font-medium">Sync Status</th>
                <th className="px-5 py-3 font-medium">Details</th>
                <th className="px-5 py-3 font-medium text-right">Retry</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {events.map((ev) => (
                <tr key={ev.id} className="hover:bg-slate-50 align-top">
                  <td className="px-5 py-3 font-mono text-xs text-slate-800 whitespace-nowrap">
                    {ev.event_type}
                  </td>
                  <td className="px-5 py-3 text-slate-700 whitespace-nowrap">
                    {ev.vendor_name || "—"}
                  </td>
                  <td className="px-5 py-3 font-mono text-xs text-slate-600">
                    {ev.hindsight_document_id}
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap">
                    <StatusBadge status={ev.sync_status} />
                  </td>
                  <td className="px-5 py-3 text-xs text-slate-600 max-w-md">
                    <div>{ev.payload_content}</div>
                    {ev.error_message && (
                      <div className="mt-1 text-rose-600">{ev.error_message}</div>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right whitespace-nowrap">
                    {ev.sync_status !== "SYNCED" && (
                      <button
                        onClick={() => handleRetry(ev.id)}
                        className="px-2.5 py-1 rounded border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Retry Sync
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {events.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-slate-400">
                    No memory outbox events recorded yet.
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
