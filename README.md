# Namma Oota Kitchens — On-Demand Finance Copilot

An AI + deterministic SQL finance assistant built for **Namma Oota Kitchens Pvt Ltd** (8 Bengaluru outlets + Central Kitchen + Staff Canteen, Sep–Nov 2026). Owners and finance heads can ask questions via **Telegram (text or voice note)** or the **web chat/voice interface** and immediately receive verified numbers, source citations, messy-data warnings, shareable report links, and on-demand **PDF** / **Word (`.docx`)** briefs.

---

## Architecture & Approach

Most spreadsheet-QA bots feed raw CSVs into an LLM context window, which causes arithmetic hallucinations. This system separates **language understanding** from **financial computation**:

1. **ETL & Messy-Data Normalization (`scripts/build_db.py`)**
   - Loads all 13 tabs of `Restaurant chain dummy data Sep-Nov 2026.xlsx` into a normalized SQLite database (`data/namma_oota.db`) indexed by `outlet_code`, `vendor_id`, `settlement_id`, and `month_label`.
   - Preserves raw values alongside cleaned fields and logs **206 data quality observations** into `data_quality_issues` (including 40 mixed date strings in `Purchase invoices`, 49 vendor name spelling mismatches, 24 `Petty cash` rows using `BLR01..BLR08` codes, 11 misspelled outlet names like `Malleswaram`/`Indira Nagar`/`Kormangala` in `Cash-UPI variance`, 57 unbilled petty cash entries, and 9 unpaid/short aggregator payouts).
2. **Zero-Hallucination SQL Query Engine (`src/lib/finance-tools.ts`, `src/lib/db.ts`)**
   - Every sum, variance, aging bucket, and cash-flow projection is computed deterministically via SQLite (`sql.js` WASM inside Next.js API routes — works identically locally and on Vercel serverless functions).
   - Supports specialized reconciliation tools (Zomato/Swiggy payouts vs. POS sales vs. bank credits, Vendor payables & cash simulation, Outlet leaderboard, Cash/Bank/Variance audit, Messy-data audit) plus a guarded read-only `SELECT` SQL fallback for arbitrary ad-hoc questions.
3. **AI Routing, Follow-Ups & Voice Notes (`src/lib/agent.ts`)**
   - Uses Gemini (`gemini-2.5-flash`) or OpenAI (`gpt-4o-mini` + Whisper) function-calling for arbitrary queries, multi-turn follow-ups (e.g. *"What about Swiggy?"*), and voice-note transcription, with a deterministic NLU fallback so core queries also work without external LLM latency.
4. **Multi-Channel Delivery (`src/app/api/telegram/route.ts`, `src/app/page.tsx`)**
   - **Telegram Bot**: Accepts typed questions and `.ogg` voice notes, remembers per-chat conversation history, and sends formatted replies with inline buttons to receive a **PDF brief**, **Word (`.docx`) brief**, or **interactive web link** (`/reports/[id]`).
   - **Web App (Vercel)**: Clean "ask anything" chat + browser voice recorder, tabular breakdown, expandable SQL proof, and one-click PDF/Word exports.

---

## How We Check the Numbers (`scripts/verify_numbers.py`)

Run the automated verification suite after building the database:

```bash
python3 scripts/build_db.py
python3 scripts/verify_numbers.py
```

`verify_numbers.py` executes **63 automated reconciliation checks** asserting exact (`±₹0.01`) agreement between SQLite aggregates and the raw workbook:
- **Sales Tie-Out**: Every outlet × month and channel × month net sales total in `daily_sales` matches the `Summary` tab (`₹4,55,42,119.00` total).
- **Purchases & Payables Tie-Out**: `purchase_invoices` (`₹1,07,93,153.30` invoiced, `₹65,81,937.80` paid, `₹42,11,215.50` balance) ties across `Summary` by location and `vendor_payables` by vendor.
- **Aggregator & Bank Tie-Out**: `SUM(amount_received)` in `aggregator_payouts` ties 100% to `NEFT CR-SWIGGY` + `NEFT CR-ZOMATO` deposits in `bank_statement`; `Opening Balance + Credits − Debits` equals the `₹1,91,65,031.95` closing bank balance.
- **Catering, Petty Cash & Variance**: `catering_invoices` balance (`₹14,20,172.60`), `petty_cash` (`218` rows), and `cash_upi_variance` (`159` rows) match raw sheet totals.

---

## Key Assumptions (Documented)

1. **"Last month"**: Since the dataset covers `1 Sep 2026 – 30 Nov 2026`, *"last month"* resolves to **Nov-2026** (with Oct-2026 context noted).
2. **Zomato/Swiggy October Payout Comparison**: Because POS `Daily sales` uses calendar months while aggregators settle weekly (`Period from`..`Period to` paid on `Payout date`), our reconciliation reports **both** cash actually received on October payout dates (`₹23,00,066.65` vs `₹24,20,192.77` expected → `₹1,20,126.12` shortfall across Whitefield & Malleshwaram) and the POS billed sales vs. deductions/timing bridge.
3. **Cash Impact Simulation**: Paying all 31 overdue vendors (`₹18,60,082.70` as of 30 Nov 2026) is modeled against the `₹1,91,65,031.95` HDFC Bank closing balance (`→ ₹1,73,04,949.25` remaining), noting upcoming monthly payroll (~`₹31.5L`) and rent (~`₹9.9L`).

---

## Local Setup & Vercel Deployment

### 1. Local Development
```bash
npm install
cp .env.example .env.local   # Add GEMINI_API_KEY (or OPENAI_API_KEY) and TELEGRAM_BOT_TOKEN
npm run db:build
npm run db:verify
npm run dev
```

### 2. Deploy to Vercel
1. Push this repo to GitHub and import it in **Vercel**.
2. Set environment variables in Vercel Project Settings:
   - `GEMINI_API_KEY` (or `OPENAI_API_KEY`) — enables arbitrary ad-hoc SQL generation + voice note transcription.
   - `TELEGRAM_BOT_TOKEN` — Telegram bot token from `@BotFather`.
   - `NEXT_PUBLIC_BASE_URL` — your `https://<your-app>.vercel.app` URL.
3. Deploy, then bind Telegram's webhook in one click by visiting:
   `https://<your-app>.vercel.app/api/telegram?action=setWebhook`

---

## How AI Coding Tools Were Used

- Used an AI coding agent (**Antigravity**) to profile all 13 tabs of the workbook, design the normalized SQLite schema and messy-data audit rules, author the Python ETL + 63-check reconciliation suite, and build the Next.js / TypeScript Vercel full-stack app (Telegram webhook, PDF/Word generators, and conversational UI).
- Every numerical output was verified independently against Excel formulas and raw sheet totals via `scripts/verify_numbers.py` and end-to-end API tests.
