# Memora AP — Intelligent Accounts Payable Agent

**Memora AP** is a B2B Accounts Payable governance and vendor intelligence platform combining a deterministic relational financial ledger (**SQLite via SQLAlchemy**) with a contextual historical memory layer (**Hindsight** `memora-ap-demo` bank).

## Core Architectural Principles

1. **Ledger vs. Memory Separation**
   - `memora_ap.db` (SQLite) is the **only** authoritative source of truth for vendors, purchase orders, invoices, exceptions, approvals, and audit logs.
   - Hindsight (`memora-ap-demo`) is strictly a contextual historical memory layer (`retain`, `recall`, `reflect` across `world`, `experience`, and `observation`)—never the financial ledger.
2. **Human-in-the-Loop Financial Governance**
   - The LLM and AI pipeline never autonomously approve, reject, or execute payments.
   - All exception resolutions (`REQUEST_CORRECTION`, `ACCEPT_EXPLANATION`, `MARK_FALSE_POSITIVE`) and invoice approvals (`APPROVED` / `REJECTED` by `finance_manager` or `financial_controller`) require explicit employee action.
3. **Transactional Outbox Ordering**
   - Exception resolutions commit the updated `invoice_exceptions`, `invoices`, `memory_events` (`sync_status="PENDING"`), and `audit_logs` rows in a single SQLite transaction **first**.
   - Hindsight `retain` runs **after** commit. If Hindsight is unavailable, the employee's decision remains safely persisted and `memory_events.sync_status` is marked `FAILED` for retry in Memory Explorer.

---

## Setup & Run Instructions

### 1. Environment Configuration
Copy `.env.example` to `.env` at the repository root (`memora-ap/.env`) and fill in your keys:
```bash
cp .env.example .env
```
Key variables:
- `LLM_API_KEY`: Google Gemini API key (`gemini-2.5-flash` primary, `gemini-2.5-flash-lite` fallback)
- `HINDSIGHT_API_KEY`: Hindsight Cloud API key
- `HINDSIGHT_BANK_ID`: `memora-ap-demo`

### 2. Backend (FastAPI + SQLite)
```powershell
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..
.\backend\.venv\Scripts\python.exe scripts\seed_demo.py
cd backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```
API docs: `http://localhost:8000/docs`

### 3. Frontend (Next.js + Tailwind + Recharts)
```powershell
cd frontend
npm install
npm run dev
```
Web app: `http://localhost:3000`

### 4. Verification Tests
```powershell
# Backend unit & integration tests (mocked LLM & Hindsight)
.\backend\.venv\Scripts\python.exe -m pytest backend\tests\test_memora_ap.py -v

# Frontend production build check
cd frontend
npm run build
```

---

## Band AI Desktop MCP Setup (`memora-ap-demo`)

Add the following MCP server configuration to **Band AI Desktop** to query the `memora-ap-demo` memory bank directly in natural language:

```json
{
  "mcpServers": {
    "hindsight-memora-ap": {
      "url": "https://api.hindsight.vectorize.io/mcp/memora-ap-demo/",
      "headers": {
        "Authorization": "Bearer <YOUR_HINDSIGHT_API_KEY>"
      }
    }
  }
}
```

---

## 8-Step Dell Hackathon Demo Script

1. **Seed Baseline Data**: Open `http://localhost:3000` and click **Reset & Seed Demo Data** (or run `scripts/seed_demo.py`). This loads `Acme FinOps India Pvt Ltd`, 3 employee personas, POs (`PO-DELL-2026-01` at 18% GST), and **January Dell invoice `INV-104`** (which had a 24% GST `TAX_MISMATCH` resolved via `REQUEST_CORRECTION`).
2. **Inspect January Case**: Navigate to **Vendor Intelligence** (`/vendors`), select **Dell**, and confirm `INV-104` and its employee-confirmed `REQUEST_CORRECTION` resolution are recorded.
3. **Upload February Dell Invoice (`INV-118`)**: Go to **Invoice Processing** (`/processing`) and upload `sample_data/invoices/INV-118-Dell-Feb2026.pdf`.
4. **Review Extracted Fields**: Inspect the **Extracted Fields Editor**, verify `Subtotal: 10000.00`, `Tax: 2400.00`, `Total: 12400.00`, `PO: PO-DELL-2026-01`, and click **Run Validation & Memory Check**.
5. **Observe Hindsight Recall**: Memora AP flags `TAX_MISMATCH` (24% vs. 18% on `PO-DELL-2026-01`), recalls January's `INV-104` resolution from Hindsight, and drafts a structured recommendation citing `INV-104`.
6. **Resolve February Exception**: Go to **Exception Center** (`/exceptions`), click **Resolve** on `INV-118`, select `REQUEST_CORRECTION`, enter an employee justification, and confirm. Verify in **Memory Explorer** (`/memory`) that `memory_events` committed and synced.
7. **Upload March Dell Invoice (`INV-131`) & Reflect**: Upload `sample_data/invoices/INV-131-Dell-Mar2026.pdf` in `/processing`, run validation, then open **Vendor Intelligence** (`/vendors`) -> **Dell** -> **Synthesize Vendor Patterns** (`reflect`) to observe the recurring multi-month GST overbilling pattern citing `INV-104`, `INV-118`, and `INV-131`.
8. **Human Approval Governance**: Switch persona in **Settings** (`/settings`) from `Priya Nair` (`ap_executive`) to `Rohan Mehta` (`finance_manager`) to demonstrate role-gated approval on clean invoices (`READY_FOR_APPROVAL` -> `APPROVED`).
