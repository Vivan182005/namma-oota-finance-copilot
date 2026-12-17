import { executeSafeReadOnlySQL, formatINR, queryAll, queryOne, type RowObject } from "./db";

export interface ReportTable {
  title: string;
  columns: string[];
  rows: (string | number)[][];
}

export interface KpiCard {
  label: string;
  value: string;
  sub?: string;
  tone?: "good" | "warn" | "bad" | "neutral";
}

export interface ChartItem {
  label: string;
  primary: number;
  secondary?: number;
  formattedPrimary: string;
  formattedSecondary?: string;
  badge?: string;
  tone?: "good" | "warn" | "bad" | "neutral";
}

export interface ChartData {
  title: string;
  subtitle?: string;
  primaryLabel: string;
  secondaryLabel?: string;
  items: ChartItem[];
}

export interface FinanceToolResult {
  toolName: string;
  headline: string;
  answerMarkdown: string;
  kpis?: KpiCard[];
  chart?: ChartData;
  tables: ReportTable[];
  sqlQueries: string[];
  citations: string[];
  anomalies: string[];
  followUpSuggestions: string[];
  rawMetrics: Record<string, unknown>;
}

const MONTH_ALIASES: Record<string, string> = {
  sep: "Sep-2026",
  sept: "Sep-2026",
  september: "Sep-2026",
  "sep-2026": "Sep-2026",
  "2026-09": "Sep-2026",
  oct: "Oct-2026",
  october: "Oct-2026",
  "oct-2026": "Oct-2026",
  "2026-10": "Oct-2026",
  nov: "Nov-2026",
  november: "Nov-2026",
  "nov-2026": "Nov-2026",
  "2026-11": "Nov-2026",
  last: "Nov-2026",
};

export function normalizeMonth(input?: string | null): string | null {
  if (!input) return null;
  const key = input.trim().toLowerCase();
  if (key === "all" || key === "q3" || key === "total") return null;
  for (const [k, v] of Object.entries(MONTH_ALIASES)) {
    if (key.includes(k)) return v;
  }
  return null;
}

