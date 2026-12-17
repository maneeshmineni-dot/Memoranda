"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  FileUp,
  AlertTriangle,
  Building2,
  BrainCircuit,
  BarChart3,
  Settings,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { api, getStoredActiveUser, setStoredActiveUser, UserProfile } from "@/lib/api";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/processing", label: "Invoice Processing", icon: FileUp },
  { href: "/exceptions", label: "Exception Center", icon: AlertTriangle },
  { href: "/vendors", label: "Vendor Intelligence", icon: Building2 },
  { href: "/memory", label: "Memory Explorer", icon: BrainCircuit },
  { href: "/sales-rag", label: "Sales RAG", icon: TrendingUp },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const [activeUser, setActiveUser] = useState<UserProfile | null>(null);

  useEffect(() => {
    const syncUser = async () => {
      const stored = getStoredActiveUser();
      if (stored) {
        setActiveUser(stored);
        return;
      }
      try {
        const cfg = await api.getSystemConfig();
        if (cfg.users.length > 0) {
          setStoredActiveUser(cfg.users[0]);
          setActiveUser(cfg.users[0]);
        }
      } catch {
        // backend may not be running during static build
      }
    };
    syncUser();

    const handler = () => {
      setActiveUser(getStoredActiveUser());
    };
    window.addEventListener("memora-user-changed", handler);
    return () => window.removeEventListener("memora-user-changed", handler);
  }, []);

  return (
    <aside className="w-64 shrink-0 bg-white border-r border-slate-200 flex flex-col min-h-screen">
      <div className="px-5 py-5 border-b border-slate-200">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-md bg-slate-900 text-white flex items-center justify-center">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900 tracking-tight">Memora AP</div>
            <div className="text-[11px] text-slate-500">Accounts Payable Governance</div>
          </div>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                active
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 bg-slate-50">
        <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1">
          Active Persona
        </div>
        {activeUser ? (
          <div>
            <div className="text-sm font-medium text-slate-900">{activeUser.name}</div>
            <div className="text-xs text-slate-500 capitalize">
              {activeUser.role.replace(/_/g, " ")}
            </div>
          </div>
        ) : (
          <div className="text-xs text-slate-500">Not signed in</div>
        )}
        <Link
          href="/settings"
          className="mt-2 inline-block text-xs font-medium text-slate-700 hover:text-slate-900 underline"
        >
          Switch role
        </Link>
      </div>
    </aside>
  );
}
