"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Database,
  FileSpreadsheet,
  FileText,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  api,
  getStoredActiveUser,
  SalesCategory,
  SalesChunkItem,
  SalesDocumentItem,
  SalesQueryResponse,
} from "@/lib/api";

const CATEGORIES: { value: SalesCategory; label: string }[] = [
  { value: "pipeline", label: "Pipeline" },
  { value: "deals", label: "Deals" },
  { value: "orders", label: "Orders" },
  { value: "proposals", label: "Proposals" },
  { value: "contracts", label: "Contracts" },
  { value: "playbooks", label: "Playbooks" },
  { value: "general", label: "General" },
];

export default function SalesRagPage() {
  const [documents, setDocuments] = useState<SalesDocumentItem[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadCategory, setUploadCategory] = useState<SalesCategory>("pipeline");
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [queryText, setQueryText] = useState("");
  const [queryCategory, setQueryCategory] = useState<SalesCategory | "">("");
  const [hybridAlpha, setHybridAlpha] = useState(0.6);
  const [querying, setQuerying] = useState(false);
  const [queryResult, setQueryResult] = useState<SalesQueryResponse | null>(null);

  const [inspectDoc, setInspectDoc] = useState<SalesDocumentItem | null>(null);
  const [inspectChunks, setInspectChunks] = useState<SalesChunkItem[]>([]);
  const [loadingChunks, setLoadingChunks] = useState(false);

  const fetchDocuments = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const docs = await api.listSalesDocuments();
      setDocuments(docs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load sales documents.");
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    setUploading(true);
    setError(null);
    setUploadNotice(null);

    try {
      const user = getStoredActiveUser();
      const res = await api.ingestSalesDocument(selectedFile, uploadCategory, user?.id);
      if (res.deduplicated) {
        setUploadNotice(
          `Deduplicated "${res.document.filename}" — identical content is already indexed (${res.document.chunk_count} chunks).`
        );
      } else {
        setUploadNotice(
          `Indexed "${res.document.filename}" (${res.chunks_indexed} chunks) into Qdrant + BM25.`
        );
      }
      setSelectedFile(null);
      await fetchDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to ingest sales file.");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (doc: SalesDocumentItem) => {
    setError(null);
    try {
      const user = getStoredActiveUser();
      await api.deleteSalesDocument(doc.id, user?.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      if (inspectDoc?.id === doc.id) {
        setInspectDoc(null);
        setInspectChunks([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete document.");
    }
  };

  const handleInspectChunks = async (doc: SalesDocumentItem) => {
    setInspectDoc(doc);
    setLoadingChunks(true);
    try {
      const chunks = await api.listSalesChunks(doc.id);
      setInspectChunks(chunks);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load document chunks.");
    } finally {
      setLoadingChunks(false);
    }
  };

  const handleQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryText.trim()) return;
    setQuerying(true);
    setError(null);
    try {
      const res = await api.querySalesRag({
        query: queryText.trim(),
        top_k: 6,
        category: queryCategory || null,
        hybrid_alpha: hybridAlpha,
      });
      setQueryResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sales RAG query failed.");
    } finally {
      setQuerying(false);
    }
  };

  const totalChunks = documents.reduce((acc, d) => acc + d.chunk_count, 0);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Sales Intelligence RAG
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Ingest spreadsheets and sales documents into a hybrid Qdrant + BM25 knowledge base with grounded Gemini citations.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md px-3 py-2">
          <Database className="w-4 h-4 text-slate-700" />
          <span>{documents.length} documents</span>
          <span className="text-slate-300">|</span>
          <span>{totalChunks} chunks indexed</span>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-md">
          {error}
        </div>
      )}

      {uploadNotice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3 rounded-md">
          {uploadNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left column: Ingest + Knowledge Base */}
        <div className="lg:col-span-5 space-y-6">
          <form
            onSubmit={handleUpload}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Upload className="w-4 h-4 text-slate-700" />
              <h2 className="text-sm font-semibold text-slate-900">Ingest Sales Data</h2>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Category
              </label>
              <select
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value as SalesCategory)}
                className="w-full text-sm border border-slate-300 rounded-md px-3 py-2 bg-white text-slate-900"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                File (.csv, .xlsx, .xlsm, .pdf, .docx, .md, .txt)
              </label>
              <input
                type="file"
                accept=".csv,.xlsx,.xlsm,.pdf,.docx,.md,.txt"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-slate-100 file:text-slate-800 hover:file:bg-slate-200"
              />
            </div>

            <button
              type="submit"
              disabled={!selectedFile || uploading}
              className="w-full inline-flex items-center justify-center gap-2 bg-slate-900 text-white text-sm font-medium py-2 px-4 rounded-md hover:bg-slate-800 disabled:opacity-50"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Indexing...
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  Ingest & Index
                </>
              )}
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Indexed Sources</h2>
              <span className="text-xs text-slate-500">{documents.length} files</span>
            </div>

            {loadingDocs ? (
              <div className="p-6 text-center text-sm text-slate-500">Loading documents...</div>
            ) : documents.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No sales files indexed yet. Upload a CSV, Excel workbook, or sales document above.
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 max-h-[420px] overflow-y-auto">
                {documents.map((doc) => {
                  const isTabular = doc.source_type === "csv" || doc.source_type === "xlsx" || doc.source_type === "xlsm";
                  return (
                    <li key={doc.id} className="px-5 py-3 flex items-start justify-between gap-3 hover:bg-slate-50">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {isTabular ? (
                            <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : (
                            <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                          )}
                          <button
                            type="button"
                            onClick={() => handleInspectChunks(doc)}
                            className="text-sm font-medium text-slate-900 truncate hover:underline text-left"
                          >
                            {doc.filename}
                          </button>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-medium uppercase">
                            {doc.category}
                          </span>
                          <span>{doc.source_type.toUpperCase()}</span>
                          <span>{doc.chunk_count} chunks</span>
                          {doc.row_count !== null && doc.row_count !== undefined && (
                            <span>{doc.row_count} rows</span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDelete(doc)}
                        title="Delete document"
                        className="text-slate-400 hover:text-red-600 p-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Right column: Hybrid RAG Query & Citations */}
        <div className="lg:col-span-7 space-y-6">
          <form
            onSubmit={handleQuery}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-slate-700" />
              <h2 className="text-sm font-semibold text-slate-900">Ask Sales Knowledge Base</h2>
            </div>

            <textarea
              rows={3}
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="e.g., What is our total enterprise pipeline in Q4, which deals are in negotiation, and what discount terms are in the Acme proposal?"
              className="w-full text-sm border border-slate-300 rounded-md p-3 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={queryCategory}
                  onChange={(e) => setQueryCategory(e.target.value as SalesCategory | "")}
                  className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-700"
                >
                  <option value="">All Categories</option>
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>

                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <span>Dense / BM25:</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.1}
                    value={hybridAlpha}
                    onChange={(e) => setHybridAlpha(parseFloat(e.target.value))}
                    className="w-24 accent-slate-900"
                  />
                  <span className="font-mono text-[11px] text-slate-700">
                    {Math.round(hybridAlpha * 100)}% / {Math.round((1 - hybridAlpha) * 100)}%
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={querying || !queryText.trim()}
                className="inline-flex items-center gap-2 bg-slate-900 text-white text-sm font-medium px-4 py-2 rounded-md hover:bg-slate-800 disabled:opacity-50"
              >
                {querying ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Searching...
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" />
                    Query RAG
                  </>
                )}
              </button>
            </div>
          </form>

          {queryResult && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Grounded Answer
                  </span>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    <span>Model: {queryResult.model_used}</span>
                    <span>•</span>
                    <span>
                      Embedding: {String(queryResult.retrieval_stats.embedding_mode ?? "unknown")}
                    </span>
                    <span>•</span>
                    <span>
                      Hits: {String(queryResult.retrieval_stats.dense_hits ?? 0)} dense /{" "}
                      {String(queryResult.retrieval_stats.bm25_hits ?? 0)} BM25
                    </span>
                  </div>
                </div>
                <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {queryResult.answer}
                </div>
              </div>

              {queryResult.citations.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Retrieved Citations ({queryResult.citations.length})
                  </h3>
                  {queryResult.citations.map((cit) => (
                    <div
                      key={cit.chunk_id}
                      className="bg-white border border-slate-200 rounded-lg p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-medium text-slate-900">
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-slate-900 text-white text-[11px]">
                            {cit.citation_number}
                          </span>
                          <span>{cit.filename}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] uppercase">
                            {cit.category}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          RRF {cit.score.toFixed(4)}
                          {cit.dense_score !== null && cit.dense_score !== undefined
                            ? ` · Dense ${cit.dense_score.toFixed(3)}`
                            : ""}
                          {cit.bm25_score !== null && cit.bm25_score !== undefined
                            ? ` · BM25 ${cit.bm25_score.toFixed(2)}`
                            : ""}
                        </div>
                      </div>
                      <pre className="text-xs text-slate-700 bg-slate-50 border border-slate-100 rounded p-2.5 whitespace-pre-wrap font-sans max-h-40 overflow-y-auto">
                        {cit.excerpt}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Chunk Inspector Modal */}
      {inspectDoc && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 max-w-3xl w-full max-h-[80vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{inspectDoc.filename}</h3>
                <p className="text-xs text-slate-500">
                  {inspectDoc.chunk_count} chunks · {inspectDoc.source_type.toUpperCase()} · {inspectDoc.category}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectDoc(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3">
              {loadingChunks ? (
                <div className="text-sm text-slate-500">Loading chunks...</div>
              ) : (
                inspectChunks.map((c) => (
                  <div key={c.id} className="border border-slate-200 rounded-md p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700">Chunk #{c.chunk_index}</span>
                      <span>~{c.token_estimate} tokens</span>
                    </div>
                    <pre className="text-xs text-slate-800 whitespace-pre-wrap font-sans">
                      {c.content}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
