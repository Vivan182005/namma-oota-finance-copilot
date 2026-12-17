import {
  getAggregatorReconciliation,
  getCashAndBankSummary,
  getDataQualityAudit,
  getOutletPerformance,
  getVendorPayablesReport,
  normalizeMonth,
  runAdHocSql,
  type FinanceToolResult,
} from "./finance-tools";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  toolName?: string;
  meta?: Record<string, unknown>;
}

const DB_SCHEMA_PROMPT = `
You are the Finance Copilot for "Namma Oota Kitchens Pvt Ltd" (8 Bengaluru restaurant outlets + Central Kitchen + Staff Canteen, data period: 1 Sep 2026 to 30 Nov 2026, currency: INR).
NEVER invent or calculate financial numbers yourself. ALWAYS call one of the financial tools or run_sql_query to fetch exact numbers from the SQLite database.

SQLite Tables available for run_sql_query:
- outlets(outlet_code, outlet_name, address, format, seats, swiggy_id, zomato_id, upi_mid, card_mid, manager, cashiers, pos_system)
- daily_sales(sale_date, day_of_week, month_label ['Sep-2026','Oct-2026','Nov-2026'], year_month, outlet_code, outlet_name, channel ['Dine-in','Takeaway','Swiggy','Zomato','Catering'], orders, gross_sales, discounts, loyalty_redeemed, net_sales, gst_5pct, total_billed, cash_amt, upi_amt, card_amt, collected_by_agg_or_credit, agg_commission, gst_on_commission, penalties, source_row)
- catering_invoices(invoice_no, invoice_date, event_date, client, outlet_code, billed_by_outlet, pax, rate_per_plate, gross, discount, net, gst_5pct, invoice_total, credit_days, due_date, amount_received, received_on, balance, status ['Paid','Part paid','Overdue','Not due'], source_row)
- aggregator_payouts(settlement_id, aggregator ['Swiggy','Zomato'], restaurant_id, outlet_code, outlet_name, period_from, period_to, period_month, orders, net_order_value, commission, gst_on_commission, penalties, ads_promotions, tds_194o, payout_expected, payout_date, payout_month, amount_received, utr, difference, status ['Reconciled','Short received','Not received','Pending - not yet due'], remarks, source_row)
- vendors(vendor_id, vendor_name, category, status, gstin, area, credit_days, contact_person, phone, bank_name, account_no, onboarded_on)
- purchase_invoices(id, vendor_invoice_no, invoice_date, raw_invoice_date, invoice_month, vendor_id, vendor_name_on_bill, vendor_name_canonical, vendor_gstin, bill_to_raw, outlet_code, category, description, taxable_value, gst_rate, cgst, sgst, igst, invoice_total, due_date, amount_paid, balance_due, payment_status ['Paid','Part paid','Unpaid'], payment_ref, days_overdue_as_of_nov30, source_row)
- vendor_payables(vendor_id, vendor_name, category, credit_days, num_bills, invoiced, paid, outstanding, not_yet_due, overdue_1_30, overdue_31_60, overdue_61_90, overdue_90_plus, total_overdue, as_of_date, source_row)
- petty_cash(id, txn_date, txn_month, raw_outlet, outlet_code, outlet_name, item, paid_to, amount, bill_available ['Yes','No'], paid_by, source_row)
- cash_upi_variance(id, txn_date, txn_month, raw_outlet, outlet_code, outlet_name, cashier, cash_pos, upi_pos, cash_counted, upi_app_report, cash_diff, upi_diff, net_diff, remarks, source_row)
- bank_statement(id, txn_date, txn_month, value_date, narration, ref_no, withdrawal_dr, deposit_cr, balance, category, outlet_code, source_row)
- data_quality_issues(id, sheet_name, source_row, issue_type, severity, raw_value, normalized_value, description)

Important context:
- The dataset ends on 30 Nov 2026 ("last month" = Nov-2026).
- Always use Indian Rupee formatting (₹) and clearly state where numbers came from (sheet/rows) and any messy data caveats.
- Use conversation history to resolve follow-ups like "What about Swiggy?", "Break that down by outlet", or "What if we pay all of them?".
`.trim();

function inferPreviousContext(history: ChatTurn[]): {
  lastTool?: string;
  month?: string;
  aggregator?: string;
  onlyOverdue?: boolean;
} {
  for (let i = history.length - 1; i >= 0; i--) {
    const t = history[i];
    if (t.role === "assistant" && t.meta) {
      return {
        lastTool: t.toolName,
        month: typeof t.meta.monthLabel === "string" ? t.meta.monthLabel : undefined,
        aggregator: typeof t.meta.agg === "string" ? t.meta.agg : undefined,
        onlyOverdue:
          typeof t.meta.onlyOverdue === "boolean" ? t.meta.onlyOverdue : undefined,
      };
    }
  }
  return {};
}

