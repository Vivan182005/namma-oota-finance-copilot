import { NextResponse } from "next/server";
import { queryAll, queryOne } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [counts, pulse, qualitySummary, qualitySamples] = await Promise.all([
      queryOne(`
        SELECT
          (SELECT COUNT(*) FROM outlets) AS outlets,
          (SELECT COUNT(*) FROM daily_sales) AS daily_sales,
          (SELECT COUNT(*) FROM aggregator_payouts) AS aggregator_payouts,
          (SELECT COUNT(*) FROM purchase_invoices) AS purchase_invoices,
          (SELECT COUNT(*) FROM vendor_payables) AS vendor_payables,
          (SELECT COUNT(*) FROM bank_statement) AS bank_statement,
          (SELECT COUNT(*) FROM data_quality_issues) AS data_quality_issues
      `),
      queryOne(`
        SELECT
          ROUND((SELECT SUM(net_sales) FROM daily_sales), 2) AS total_net_sales,
          ROUND((SELECT balance FROM bank_statement ORDER BY id DESC LIMIT 1), 2) AS bank_balance,
          ROUND((SELECT SUM(total_overdue) FROM vendor_payables WHERE total_overdue > 0), 2) AS overdue_total,
          (SELECT COUNT(*) FROM vendor_payables WHERE total_overdue > 0) AS overdue_vendors,
          ROUND((SELECT SUM(payout_expected - amount_received) FROM aggregator_payouts WHERE status IN ('Short received', 'Not received')), 2) AS payout_shortfall
      `),
      queryAll(`
        SELECT sheet_name, issue_type, severity, COUNT(*) AS count
        FROM data_quality_issues
        GROUP BY sheet_name, issue_type, severity
        ORDER BY CASE severity WHEN 'high' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, count DESC
      `),
      queryAll(`
        SELECT sheet_name, source_row, issue_type, severity, raw_value, normalized_value, description
        FROM data_quality_issues
        ORDER BY CASE severity WHEN 'high' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, id ASC
        LIMIT 60
      `),
    ]);

    return NextResponse.json({
      status: "ok",
      database: "sqlite (data/namma_oota.db)",
      counts,
      pulse,
      dataQuality: {
        summary: qualitySummary,
        samples: qualitySamples,
      },
      capabilities: {
        gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
        openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
        telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { status: "error", error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
