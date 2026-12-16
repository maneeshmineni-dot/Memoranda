import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/Sidebar";

export const metadata: Metadata = {
  title: "Memora AP — Intelligent Accounts Payable Agent",
  description: "B2B Accounts Payable governance with deterministic validation and Hindsight contextual memory.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-[#F8FAFC] text-[#0F172A] min-h-screen flex">
        <Sidebar />
        <main className="flex-1 min-w-0 p-6 lg:p-8 overflow-y-auto">{children}</main>
      </body>
    </html>
  );
}