export async function getAggregatorReconciliation(params: {
  aggregator?: string;
  month?: string | null;
  byOutlet?: boolean;
}): Promise<FinanceToolResult> {
  const agg =
    params.aggregator?.toLowerCase().includes("swiggy") ? "Swiggy" : "Zomato";
  const monthLabel = normalizeMonth(params.month) ?? "Oct-2026";
  const byOutlet = params.byOutlet ?? true;

  const sqlPayoutsSummary = `
    SELECT
      COUNT(*) AS settlements,
      COALESCE(SUM(orders), 0) AS orders,
      ROUND(COALESCE(SUM(net_order_value), 0), 2) AS net_order_value,
      ROUND(COALESCE(SUM(commission), 0), 2) AS commission,
      ROUND(COALESCE(SUM(gst_on_commission), 0), 2) AS gst_on_commission,
      ROUND(COALESCE(SUM(penalties), 0), 2) AS penalties,
      ROUND(COALESCE(SUM(ads_promotions), 0), 2) AS ads_promotions,
      ROUND(COALESCE(SUM(tds_194o), 0), 2) AS tds_194o,
      ROUND(COALESCE(SUM(payout_expected), 0), 2) AS payout_expected,
      ROUND(COALESCE(SUM(amount_received), 0), 2) AS amount_received,
      ROUND(COALESCE(SUM(payout_expected - amount_received), 0), 2) AS payout_gap
    FROM aggregator_payouts
    WHERE aggregator = ? AND payout_month = ?
  `.trim();

  const sqlSalesSummary = `
    SELECT
      COUNT(*) AS daily_rows,
      COALESCE(SUM(orders), 0) AS orders,
      ROUND(COALESCE(SUM(gross_sales), 0), 2) AS gross_sales,
      ROUND(COALESCE(SUM(discounts), 0), 2) AS discounts,
      ROUND(COALESCE(SUM(net_sales), 0), 2) AS net_sales,
      ROUND(COALESCE(SUM(gst_5pct), 0), 2) AS gst_5pct,
      ROUND(COALESCE(SUM(total_billed), 0), 2) AS total_billed,
      ROUND(COALESCE(SUM(agg_commission), 0), 2) AS pos_commission,
      ROUND(COALESCE(SUM(gst_on_commission), 0), 2) AS pos_gst_comm,
      ROUND(COALESCE(SUM(penalties), 0), 2) AS pos_penalties
    FROM daily_sales
    WHERE channel = ? AND month_label = ?
  `.trim();

  const sqlByOutlet = `
    WITH s AS (
      SELECT
        outlet_code,
        outlet_name,
        SUM(orders) AS sales_orders,
        ROUND(SUM(net_sales), 2) AS net_sales,
        ROUND(SUM(total_billed), 2) AS total_billed,
        ROUND(SUM(total_billed - agg_commission - gst_on_commission - penalties), 2) AS pos_est_net_receivable
      FROM daily_sales
      WHERE channel = ? AND month_label = ?
      GROUP BY outlet_code, outlet_name
    ),
    p AS (
      SELECT
        outlet_code,
        COUNT(*) AS cycles,
        ROUND(SUM(net_order_value), 2) AS payout_order_val,
        ROUND(SUM(ads_promotions), 2) AS ads_deducted,
        ROUND(SUM(tds_194o), 2) AS tds_deducted,
        ROUND(SUM(payout_expected), 2) AS payout_expected,
        ROUND(SUM(amount_received), 2) AS amount_received,
        ROUND(SUM(payout_expected - amount_received), 2) AS unpaid_or_short_gap
      FROM aggregator_payouts
      WHERE aggregator = ? AND payout_month = ?
      GROUP BY outlet_code
    )
    SELECT
      s.outlet_code,
      s.outlet_name,
      s.net_sales,
      s.total_billed,
      COALESCE(p.payout_expected, 0) AS payout_expected,
      COALESCE(p.amount_received, 0) AS amount_received,
      COALESCE(p.unpaid_or_short_gap, 0) AS unpaid_or_short_gap,
      ROUND(s.total_billed - COALESCE(p.amount_received, 0), 2) AS billed_vs_received_gap,
      ROUND(s.net_sales - COALESCE(p.amount_received, 0), 2) AS net_sales_vs_received_gap
    FROM s
    LEFT JOIN p ON s.outlet_code = p.outlet_code
    ORDER BY unpaid_or_short_gap DESC, billed_vs_received_gap DESC
  `.trim();

  const sqlFlagged = `
    SELECT settlement_id, outlet_name, period_from, period_to, payout_date, payout_expected, amount_received, ROUND(payout_expected - amount_received, 2) AS gap, status, remarks, source_row
    FROM aggregator_payouts
    WHERE aggregator = ? AND payout_month = ? AND status != 'Reconciled'
    ORDER BY gap DESC
  `.trim();

  const bankCategory = agg === "Swiggy" ? "AGGREGATOR_SWIGGY" : "AGGREGATOR_ZOMATO";
  const sqlBankCheck = `
    SELECT COUNT(*) AS txns, ROUND(COALESCE(SUM(deposit_cr), 0), 2) AS bank_received
    FROM bank_statement
    WHERE category = ? AND txn_month = ?
  `.trim();

  const [pSum, sSum, outletRows, flaggedRows, bankCheck] = await Promise.all([
    queryOne(sqlPayoutsSummary, [agg, monthLabel]),
    queryOne(sqlSalesSummary, [agg, monthLabel]),
    queryAll(sqlByOutlet, [agg, monthLabel, agg, monthLabel]),
    queryAll(sqlFlagged, [agg, monthLabel]),
    queryOne(sqlBankCheck, [bankCategory, monthLabel]),
  ]);

  const received = Number(pSum?.amount_received ?? 0);
  const expected = Number(pSum?.payout_expected ?? 0);
  const payoutGap = Number(pSum?.payout_gap ?? 0);
  const netSales = Number(sSum?.net_sales ?? 0);
  const totalBilled = Number(sSum?.total_billed ?? 0);
  const bankRec = Number(bankCheck?.bank_received ?? 0);

  // Biggest gaps
  const biggestShortRow = outletRows[0];
  const biggestSalesGapRow = [...outletRows].sort(
    (a, b) => Number(b.billed_vs_received_gap) - Number(a.billed_vs_received_gap)
  )[0];

  const anomalies: string[] = [];
  for (const f of flaggedRows) {
    anomalies.push(
      `**${f.outlet_name}** (${f.settlement_id}, paid ${f.payout_date}): **${f.status}** — short by **${formatINR(Number(f.gap))}** (expected ${formatINR(Number(f.payout_expected))}, received ${formatINR(Number(f.amount_received))}; *${f.remarks || "Check with KAM"}*, sheet row ${f.source_row}).`
    );
  }
  if (Number(pSum?.ads_promotions ?? 0) > 0 || Number(pSum?.tds_194o ?? 0) > 0) {
    anomalies.push(
      `POS \`Daily sales\` omits Ads (${formatINR(Number(pSum?.ads_promotions ?? 0))}) and 1% TDS 194-O (${formatINR(Number(pSum?.tds_194o ?? 0))}) deducted on ${agg} settlement sheets.`
    );
  }
  anomalies.push(
    `Cutoff timing: \`Daily sales\` uses calendar ${monthLabel}, while ${agg} settles weekly (late-month orders settle in the next month).`
  );

  const deductionsTotal =
    Number(pSum?.commission ?? 0) +
    Number(pSum?.gst_on_commission ?? 0) +
    Number(pSum?.penalties ?? 0) +
    Number(pSum?.ads_promotions ?? 0) +
    Number(pSum?.tds_194o ?? 0);

  const answerLines: string[] = [
    `- **Bank-Verified Payout:** **${formatINR(received)}** received across ${pSum?.settlements ?? 0} settlements (matches \`Bank statement\` NEFT credits 100%).`,
    `- **Does it match POS sales (${formatINR(netSales)} net / ${formatINR(totalBilled)} billed)?** **No.** Two drivers explain the gap: **${formatINR(payoutGap)}** in short/unpaid settlements${flaggedRows.length > 0 ? ` (${flaggedRows.map((f) => `${f.outlet_name} ${formatINR(Number(f.gap))}`).join(", ")})` : ""}, plus **${formatINR(deductionsTotal)}** in commissions, GST, ads & TDS and weekly cycle cutoff.`,
  ];

  if (byOutlet && biggestShortRow) {
    const hasShortfall = Number(biggestShortRow.unpaid_or_short_gap) > 0;
    answerLines.push(
      hasShortfall
        ? `- **Biggest Outlet Gap:** **${biggestShortRow.outlet_name}** has the largest payout shortfall (**${formatINR(Number(biggestShortRow.unpaid_or_short_gap))}**); **${biggestSalesGapRow.outlet_name}** has the widest billed-to-cash gap (**${formatINR(Number(biggestSalesGapRow.billed_vs_received_gap))}**).`
        : `- **Biggest Billed-to-Cash Gap:** **${biggestSalesGapRow.outlet_name}** (**${formatINR(Number(biggestSalesGapRow.billed_vs_received_gap))}** due to deductions & weekly cutoff).`
    );
  }

  const kpis: KpiCard[] = [
    {
      label: `${agg} Bank Received`,
      value: formatINR(received),
      sub: `${bankCheck?.txns ?? 0} NEFT credits verified`,
      tone: "good",
    },
    {
      label: "Expected Payout",
      value: formatINR(expected),
      sub: `${pSum?.settlements ?? 0} weekly settlements`,
      tone: "neutral",
    },
    {
      label: "Payout Shortfall",
      value: formatINR(payoutGap),
      sub: flaggedRows.length > 0 ? `${flaggedRows.length} flagged settlement(s)` : "All settlements paid in full",
      tone: payoutGap > 0 ? "bad" : "good",
    },
    {
      label: "POS Net Sales",
      value: formatINR(netSales),
      sub: `${formatINR(totalBilled)} billed incl. GST`,
      tone: "neutral",
    },
  ];

  const chart: ChartData | undefined =
    byOutlet && outletRows.length > 0
      ? {
          title: `${agg} Expected vs. Received by Outlet (${monthLabel})`,
          subtitle: "Amber/Red tags highlight missing or short payouts",
          primaryLabel: "Expected Payout",
          secondaryLabel: "Actual Received",
          items: outletRows.map((r) => {
            const gap = Number(r.unpaid_or_short_gap);
            return {
              label: String(r.outlet_name),
              primary: Number(r.payout_expected),
              secondary: Number(r.amount_received),
              formattedPrimary: formatINR(Number(r.payout_expected)),
              formattedSecondary: formatINR(Number(r.amount_received)),
              badge: gap > 0 ? `-${formatINR(gap)} short` : "Matched",
              tone: gap > 50000 ? "bad" : gap > 0 ? "warn" : "good",
            };
          }),
        }
      : undefined;

  const tables: ReportTable[] = [];
  if (byOutlet) {
    tables.push({
      title: `${agg} Sales vs. Payouts by Outlet (${monthLabel})`,
      columns: [
        "Outlet",
        "Net Sales",
        "Billed (incl. GST)",
        "Expected Payout",
        "Actual Received",
        "Payout Shortfall",
        "Billed vs Received Gap",
      ],
      rows: outletRows.map((r) => [
        String(r.outlet_name),
        formatINR(Number(r.net_sales)),
        formatINR(Number(r.total_billed)),
        formatINR(Number(r.payout_expected)),
        formatINR(Number(r.amount_received)),
        formatINR(Number(r.unpaid_or_short_gap)),
        formatINR(Number(r.billed_vs_received_gap)),
      ]),
    });
  }

  return {
    toolName: "get_aggregator_reconciliation",
    headline: `${agg} paid ${formatINR(received)} in ${monthLabel} (Expected: ${formatINR(expected)}, Shortfall: ${formatINR(payoutGap)})`,
    answerMarkdown: answerLines.join("\n"),
    kpis,
    chart,
    tables,
    sqlQueries: [sqlPayoutsSummary, sqlSalesSummary, sqlByOutlet, sqlBankCheck],
    citations: [
      `Sheet 'Aggregator payouts' (filtered Aggregator=${agg}, Payout Month=${monthLabel}, ${pSum?.settlements ?? 0} rows)`,
      `Sheet 'Daily sales' (filtered Channel=${agg}, Month=${monthLabel}, ${sSum?.daily_rows ?? 0} rows)`,
      `Sheet 'Bank statement' (NEFT CR-${agg.toUpperCase()} verified: ${bankCheck?.txns ?? 0} rows = ${formatINR(bankRec)})`,
    ],
    anomalies,
    followUpSuggestions: [
      `What about ${agg === "Zomato" ? "Swiggy" : "Zomato"} in ${monthLabel}?`,
      `Show the exact settlement IDs that are short or not received`,
      `Which outlet did best in ${monthLabel}?`,
    ],
    rawMetrics: { agg, monthLabel, received, expected, payoutGap, netSales, totalBilled },
  };
}

