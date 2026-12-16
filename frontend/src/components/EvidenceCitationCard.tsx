"use client";

import React from "react";
import { RecalledMemoryItem } from "@/lib/api";
import { History, Tag } from "lucide-react";

export function EvidenceCitationCard({ memory }: { memory: RecalledMemoryItem }) {
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 text-sm">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          <History className="w-3.5 h-3.5 text-slate-500" />
          <span>Hindsight Recalled Evidence</span>
          {memory.type && (
            <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] uppercase tracking-wide text-slate-600">
              {memory.type}
            </span>
          )}
        </div>
        {memory.timestamp && (
          <span className="text-xs text-slate-500 tabular-nums">{memory.timestamp}</span>
        )}
      </div>

      <p className="text-slate-800 leading-relaxed">{memory.content}</p>

      {memory.tags && memory.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {memory.tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] text-slate-600"
            >
              <Tag className="w-2.5 h-2.5" />
              {tag}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