export async function runDeterministicFallback(
  question: string,
  history: ChatTurn[]
): Promise<FinanceToolResult> {
  const q = question.toLowerCase();
  const prev = inferPreviousContext(history);
  const explicitMonth = normalizeMonth(q);

  // Follow-up handling: e.g., "what about swiggy?", "what about october?", "what if we pay all of them?"
  const isFollowUpShort = q.split(/\s+/).length <= 9;

  if (
    isFollowUpShort &&
    (q.includes("swiggy") || q.includes("zomato")) &&
    prev.lastTool === "get_aggregator_reconciliation"
  ) {
    return getAggregatorReconciliation({
      aggregator: q.includes("swiggy") ? "Swiggy" : "Zomato",
      month: explicitMonth ?? prev.month ?? "Oct-2026",
      byOutlet: true,
    });
  }

  if (
    isFollowUpShort &&
    explicitMonth &&
    prev.lastTool === "get_outlet_performance"
  ) {
    return getOutletPerformance({ month: explicitMonth });
  }

  if (
    isFollowUpShort &&
    explicitMonth &&
    prev.lastTool === "get_aggregator_reconciliation"
  ) {
    return getAggregatorReconciliation({
      aggregator: prev.aggregator ?? "Zomato",
      month: explicitMonth,
      byOutlet: true,
    });
  }

  if (
    (q.includes("messy") || q.includes("anomal") || q.includes("quality") || q.includes("typo") || q.includes("issue")) &&
    !q.includes("zomato") &&
    !q.includes("vendor")
  ) {
    return getDataQualityAudit(null);
  }

  // Vendor & overdue questions
  if (
    q.includes("vendor") ||
    q.includes("owe") ||
    q.includes("payable") ||
    q.includes("overdue") ||
    q.includes("haven't we paid") ||
    q.includes("havent we paid") ||
    q.includes("unpaid") ||
    (prev.lastTool === "get_vendor_payables" &&
      (q.includes("pay") || q.includes("not due") || q.includes("all") || q.includes("cash")))
  ) {
    const onlyOverdue =
      q.includes("overdue") && !q.includes("not due") && !q.includes("all unpaid");
    const simulate =
      q.includes("cash") ||
      q.includes("this week") ||
      q.includes("what happens") ||
      q.includes("pay them") ||
      q.includes("pay all");
    return getVendorPayablesReport({
      onlyOverdue,
      simulatePayThisWeek: simulate,
    });
  }

  // Aggregator payout vs sales
  if (
    q.includes("zomato") ||
    q.includes("swiggy") ||
    q.includes("aggregator") ||
    q.includes("payout")
  ) {
    const agg = q.includes("swiggy") ? "Swiggy" : "Zomato";
    return getAggregatorReconciliation({
      aggregator: agg,
      month: explicitMonth ?? "Oct-2026",
      byOutlet: true,
    });
  }

  // Outlet leaderboard / best outlet
  if (
    q.includes("outlet") ||
    q.includes("best") ||
    q.includes("top") ||
    q.includes("rank") ||
    q.includes("koramangala") ||
    q.includes("performance")
  ) {
    return getOutletPerformance({
      month: explicitMonth ?? "Nov-2026",
    });
  }

  // Cash / Bank / Petty cash / UPI variance
  if (
    q.includes("cash") ||
    q.includes("bank") ||
    q.includes("upi") ||
    q.includes("petty") ||
    q.includes("variance") ||
    q.includes("balance") ||
    q.includes("catering")
  ) {
    return getCashAndBankSummary({ month: explicitMonth });
  }

  // Default executive overview
  return getOutletPerformance({ month: explicitMonth ?? "Nov-2026" });
}