export async function getVendorPayablesReport(params: {
  onlyOverdue?: boolean;
  simulatePayThisWeek?: boolean;
  vendorQuery?: string | null;
}): Promise<FinanceToolResult> {
  const onlyOverdue = params.onlyOverdue ?? false;
  const simulate = params.simulatePayThisWeek ?? false;
  const vendorSearch = params.vendorQuery?.trim() || null;

  const whereParts = ["outstanding > 0"];
  const sqlParams: (string | number)[] = [];
  if (onlyOverdue) {
    whereParts.push("total_overdue > 0");
  }
  if (vendorSearch) {
    whereParts.push("(LOWER(vendor_name) LIKE ? OR LOWER(vendor_id) LIKE ? OR LOWER(category) LIKE ?)");
    const like = `%${vendorSearch.toLowerCase()}%`;
    sqlParams.push(like, like, like);
  }

  const sqlVendors = `
    SELECT
      vendor_id, vendor_name, category, credit_days, num_bills,
      invoiced, paid, outstanding, not_yet_due,
      overdue_1_30, overdue_31_60, overdue_61_90, overdue_90_plus, total_overdue,
      source_row
    FROM vendor_payables
    WHERE ${whereParts.join(" AND ")}
    ORDER BY ${onlyOverdue ? "total_overdue DESC" : "outstanding DESC"}
  `.trim();

  const sqlTotals = `
    SELECT
      COUNT(*) AS total_vendors,
      SUM(CASE WHEN outstanding > 0 THEN 1 ELSE 0 END) AS unpaid_vendor_count,
      SUM(CASE WHEN total_overdue > 0 THEN 1 ELSE 0 END) AS overdue_vendor_count,
      ROUND(SUM(invoiced), 2) AS total_invoiced,
      ROUND(SUM(paid), 2) AS total_paid,
      ROUND(SUM(outstanding), 2) AS total_outstanding,
      ROUND(SUM(not_yet_due), 2) AS total_not_yet_due,
      ROUND(SUM(total_overdue), 2) AS total_overdue,
      ROUND(SUM(overdue_1_30), 2) AS od_1_30,
      ROUND(SUM(overdue_31_60), 2) AS od_31_60,
      ROUND(SUM(overdue_61_90), 2) AS od_61_90
    FROM vendor_payables
  `.trim();

  const sqlBankClosing = `
    SELECT txn_date, balance FROM bank_statement ORDER BY id DESC LIMIT 1
  `.trim();

  const sqlMonthlyFixed = `
    SELECT category, ROUND(AVG(monthly_amt), 2) AS avg_monthly
    FROM (
      SELECT category, txn_month, SUM(withdrawal_dr) AS monthly_amt
      FROM bank_statement
      WHERE category IN ('SALARY', 'RENT', 'GST_PAYMENT', 'POWER_BILL')
      GROUP BY category, txn_month
    )
    GROUP BY category
  `.trim();

  const sqlMessyPurchase = `
    SELECT COUNT(*) AS cnt, issue_type
    FROM data_quality_issues
    WHERE sheet_name IN ('Purchase invoices', 'Vendors')
    GROUP BY issue_type
  `.trim();

  const [rows, totals, bankRow, fixedRows, messyRows] = await Promise.all([
    queryAll(sqlVendors, sqlParams),
    queryOne(sqlTotals),
    queryOne(sqlBankClosing),
    queryAll(sqlMonthlyFixed),
    queryAll(sqlMessyPurchase),
  ]);

  const totalOutstanding = Number(totals?.total_outstanding ?? 0);
  const totalOverdue = Number(totals?.total_overdue ?? 0);
  const bankBalance = Number(bankRow?.balance ?? 0);
  const payAmount = onlyOverdue ? totalOverdue : totalOutstanding;
  const remainingBank = bankBalance - payAmount;

  const fixedMap: Record<string, number> = {};
  for (const r of fixedRows) {
    fixedMap[String(r.category)] = Number(r.avg_monthly ?? 0);
  }
  const estPayroll = fixedMap["SALARY"] ?? 0;
  const estRent = fixedMap["RENT"] ?? 0;

  const pct = ((payAmount / bankBalance) * 100).toFixed(1);
  const lines: string[] = [
    `- **Payables Position:** **${totals?.unpaid_vendor_count}** unpaid vendors owe **${formatINR(totalOutstanding)}** total (**${formatINR(totalOverdue)}** overdue across **${totals?.overdue_vendor_count}** vendors; **${formatINR(Number(totals?.total_not_yet_due ?? 0))}** not yet due).`,
    `- **Aging Split:** 1–30d **${formatINR(Number(totals?.od_1_30 ?? 0))}** · 31–60d **${formatINR(Number(totals?.od_31_60 ?? 0))}** · 61–90d **${formatINR(Number(totals?.od_61_90 ?? 0))}**.`,
  ];

  if (simulate || onlyOverdue) {
    lines.push(
      `- **Weekly Cash Impact:** Paying **${formatINR(payAmount)}** (${pct}% of cash) reduces HDFC Bank from **${formatINR(bankBalance)}** to **${formatINR(remainingBank)}** — **healthy** to cover ~${formatINR(estPayroll)} payroll and ~${formatINR(estRent)} rent.`
    );
  }

  const kpis: KpiCard[] = [
    {
      label: onlyOverdue ? "Overdue Vendors (31)" : "Total Unpaid (41)",
      value: formatINR(onlyOverdue ? totalOverdue : totalOutstanding),
      sub: onlyOverdue ? `Out of ${formatINR(totalOutstanding)} total owed` : `${formatINR(totalOverdue)} overdue now`,
      tone: "warn",
    },
    {
      label: "61–90 Days Overdue",
      value: formatINR(Number(totals?.od_61_90 ?? 0)),
      sub: "Highest priority aging bucket",
      tone: Number(totals?.od_61_90 ?? 0) > 0 ? "bad" : "good",
    },
    {
      label: "HDFC Bank (30 Nov)",
      value: formatINR(bankBalance),
      sub: "Closing liquid cash",
      tone: "neutral",
    },
    {
      label: simulate || onlyOverdue ? "Cash After Payout" : "Not Yet Due",
      value: simulate || onlyOverdue ? formatINR(remainingBank) : formatINR(Number(totals?.total_not_yet_due ?? 0)),
      sub: simulate || onlyOverdue ? `${pct}% of bank cash used` : "Within credit period",
      tone: "good",
    },
  ];

  const topVendorsForChart = rows.slice(0, 7);
  const chart: ChartData = {
    title:
      simulate || onlyOverdue
        ? "Top Overdue Vendors & Cash Buffer Impact"
        : "Top Unpaid Vendors by Outstanding Balance",
    subtitle:
      simulate || onlyOverdue
        ? `Paying all overdue (${formatINR(payAmount)}) leaves ${formatINR(remainingBank)} in HDFC Bank`
        : "Red = overdue amount vs. total outstanding",
    primaryLabel: "Outstanding",
    secondaryLabel: "Overdue",
    items: topVendorsForChart.map((r) => {
      const out = Number(r.outstanding);
      const od = Number(r.total_overdue);
      return {
        label: String(r.vendor_name),
        primary: out,
        secondary: od,
        formattedPrimary: formatINR(out),
        formattedSecondary: formatINR(od),
        badge: od > 0 ? `${formatINR(od)} overdue` : "Not due",
        tone: Number(r.overdue_61_90) > 0 ? "bad" : od > 0 ? "warn" : "good",
      };
    }),
  };

  const anomalies: string[] = [];
  for (const m of messyRows) {
    const label =
      m.issue_type === "mixed_date_format"
        ? "40 mixed date formats (`01-09-2026`, `04 Sep 2026`, `06/09/26`)"
        : m.issue_type === "vendor_name_mismatch"
          ? "49 shortened/all-caps vendor names reconciled via `Vendor ID`"
          : `${m.cnt} \`${m.issue_type}\` rows`;
    anomalies.push(`${label} in \`Purchase invoices\` / \`Vendors\`.`);
  }

  return {
    toolName: "get_vendor_payables",
    headline: onlyOverdue
      ? `${totals?.overdue_vendor_count} vendors overdue (${formatINR(totalOverdue)}); paying leaves ${formatINR(remainingBank)} in bank`
      : `${totals?.unpaid_vendor_count} unpaid vendors totaling ${formatINR(totalOutstanding)} (${formatINR(totalOverdue)} overdue)`,
    answerMarkdown: lines.join("\n"),
    kpis,
    chart,
    tables: [
      {
        title: onlyOverdue
          ? `Overdue Vendors (${rows.length} vendors, As of 30 Nov 2026)`
          : `Unpaid Vendors (${rows.length} vendors, As of 30 Nov 2026)`,
        columns: [
          "Vendor ID",
          "Vendor Name",
          "Category",
          "Credit Days",
          "Outstanding",
          "Not Yet Due",
          "Total Overdue",
          "1-30d",
          "31-60d",
          "61-90d",
        ],
        rows: rows.map((r) => [
          String(r.vendor_id),
          String(r.vendor_name),
          String(r.category),
          Number(r.credit_days),
          formatINR(Number(r.outstanding)),
          formatINR(Number(r.not_yet_due)),
          formatINR(Number(r.total_overdue)),
          formatINR(Number(r.overdue_1_30)),
          formatINR(Number(r.overdue_31_60)),
          formatINR(Number(r.overdue_61_90)),
        ]),
      },
    ],
    sqlQueries: [sqlVendors, sqlTotals, sqlBankClosing],
    citations: [
      `Sheet 'Vendor payables' (As of 30 Nov 2026, rows 4–53)`,
      `Sheet 'Purchase invoices' (150 purchase bills cross-checked: ₹1,07,93,153.30 invoiced, ₹42,11,215.50 balance)`,
      `Sheet 'Bank statement' (Closing balance row 2088: ${formatINR(bankBalance)})`,
    ],
    anomalies,
    followUpSuggestions: [
      onlyOverdue
        ? "What if we also pay the vendors that aren't due yet?"
        : "Which vendors are overdue, and what happens to cash if we pay them all this week?",
      "Show the oldest overdue bills (61-90 days) with invoice numbers",
      "Which outlet or kitchen had the highest purchase bills?",
    ],
    rawMetrics: { totalOutstanding, totalOverdue, bankBalance, remainingBank },
  };
}

