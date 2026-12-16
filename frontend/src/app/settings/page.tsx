"use client";

import React, { useEffect, useState } from "react";
import { Check, UserCheck } from "lucide-react";
import {
  api,
  getStoredActiveUser,
  setStoredActiveUser,
  UserProfile,
} from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

export default function SettingsPage() {
  const [config, setConfig] = useState<{
    organization: { id: string; name: string } | null;
    users: UserProfile[];
    llm: { provider: string; model: string; fallback_model: string; configured: boolean };
    hindsight: Record<string, unknown>;
  } | null>(null);
  const [activeUser, setActiveUser] = useState<UserProfile | null>(null);

  useEffect(() => {
    api.getSystemConfig().then((cfg) => {
      setConfig(cfg);
      const stored = getStoredActiveUser();
      if (stored) {
        setActiveUser(stored);
      } else if (cfg.users.length > 0) {
        setStoredActiveUser(cfg.users[0]);
        setActiveUser(cfg.users[0]);
      }
    });
  }, []);

  const selectUser = (user: UserProfile) => {
    setStoredActiveUser(user);
    setActiveUser(user);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
          Organization, Users &amp; Integration Settings
        </h1>
        <p className="text-sm text-slate-500">
          Switch active employee persona for governance testing and inspect Hindsight / Band AI MCP configuration.
        </p>
      </div>

      {/* Persona Switcher */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-slate-700" />
          <h2 className="text-sm font-semibold text-slate-900">
            Active Employee Persona ({config?.organization?.name || "Organization"})
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {config?.users.map((u) => {
            const isSelected = activeUser?.id === u.id;
            return (
              <button
                key={u.id}
                onClick={() => selectUser(u)}
                className={`text-left p-4 rounded-lg border transition-colors ${
                  isSelected
                    ? "border-slate-900 bg-slate-50"
                    : "border-slate-200 hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">{u.name}</span>
                  {isSelected && <Check className="w-4 h-4 text-slate-900" />}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">{u.email}</div>
                <div className="mt-2">
                  <StatusBadge status={u.role.toUpperCase()} />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Integration Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2 text-sm">
          <h2 className="text-sm font-semibold text-slate-900">Hindsight Memory Bank</h2>
          <div className="text-xs text-slate-600 space-y-1">
            <div>
              Bank ID: <span className="font-mono text-slate-900">{String(config?.hindsight?.bank_id || "memora-ap-demo")}</span>
            </div>
            <div>
              Configured:{" "}
              <StatusBadge status={config?.hindsight?.configured ? "SYNCED" : "FAILED"} />
            </div>
            {Boolean(config?.hindsight?.message) && (
              <div className="text-amber-700">{String(config?.hindsight?.message)}</div>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2 text-sm">
          <h2 className="text-sm font-semibold text-slate-900">LLM Extraction Pipeline</h2>
          <div className="text-xs text-slate-600 space-y-1">
            <div>
              Provider: <span className="font-mono text-slate-900">{config?.llm.provider || "gemini"}</span>
            </div>
            <div>
              Primary / Fallback:{" "}
              <span className="font-mono text-slate-900">
                {config?.llm.model} / {config?.llm.fallback_model}
              </span>
            </div>
            <div>
              API Key Configured:{" "}
              <StatusBadge status={config?.llm.configured ? "SYNCED" : "PENDING"} />
            </div>
          </div>
        </div>
      </div>

      {/* Band AI Desktop MCP Info */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">
          Band AI Desktop MCP Connection
        </h2>
        <p className="text-xs text-slate-600">
          Connect Band AI Desktop to the Hindsight Cloud MCP server targeting bank{" "}
          <code className="px-1.5 py-0.5 bg-slate-100 rounded">memora-ap-demo</code> for live natural-language AP investigations.
        </p>
        <pre className="text-xs font-mono bg-slate-50 border border-slate-200 rounded p-3 overflow-x-auto text-slate-800">
{`{
  "mcpServers": {
    "hindsight-memora-ap": {
      "url": "https://api.hindsight.vectorize.io/mcp/memora-ap-demo/",
      "headers": {
        "Authorization": "Bearer <YOUR_HINDSIGHT_API_KEY>"
      }
    }
  }
}`}
        </pre>
      </div>
    </div>
  );
}