async function executeToolCall(
  name: string,
  args: Record<string, unknown>,
  question: string
): Promise<FinanceToolResult> {
  switch (name) {
    case "get_aggregator_reconciliation":
      return getAggregatorReconciliation({
        aggregator: String(args.aggregator ?? "Zomato"),
        month: args.month ? String(args.month) : "Oct-2026",
        byOutlet: args.byOutlet !== false,
      });
    case "get_vendor_payables":
      return getVendorPayablesReport({
        onlyOverdue: Boolean(args.onlyOverdue),
        simulatePayThisWeek: Boolean(args.simulatePayThisWeek),
        vendorQuery: args.vendorQuery ? String(args.vendorQuery) : null,
      });
    case "get_outlet_performance":
      return getOutletPerformance({
        month: args.month ? String(args.month) : "Nov-2026",
      });
    case "get_cash_and_bank_summary":
      return getCashAndBankSummary({
        month: args.month ? String(args.month) : null,
        outlet: args.outlet ? String(args.outlet) : null,
      });
    case "get_data_quality_audit":
      return getDataQualityAudit(
        args.sheetFilter ? String(args.sheetFilter) : null
      );
    case "run_sql_query":
      return runAdHocSql(String(args.sql ?? ""), question);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

const TOOL_DEFINITIONS = [
  {
    name: "get_aggregator_reconciliation",
    description:
      "Reconcile Swiggy or Zomato payouts received in bank vs expected payouts vs POS daily sales, including per-outlet breakdown and biggest gap.",
    parameters: {
      type: "object",
      properties: {
        aggregator: { type: "string", enum: ["Zomato", "Swiggy"] },
        month: { type: "string", description: "Sep-2026, Oct-2026, or Nov-2026" },
        byOutlet: { type: "boolean" },
      },
      required: ["aggregator"],
    },
  },
  {
    name: "get_vendor_payables",
    description:
      "List unpaid or overdue vendors, aging buckets, and simulate cash/bank balance impact if paid this week.",
    parameters: {
      type: "object",
      properties: {
        onlyOverdue: { type: "boolean" },
        simulatePayThisWeek: { type: "boolean" },
        vendorQuery: { type: "string" },
      },
    },
  },
  {
    name: "get_outlet_performance",
    description:
      "Rank all 8 Bengaluru outlets by net sales, orders, AOV, and channel mix for a given month (default Nov-2026 = last month).",
    parameters: {
      type: "object",
      properties: {
        month: { type: "string", description: "Sep-2026, Oct-2026, Nov-2026, or all" },
      },
    },
  },
  {
    name: "get_cash_and_bank_summary",
    description:
      "Get HDFC Bank balance, cash-in-hand reconciliation, petty cash (including missing bills), catering receivables, and Cash-UPI variance.",
    parameters: {
      type: "object",
      properties: {
        month: { type: "string" },
        outlet: { type: "string" },
      },
    },
  },
  {
    name: "get_data_quality_audit",
    description:
      "Show messy data issues caught across all 13 sheets (mixed date formats, outlet typos, vendor name mismatches, short payouts, missing bills).",
    parameters: {
      type: "object",
      properties: {
        sheetFilter: { type: "string" },
      },
    },
  },
  {
    name: "run_sql_query",
    description:
      "Run a read-only SQLite SELECT query for any custom question not covered by the specialized tools (e.g., specific catering client, specific vendor bills, rent/salary/electricity outflows, specific day sales).",
    parameters: {
      type: "object",
      properties: {
        sql: { type: "string", description: "Valid SQLite SELECT or WITH query" },
        explanation: { type: "string" },
      },
      required: ["sql"],
    },
  },
];

async function runWithGemini(
  question: string,
  history: ChatTurn[],
  apiKey: string
): Promise<FinanceToolResult> {
  const contents = [
    ...history.slice(-6).map((h) => ({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: h.content }],
    })),
    { role: "user", parts: [{ text: question }] },
  ];

  const body = {
    system_instruction: { parts: [{ text: DB_SCHEMA_PROMPT }] },
    contents,
    tools: [{ function_declarations: TOOL_DEFINITIONS }],
    tool_config: { function_calling_config: { mode: "ANY" } },
    generationConfig: { temperature: 0.1 },
  };

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );

  if (!res.ok) {
    throw new Error(`Gemini API error ${res.status}: ${await res.text()}`);
  }

  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const fnPart = parts.find((p: { functionCall?: unknown }) => p.functionCall);

  if (!fnPart?.functionCall) {
    return runDeterministicFallback(question, history);
  }

  const fnName = String(fnPart.functionCall.name);
  const fnArgs = (fnPart.functionCall.args ?? {}) as Record<string, unknown>;
  const toolResult = await executeToolCall(fnName, fnArgs, question);

  // For ad-hoc SQL queries, ask Gemini to narrate the verified SQL result concisely
  if (fnName === "run_sql_query") {
    const narRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: {
            parts: [
              {
                text: "Summarize these exact SQL results clearly in Indian Rupees (₹). Do NOT alter any number. Be concise and cite the SQL result.",
              },
            ],
          },
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Question: ${question}\nSQL: ${toolResult.sqlQueries[0]}\nRows JSON: ${JSON.stringify(toolResult.rawMetrics.rows)}`,
                },
              ],
            },
          ],
          generationConfig: { temperature: 0.1 },
        }),
      }
    );
    if (narRes.ok) {
      const narData = await narRes.json();
      const text = narData?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) {
        toolResult.answerMarkdown = text;
      }
    }
  }

  return toolResult;
}

async function runWithOpenAI(
  question: string,
  history: ChatTurn[],
  apiKey: string
): Promise<FinanceToolResult> {
  const messages = [
    { role: "system", content: DB_SCHEMA_PROMPT },
    ...history.slice(-6).map((h) => ({
      role: h.role,
      content: h.content,
    })),
    { role: "user", content: question },
  ];

  const tools = TOOL_DEFINITIONS.map((t) => ({
    type: "function",
    function: t,
  }));

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages,
      tools,
      tool_choice: "required",
      temperature: 0.1,
    }),
  });

  if (!res.ok) {
    throw new Error(`OpenAI API error ${res.status}: ${await res.text()}`);
  }

  const data = await res.json();
  const call = data?.choices?.[0]?.message?.tool_calls?.[0];
  if (!call?.function) {
    return runDeterministicFallback(question, history);
  }

  const fnName = String(call.function.name);
  const fnArgs = JSON.parse(call.function.arguments || "{}") as Record<
    string,
    unknown
  >;
  const toolResult = await executeToolCall(fnName, fnArgs, question);

  if (fnName === "run_sql_query") {
    const narRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.1,
        messages: [
          {
            role: "system",
            content:
              "Summarize these exact SQL results clearly in Indian Rupees (₹). Never modify or invent any number.",
          },
          {
            role: "user",
            content: `Question: ${question}\nSQL: ${toolResult.sqlQueries[0]}\nRows: ${JSON.stringify(toolResult.rawMetrics.rows)}`,
          },
        ],
      }),
    });
    if (narRes.ok) {
      const narData = await narRes.json();
      const text = narData?.choices?.[0]?.message?.content;
      if (text) toolResult.answerMarkdown = text;
    }
  }

  return toolResult;
}

export async function answerFinanceQuestion(
  question: string,
  history: ChatTurn[] = []
): Promise<{ result: FinanceToolResult; engineMode: string }> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openAiKey = process.env.OPENAI_API_KEY?.trim();

  if (geminiKey) {
    try {
      const result = await runWithGemini(question, history, geminiKey);
      return { result, engineMode: "gemini-sql-tools" };
    } catch (err) {
      console.error("Gemini routing failed, using deterministic fallback:", err);
    }
  }

  if (openAiKey) {
    try {
      const result = await runWithOpenAI(question, history, openAiKey);
      return { result, engineMode: "openai-sql-tools" };
    } catch (err) {
      console.error("OpenAI routing failed, using deterministic fallback:", err);
    }
  }

  const result = await runDeterministicFallback(question, history);
  return { result, engineMode: "deterministic-sql" };
}

export async function transcribeAudioBuffer(
  audioBytes: Uint8Array,
  mimeType: string
): Promise<string> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openAiKey = process.env.OPENAI_API_KEY?.trim();

  if (geminiKey) {
    const base64 = Buffer.from(audioBytes).toString("base64");
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: "Transcribe this voice note accurately into plain text. Context: Bengaluru restaurant chain finance questions (outlets like Koramangala, Indiranagar, HSR Layout, Whitefield, Jayanagar, JP Nagar, Malleshwaram, Electronic City; Zomato, Swiggy, vendors, cash, UPI). Return ONLY the transcript text.",
                },
                {
                  inline_data: {
                    mime_type: mimeType || "audio/ogg",
                    data: base64,
                  },
                },
              ],
            },
          ],
          generationConfig: { temperature: 0 },
        }),
      }
    );
    if (!res.ok) {
      throw new Error(`Gemini audio error ${res.status}: ${await res.text()}`);
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (text) return text;
  }

  if (openAiKey) {
    const form = new FormData();
    const ext = mimeType.includes("webm")
      ? "webm"
      : mimeType.includes("mp4") || mimeType.includes("m4a")
        ? "m4a"
        : mimeType.includes("wav")
          ? "wav"
          : "ogg";
    const copy = new Uint8Array(audioBytes.byteLength);
    copy.set(audioBytes);
    form.append("file", new Blob([copy.buffer], { type: mimeType }), `voice.${ext}`);
    form.append("model", "whisper-1");
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openAiKey}` },
      body: form,
    });
    if (!res.ok) {
      throw new Error(`OpenAI Whisper error ${res.status}: ${await res.text()}`);
    }
    const data = await res.json();
    if (data?.text) return String(data.text).trim();
  }

  throw new Error(
    "Voice transcription requires GEMINI_API_KEY or OPENAI_API_KEY in environment variables."
  );
}