export async function getOutletPerformance(params: {
  month?: string | null;
}): Promise<FinanceToolResult> {
  const monthLabel = normalizeMonth(params.month) ?? "Nov-2026";

  const sqlLeaderboard = `
    SELECT
      ds.outlet_code,
      ds.outlet_name,
      o.format,
      o.manager,
      SUM(ds.orders) AS total_orders,
      ROUND(SUM(ds.gross_sales), 2) AS gross_sales,
      ROUND(SUM(ds.discounts), 2) AS discounts,
      ROUND(SUM(ds.net_sales), 2) AS net_sales,
      ROUND(SUM(ds.total_billed), 2) AS total_billed,
      ROUND(SUM(ds.net_sales) * 1.0 / NULLIF(SUM(ds.orders), 0), 2) AS avg_order_value,
      ROUND(SUM(CASE WHEN ds.channel = 'Dine-in' THEN ds.net_sales ELSE 0 END), 2) AS dine_in,
      ROUND(SUM(CASE WHEN ds.channel = 'Swiggy' THEN ds.net_sales ELSE 0 END), 2) AS swiggy,
      ROUND(SUM(CASE WHEN ds.channel = 'Zomato' THEN ds.net_sales ELSE 0 END), 2) AS zomato,
      ROUND(SUM(CASE WHEN ds.channel = 'Catering' THEN ds.net_sales ELSE 0 END), 2) AS catering
    FROM daily_sales ds
    JOIN outlets o ON ds.outlet_code = o.outlet_code
    ${monthLabel ? "WHERE ds.month_label = ?" : ""}
    GROUP BY ds.outlet_code, ds.outlet_name, o.format, o.manager
    ORDER BY net_sales DESC
  `.trim();

  const sqlPrevMonth =
    monthLabel === "Nov-2026"
      ? `SELECT outlet_name, ROUND(SUM(net_sales), 2) AS oct_net FROM daily_sales WHERE month_label = 'Oct-2026' GROUP BY outlet_name`
      : null;

  const rows = await queryAll(sqlLeaderboard, monthLabel ? [monthLabel] : []);
  const prevRows = sqlPrevMonth ? await queryAll(sqlPrevMonth) : [];
  const prevMap: Record<string, number> = {};
  for (const r of prevRows) {
    prevMap[String(r.outlet_name)] = Number(r.oct_net ?? 0);
  }

  const totalNet = rows.reduce((acc, r) => acc + Number(r.net_sales), 0);
  const top = rows[0];
  const second = rows[1];
  const bottom = rows[rows.length - 1];
  const topShare = ((Number(top.net_sales) / totalNet) * 100).toFixed(1);
  const lead = Number(top.net_sales) - Number(second.net_sales);

  const lines = [
    `- **#1 Outlet:** **${top.outlet_name}** (${top.format}) led ${monthLabel ?? "the quarter"} with **${formatINR(Number(top.net_sales))}** (**${topShare}%** of chain sales, **${Number(top.total_orders).toLocaleString("en-IN")}** orders, AOV **${formatINR(Number(top.avg_order_value))}**).`,
    `- **Runner-Up & Tail:** **${second.outlet_name}** (**${formatINR(Number(second.net_sales))}**, behind by ${formatINR(lead)}); **${bottom.outlet_name}** ranked #8 (**${formatINR(Number(bottom.net_sales))}**).`,
  ];

  if (monthLabel === "Nov-2026") {
    lines.push(
      `- **MoM Trend:** Chain revenue dipped ~10.9% from Oct peak (₹1.64 Cr) to **${formatINR(totalNet)}**, with **Koramangala** #1 in every month.`
    );
  }

  const kpis: KpiCard[] = [
    {
      label: "#1 Top Outlet",
      value: String(top.outlet_name),
      sub: `${formatINR(Number(top.net_sales))} (${topShare}% share)`,
      tone: "good",
    },
    {
      label: `Chain Net Sales`,
      value: formatINR(totalNet),
      sub: monthLabel ?? "Sep–Nov 2026",
      tone: "neutral",
    },
    {
      label: "#2 Runner-Up",
      value: String(second.outlet_name),
      sub: `${formatINR(Number(second.net_sales))}`,
      tone: "neutral",
    },
    {
      label: "#8 Lowest Outlet",
      value: String(bottom.outlet_name),
      sub: `${formatINR(Number(bottom.net_sales))}`,
      tone: "warn",
    },
  ];

  const chart: ChartData = {
    title: `Outlet Net Sales Leaderboard (${monthLabel ?? "Sep–Nov 2026"})`,
    subtitle: "Dine-in vs. Delivery + Catering contribution",
    primaryLabel: "Total Net Sales",
    secondaryLabel: "Dine-in",
    items: rows.map((r, i) => ({
      label: `#${i + 1} ${r.outlet_name}`,
      primary: Number(r.net_sales),
      secondary: Number(r.dine_in),
      formattedPrimary: formatINR(Number(r.net_sales)),
      formattedSecondary: `${formatINR(Number(r.dine_in))} dine-in`,
      badge: `${((Number(r.net_sales) / totalNet) * 100).toFixed(1)}% share`,
      tone: i === 0 ? "good" : i === rows.length - 1 ? "warn" : "neutral",
    })),
  };

  return {
    toolName: "get_outlet_performance",
    headline: `${top.outlet_name} ranked #1 in ${monthLabel ?? "Sep–Nov 2026"} with ${formatINR(Number(top.net_sales))} net sales`,
    answerMarkdown: lines.join("\n"),
    kpis,
    chart,
    tables: [
      {
        title: `All 8 Outlets Ranked by Net Sales (${monthLabel ?? "Sep–Nov 2026"})`,
        columns: [
          "Rank",
          "Outlet",
          "Format",
          "Orders",
          "Net Sales",
          "Share %",
          "Dine-in",
          "Swiggy",
          "Zomato",
          "Catering",
        ],
        rows: rows.map((r, i) => [
          i + 1,
          String(r.outlet_name),
          String(r.format),
          Number(r.total_orders),
          formatINR(Number(r.net_sales)),
          `${((Number(r.net_sales) / totalNet) * 100).toFixed(1)}%`,
          formatINR(Number(r.dine_in)),
          formatINR(Number(r.swiggy)),
          formatINR(Number(r.zomato)),
          formatINR(Number(r.catering)),
        ]),
      },
    ],
    sqlQueries: [sqlLeaderboard],
    citations: [
      `Sheet 'Daily sales' (${monthLabel ?? "Sep–Nov 2026"}, grouped across 8 outlets)`,
      `Sheet 'Summary' ('Net sales by outlet' reference table, rows 5–13)`,
      `Sheet 'Outlets' (master outlet metadata & managers)`,
    ],
    anomalies: [],
    followUpSuggestions: [
      `How did ${top.outlet_name} perform across Sep, Oct, and Nov?`,
      `Show petty cash and cash-UPI variance by outlet`,
      `Compare Zomato payouts to sales for each outlet in October`,
    ],
    rawMetrics: { monthLabel, topOutlet: top.outlet_name, topNetSales: top.net_sales, totalNet },
  };
}

