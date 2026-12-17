import Link from "next/link";
import { notFound } from "next/navigation";
import {
  InteractiveChart,
  InteractiveTable,
  KpiStrip,
} from "@/components/FinanceVisuals";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { getOrRehydrateReport } from "@/lib/reports";

export const dynamic = "force-dynamic";

export default async function SharedReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const report = await getOrRehydrateReport(id);
  if (!report) {
    notFound();
  }

  return (
    <div className="min-h-screen bg-slate-100/70">
      <header className="border-b border-slate-800 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div>
            <Link
              href="/"
              className="text-xs font-semibold text-emerald-400 hover:underline"
            >
              ← Back to Finance Copilot
            </Link>
            <h1 className="mt-1 text-lg font-bold tracking-tight sm:text-xl">
              Namma Oota Kitchens — Executive Finance Brief
            </h1>
            <p className="text-[11px] text-slate-400">
              Generated{" "}
              {new Date(report.createdAt).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              IST · Verified SQL Ledger ({report.engineMode})
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`/api/reports/${report.reportId}/pdf`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-sm hover:bg-emerald-400"
            >
              Download PDF
            </a>
            <a
              href={`/api/reports/${report.reportId}/docx`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-slate-800"
            >
              Download Word (.docx)
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <section className="space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="rounded-xl bg-slate-50 px-4 py-3">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
              Question Asked
            </span>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">
              {report.question}
            </p>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm font-bold text-emerald-950">
            {report.result.headline}
          </div>

          {report.result.kpis && report.result.kpis.length > 0 && (
            <KpiStrip kpis={report.result.kpis} />
          )}

          <div className="rounded-xl bg-slate-50/70 px-4 py-3">
            <MarkdownBlock text={report.result.answerMarkdown} />
          </div>

          {report.result.chart && <InteractiveChart chart={report.result.chart} />}

          {report.result.tables.map((t, idx) => (
            <InteractiveTable key={idx} table={t} />
          ))}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Data Lineage & Sources
              </h3>
              <ul className="mt-2 space-y-1 text-xs text-slate-700">
                {report.result.citations.map((c, i) => (
                  <li key={i}>• {c}</li>
                ))}
              </ul>
            </div>

            {report.result.anomalies.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-800">
                  Messy Data Warnings
                </h3>
                <div className="mt-2 space-y-1 text-xs text-amber-950">
                  {report.result.anomalies.map((a, i) => (
                    <div key={i} className="flex gap-2">
                      <span>•</span>
                      <MarkdownBlock text={a} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <details className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-slate-700">
              View Executed SQL Queries ({report.result.sqlQueries.length})
            </summary>
            <div className="mt-3 space-y-3">
              {report.result.sqlQueries.map((sql, i) => (
                <pre
                  key={i}
                  className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-emerald-300"
                >
                  {sql}
                </pre>
              ))}
            </div>
          </details>
        </section>
      </main>
    </div>
  );
}