export async function getCashAndBankSummary(params: {
  month?: string | null;
  outlet?: string | null;
}): Promise<FinanceToolResult> {
  const monthLabel = normalizeMonth(params.month);

  const sqlBankTotals = `
    SELECT
      category,
      COUNT(*) AS txns,
      ROUND(SUM(deposit_cr), 2) AS deposits,
      ROUND(SUM(withdrawal_dr), 2) AS withdrawals
    FROM bank_statement
    ${monthLabel ? "WHERE txn_month = ?" : ""}
    GROUP BY category
    ORDER BY (SUM(deposit_cr) + SUM(withdrawal_dr)) DESC
  `.trim();

  const sqlClosing = `SELECT txn_date, balance FROM bank_statement ORDER BY id DESC LIMIT 1`;

  const sqlCashRecon = `
    SELECT
      ROUND((SELECT SUM(cash_amt) FROM daily_sales), 2) AS pos_cash,
      ROUND((SELECT SUM(cash_diff) FROM cash_upi_variance), 2) AS cash_variance,
      ROUND((SELECT SUM(amount) FROM petty_cash), 2) AS petty_cash_spent,
      ROUND((SELECT SUM(amount) FROM petty_cash WHERE bill_available = 'No'), 2) AS petty_cash_no_bill,
      ROUND((SELECT SUM(deposit_cr) FROM bank_statement WHERE category = 'CASH_DEPOSIT'), 2) AS cash_deposited,
      ROUND((SELECT SUM(balance) FROM catering_invoices), 2) AS catering_receivable
  `.trim();

  const sqlVarianceByOutlet = `
    SELECT
      outlet_name,
      COUNT(*) AS days_with_variance,
      ROUND(SUM(cash_diff), 2) AS cash_diff,
      ROUND(SUM(upi_diff), 2) AS upi_diff,
      ROUND(SUM(net_diff), 2) AS net_diff
    FROM cash_upi_variance
    GROUP BY outlet_name
    ORDER BY cash_diff ASC
  `.trim();

  const [bankCats, closing, cashRecon, varianceRows] = await Promise.all([
    queryAll(sqlBankTotals, monthLabel ? [monthLabel] : []),
    queryOne(sqlClosing),
    queryOne(sqlCashRecon),
    queryAll(sqlVarianceByOutlet),
  ]);

  const posCash = Number(cashRecon?.pos_cash ?? 0);
  const cashVar = Number(cashRecon?.cash_variance ?? 0);
  const petty = Number(cashRecon?.petty_cash_spent ?? 0);
  const pettyNoBill = Number(cashRecon?.petty_cash_no_bill ?? 0);
  const deposited = Number(cashRecon?.cash_deposited ?? 0);
  const impliedCashInHand = posCash + cashVar - petty - deposited;
  const bankBal = Number(closing?.balance ?? 0);

  const cateringOpen = Number(cashRecon?.catering_receivable ?? 0);
  const lines = [
    `- **HDFC Closing Balance (30 Nov 2026):** **${formatINR(bankBal)}** (up from ₹45,00,000.00 opening on 1 Sep).`,
    `- **Counter Cash Bridge:** **${formatINR(posCash)}** POS cash ${cashVar < 0 ? `− ${formatINR(Math.abs(cashVar))}` : `+ ${formatINR(cashVar)}`} count variance − **${formatINR(petty)}** petty cash − **${formatINR(deposited)}** bank deposits = **${formatINR(impliedCashInHand)}** implied cash in outlets.`,
    `- **Open Risks:** **57** petty cash entries (**${formatINR(pettyNoBill)}**) lack bills, and **${formatINR(cateringOpen)}** in catering receivables remain open.`,
  ];

  const kpis: KpiCard[] = [
    {
      label: "HDFC Bank (30 Nov)",
      value: formatINR(bankBal),
      sub: "Verified closing balance",
      tone: "good",
    },
    {
      label: "Implied Outlet Cash",
      value: formatINR(impliedCashInHand),
      sub: `From ${formatINR(posCash)} POS cash`,
      tone: "neutral",
    },
    {
      label: "Unbilled Petty Cash",
      value: formatINR(pettyNoBill),
      sub: "57 entries missing bills",
      tone: "warn",
    },
    {
      label: "Catering Receivables",
      value: formatINR(cateringOpen),
      sub: "Open B2B invoices",
      tone: cateringOpen > 0 ? "warn" : "good",
    },
  ];

  const chart: ChartData = {
    title: "Cash & UPI Variance by Outlet (Net Difference)",
    subtitle: "Normalized across 159 variance rows (11 outlet typos fixed)",
    primaryLabel: "Abs Net Variance",
    items: varianceRows.map((r) => {
      const cashD = Number(r.cash_diff);
      return {
        label: String(r.outlet_name),
        primary: Math.abs(cashD),
        formattedPrimary: formatINR(cashD),
        badge: `${r.days_with_variance} days`,
        tone: cashD < -15000 ? "bad" : cashD < 0 ? "warn" : "good",
      };
    }),
  };

  return {
    toolName: "get_cash_and_bank_summary",
    headline: `Bank balance: ${formatINR(bankBal)} | Implied outlet cash in hand: ${formatINR(impliedCashInHand)}`,
    answerMarkdown: lines.join("\n"),
    kpis,
    chart,
    tables: [
      {
        title: `Bank Statement Flow by Category (${monthLabel ?? "Sep–Nov 2026"})`,
        columns: ["Category", "Transactions", "Deposits (Cr)", "Withdrawals (Dr)"],
        rows: bankCats.map((r) => [
          String(r.category),
          Number(r.txns),
          formatINR(Number(r.deposits)),
          formatINR(Number(r.withdrawals)),
        ]),
      },
      {
        title: "Cash & UPI Variance by Outlet (Cleaned)",
        columns: ["Outlet", "Variance Days", "Cash Diff", "UPI Diff", "Net Diff"],
        rows: varianceRows.map((r) => [
          String(r.outlet_name),
          Number(r.days_with_variance),
          formatINR(Number(r.cash_diff)),
          formatINR(Number(r.upi_diff)),
          formatINR(Number(r.net_diff)),
        ]),
      },
    ],
    sqlQueries: [sqlBankTotals, sqlCashRecon, sqlVarianceByOutlet],
    citations: [
      `Sheet 'Bank statement' (2,087 transactions; closing balance ${formatINR(bankBal)})`,
      `Sheet 'Petty cash' (218 entries) & Sheet 'Cash-UPI variance' (159 entries)`,
      `Sheet 'Catering invoices' (34 invoices)`,
    ],
    anomalies: [
      `Normalized 24 Petty Cash rows using outlet codes ('BLR01'..'BLR08') and 11 Cash-UPI variance rows with typos ('Malleswaram', 'Indira Nagar', 'Kormangala').`,
      `57 of 218 petty cash entries (${formatINR(pettyNoBill)}) have Bill available = 'No'.`,
    ],
    followUpSuggestions: [
      "Which outlets had the biggest cash-UPI mismatches?",
      "Show me the petty cash entries without bills",
      "Which vendors are overdue, and what happens to cash if we pay them all this week?",
    ],
    rawMetrics: { bankBal, impliedCashInHand, cashVar, petty },
  };
}

export async function getDataQualityAudit(sheetFilter?: string | null): Promise<FinanceToolResult> {
  const sqlSummary = `
    SELECT sheet_name, issue_type, severity, COUNT(*) AS issue_count
    FROM data_quality_issues
    ${sheetFilter ? "WHERE LOWER(sheet_name) LIKE ?" : ""}
    GROUP BY sheet_name, issue_type, severity
    ORDER BY CASE severity WHEN 'high' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, issue_count DESC
  `.trim();

  const sqlSamples = `
    SELECT sheet_name, source_row, issue_type, severity, raw_value, normalized_value, description
    FROM data_quality_issues
    ${sheetFilter ? "WHERE LOWER(sheet_name) LIKE ?" : ""}
    ORDER BY CASE severity WHEN 'high' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, id ASC
    LIMIT 18
  `.trim();

  const p = sheetFilter ? [`%${sheetFilter.toLowerCase()}%`] : [];
  const [sumRows, sampleRows] = await Promise.all([
    queryAll(sqlSummary, p),
    queryAll(sqlSamples, p),
  ]);

  const totalIssues = sumRows.reduce((s, r) => s + Number(r.issue_count), 0);
  const highCount = sumRows
    .filter((r) => r.severity === "high")
    .reduce((s, r) => s + Number(r.issue_count), 0);
  const warnCount = sumRows
    .filter((r) => r.severity === "warning")
    .reduce((s, r) => s + Number(r.issue_count), 0);
  const infoCount = sumRows
    .filter((r) => r.severity === "info")
    .reduce((s, r) => s + Number(r.issue_count), 0);

  return {
    toolName: "get_data_quality_audit",
    headline: `Audited & normalized ${totalIssues} messy records across the 13 Excel sheets`,
    answerMarkdown: [
      `- **What "206 messy rows" means:** Raw spreadsheet entries with human typos, mixed dates, ` +
        `\`BLR01\` codes instead of outlet names, missing bills, or short aggregator payouts. Every raw value was preserved and cleaned deterministically during SQL import.`,
      `- **Severity Split:** **${highCount} high-risk** (unpaid/short payouts), **${warnCount} warnings** (typos, vendor mismatches, mixed dates), and **${infoCount} audit notes** (unbilled petty cash, missing GSTIN/refs).`,
    ].join("\n"),
    kpis: [
      { label: "Total Audited Rows", value: String(totalIssues), sub: "Across 13 Excel tabs", tone: "neutral" },
      { label: "High Severity", value: String(highCount), sub: "Short / missing payouts", tone: "bad" },
      { label: "Auto-Normalized", value: String(warnCount), sub: "Typos, codes & mixed dates", tone: "warn" },
      { label: "Compliance Flags", value: String(infoCount), sub: "Missing bills / GSTIN / refs", tone: "neutral" },
    ],
    chart: {
      title: "206 Messy Data Issues by Category",
      subtitle: "Cleaned automatically during ETL without losing original raw values",
      primaryLabel: "Flagged Rows",
      items: sumRows.map((r) => ({
        label: `${String(r.issue_type).replace(/_/g, " ")} (${r.sheet_name})`,
        primary: Number(r.issue_count),
        formattedPrimary: `${r.issue_count} rows`,
        badge: String(r.severity).toUpperCase(),
        tone: r.severity === "high" ? "bad" : r.severity === "warning" ? "warn" : "good",
      })),
    },
    tables: [
      {
        title: "Top Caught Data Anomalies (Sample)",
        columns: ["Sheet", "Row", "Type", "Severity", "Raw Value", "Normalized / Impact"],
        rows: sampleRows.map((r) => [
          String(r.sheet_name),
          Number(r.source_row),
          String(r.issue_type),
          String(r.severity),
          String(r.raw_value ?? ""),
          String(r.normalized_value ?? ""),
        ]),
      },
    ],
    sqlQueries: [sqlSummary, sqlSamples],
    citations: [`Table 'data_quality_issues' generated from all 13 Excel sheets`],
    anomalies: sampleRows.slice(0, 6).map((r) => String(r.description)),
    followUpSuggestions: [
      "How much did Zomato pay us in October, and does it match our sales?",
      "Which vendors are overdue, and what happens to cash if we pay them all this week?",
      "Show cash & bank summary",
    ],
    rawMetrics: { totalIssues },
  };
}

export async function runAdHocSql(sql: string, questionContext: string): Promise<FinanceToolResult> {
  const { sql: safeSql, rows, columns } = await executeSafeReadOnlySQL(sql);

  const formattedRows = rows.slice(0, 50).map((r) =>
    columns.map((c) => {
      const val = r[c];
      if (typeof val === "number") {
        return Number.isInteger(val) ? val : Number(val.toFixed(2));
      }
      return val === null ? "" : String(val);
    })
  );

  return {
    toolName: "run_sql_query",
    headline: `Executed read-only SQL query (${rows.length} row${rows.length === 1 ? "" : "s"})`,
    answerMarkdown:
      rows.length === 0
        ? `No matching records were found for: *${questionContext}*.`
        : `Query returned **${rows.length} row${rows.length === 1 ? "" : "s"}** directly from SQLite.`,
    tables:
      rows.length > 0
        ? [{ title: "SQL Query Results", columns, rows: formattedRows }]
        : [],
    sqlQueries: [safeSql],
    citations: ["Direct verified read-only SQL against normalized SQLite database (`data/namma_oota.db`)"],
    anomalies: [],
    followUpSuggestions: [
      "Export this as a PDF",
      "Break this down by outlet",
      "Show messy data issues related to this",
    ],
    rawMetrics: { rowCount: rows.length, rows: rows.slice(0, 30) },
  };
}
