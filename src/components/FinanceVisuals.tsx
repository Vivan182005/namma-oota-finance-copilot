"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type { ChartData, KpiCard, ReportTable } from "@/lib/finance-tools";

function toneClasses(tone?: KpiCard["tone"]) {
  switch (tone) {
    case "good":
      return {
        card: "border-emerald-200/90 bg-emerald-50/50",
        label: "text-emerald-800/80",
        val: "text-emerald-950",
        dot: "bg-emerald-500",
      };
    case "warn":
      return {
        card: "border-amber-200/90 bg-amber-50/60",
        label: "text-amber-900/80",
        val: "text-amber-950",
        dot: "bg-amber-500",
      };
    case "bad":
      return {
        card: "border-rose-200/90 bg-rose-50/60",
        label: "text-rose-800/80",
        val: "text-rose-950",
        dot: "bg-rose-500",
      };
    default:
      return {
        card: "border-slate-200 bg-slate-50/70",
        label: "text-slate-500",
        val: "text-slate-900",
        dot: "bg-slate-400",
      };
  }
}

export function KpiStrip({ kpis }: { kpis: KpiCard[] }) {
  if (!kpis.length) return null;
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      {kpis.map((k, idx) => {
        const cls = toneClasses(k.tone);
        return (
          <div
            key={idx}
            className={`rounded-xl border px-3.5 py-2.5 transition hover:shadow-xs ${cls.card}`}
          >
            <div className="flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${cls.dot}`} />
              <span className={`text-[11px] font-medium ${cls.label}`}>{k.label}</span>
            </div>
            <div className={`mt-1 text-sm font-bold tracking-tight sm:text-base ${cls.val}`}>
              {k.value}
            </div>
            {k.sub && (
              <div className="mt-0.5 truncate text-[10.5px] text-slate-500">{k.sub}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function InteractiveChart({
  chart,
  onDrillDown,
}: {
  chart: ChartData;
  onDrillDown?: (label: string) => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = useMemo(() => {
    const vals = chart.items.flatMap((i) => [i.primary, i.secondary ?? 0]);
    return Math.max(...vals, 1);
  }, [chart]);

  return (
    <div className="rounded-xl border border-slate-200/90 bg-gradient-to-b from-slate-50/70 to-white p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold tracking-tight text-slate-900">{chart.title}</h4>
          {chart.subtitle && (
            <p className="text-[11px] text-slate-500">{chart.subtitle}</p>
          )}
        </div>
        <div className="flex items-center gap-3 text-[10.5px] font-medium text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-slate-800" />
            {chart.primaryLabel}
          </span>
          {chart.secondaryLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-xs bg-emerald-500" />
              {chart.secondaryLabel}
            </span>
          )}
        </div>
      </div>

      <div className="space-y-2.5">
        {chart.items.map((item, idx) => {
          const pWidth = Math.max((item.primary / maxVal) * 100, 2);
          const sWidth =
            typeof item.secondary === "number"
              ? Math.max((item.secondary / maxVal) * 100, item.secondary > 0 ? 2 : 0)
              : null;
          const isHovered = hoveredIdx === idx;

          const badgeCls =
            item.tone === "bad"
              ? "bg-rose-100 text-rose-800 border-rose-200"
              : item.tone === "warn"
                ? "bg-amber-100 text-amber-800 border-amber-200"
                : item.tone === "good"
                  ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                  : "bg-slate-100 text-slate-700 border-slate-200";

          return (
            <div
              key={idx}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => onDrillDown?.(item.label)}
              className={`group rounded-lg px-2 py-1.5 transition ${
                onDrillDown ? "cursor-pointer hover:bg-slate-100/70" : ""
              } ${isHovered ? "bg-slate-100/70" : ""}`}
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-slate-800">{item.label}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-[11px] font-semibold text-slate-800">
                    {item.formattedPrimary}
                  </span>
                  {item.formattedSecondary && (
                    <span className="hidden font-mono text-[10.5px] text-emerald-700 sm:inline">
                      / {item.formattedSecondary}
                    </span>
                  )}
                  {item.badge && (
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeCls}`}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-slate-800 transition-all duration-500"
                    style={{ width: `${pWidth}%` }}
                  />
                </div>
                {sWidth !== null && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        item.tone === "bad"
                          ? "bg-rose-500"
                          : item.tone === "warn"
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                      }`}
                      style={{ width: `${sWidth}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function parseSortableValue(val: string | number): number | string {
  if (typeof val === "number") return val;
  const cleaned = val.replace(/[₹,%]/g, "").replace(/,/g, "").trim();
  if (/^-?\d+(\.\d+)?$/.test(cleaned)) return Number(cleaned);
  return val.toLowerCase();
}

export function InteractiveTable({
  table,
  reportUrl,
}: {
  table: ReportTable;
  reportUrl?: string;
}) {
  const [search, setSearch] = useState("");
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [expanded, setExpanded] = useState(false);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let rows = q
      ? table.rows.filter((r) => r.some((c) => String(c).toLowerCase().includes(q)))
      : [...table.rows];

    if (sortCol !== null) {
      rows.sort((a, b) => {
        const av = parseSortableValue(a[sortCol]);
        const bv = parseSortableValue(b[sortCol]);
        if (typeof av === "number" && typeof bv === "number") {
          return sortDir === "asc" ? av - bv : bv - av;
        }
        return sortDir === "asc"
          ? String(av).localeCompare(String(bv))
          : String(bv).localeCompare(String(av));
      });
    }
    return rows;
  }, [table.rows, search, sortCol, sortDir]);

  const limit = expanded ? 50 : 10;
  const visibleRows = filteredRows.slice(0, limit);

  function toggleSort(ci: number) {
    if (sortCol === ci) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(ci);
      setSortDir("desc");
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-800">{table.title}</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
            {filteredRows.length} rows
          </span>
        </div>
        {table.rows.length > 5 && (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter rows..."
              className="w-40 rounded-lg border border-slate-200 bg-slate-50 py-1 pr-2.5 pl-7 text-[11px] text-slate-700 outline-none focus:border-emerald-500 focus:bg-white"
            />
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
          <thead className="bg-slate-50/90 text-slate-600">
            <tr>
              {table.columns.map((c, ci) => (
                <th
                  key={ci}
                  onClick={() => toggleSort(ci)}
                  className="cursor-pointer select-none whitespace-nowrap px-3 py-2 text-[11px] font-semibold hover:bg-slate-100 hover:text-slate-900"
                >
                  <span className="inline-flex items-center gap-1">
                    {c}
                    <ArrowDownUp
                      className={`h-2.5 w-2.5 ${
                        sortCol === ci ? "text-emerald-600" : "text-slate-400"
                      }`}
                    />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {visibleRows.map((row, ri) => (
              <tr key={ri} className="transition hover:bg-emerald-50/30">
                {row.map((cell, ci) => {
                  const s = String(cell);
                  const colName = table.columns[ci]?.toLowerCase() ?? "";
                  const isAlertCol =
                    colName.includes("shortfall") ||
                    colName.includes("overdue") ||
                    colName.includes("61-90") ||
                    colName.includes("diff");
                  const numVal = parseSortableValue(cell);
                  const highlightBad =
                    (isAlertCol && typeof numVal === "number" && numVal > 0 && !colName.includes("diff")) ||
                    (colName.includes("diff") && typeof numVal === "number" && numVal < -5000) ||
                    s.toLowerCase() === "high";
                  return (
                    <td
                      key={ci}
                      className={`whitespace-nowrap px-3 py-2 text-[11.5px] ${
                        ci === 0 || ci === 1 ? "font-medium text-slate-900" : "text-slate-700"
                      } ${highlightBad ? "font-semibold text-rose-700" : ""}`}
                    >
                      {s}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {filteredRows.length > 10 && (
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-3.5 py-2 text-[11px] text-slate-500">
          <span>
            Showing {visibleRows.length} of {filteredRows.length} rows
          </span>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setExpanded((e) => !e)}
              className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-emerald-700"
            >
              {expanded ? (
                <>
                  Show less <ChevronUp className="h-3 w-3" />
                </>
              ) : (
                <>
                  Show more <ChevronDown className="h-3 w-3" />
                </>
              )}
            </button>
            {reportUrl && (
              <a
                href={reportUrl}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-emerald-700 hover:underline"
              >
                Full report →
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export interface DataQualitySummaryItem {
  sheet_name: string;
  issue_type: string;
  severity: string;
  count: number;
}

export interface DataQualitySampleItem {
  sheet_name: string;
  source_row: number;
  issue_type: string;
  severity: string;
  raw_value: string;
  normalized_value: string;
  description: string;
}

const ISSUE_FRIENDLY_META: Record<string, { title: string; meaning: string }> = {
  missing_petty_cash_bill: {
    title: "Unbilled Petty Cash",
    meaning: "Counter cash spent without a supporting receipt (`Bill available = No`).",
  },
  vendor_name_mismatch: {
    title: "Vendor Spelling Mismatches",
    meaning: "Invoices with abbreviated/ALL-CAPS vendor names matched cleanly via `Vendor ID`.",
  },
  mixed_date_format: {
    title: "Mixed Date Strings",
    meaning: "Text dates like `04 Sep 2026` or `06/09/26` parsed into ISO `YYYY-MM-DD`.",
  },
  outlet_code_instead_of_name: {
    title: "Codes (`BLR01..08`) Instead of Names",
    meaning: "Petty cash rows recorded as outlet codes mapped back to canonical outlet names.",
  },
  outlet_name_typo: {
    title: "Misspelled Outlet Names",
    meaning: "Typos like `Malleswaram`, `Indira Nagar`, and `Kormangala` fixed during SQL import.",
  },
  missing_gstin: {
    title: "Missing Vendor GSTIN",
    meaning: "Unregistered/small suppliers without GST numbers flagged for compliance review.",
  },
  missing_payment_ref: {
    title: "Missing Payment Reference",
    meaning: "Paid invoices missing a UTR / cheque reference string.",
  },
  payout_short_received: {
    title: "Short Aggregator Payouts",
    meaning: "Zomato/Swiggy settlements where bank credit was lower than expected payout.",
  },
  payout_not_received: {
    title: "Unpaid Aggregator Payouts",
    meaning: "Settlements past payout date with ₹0 received in bank.",
  },
};

export function DataQualityDrawer({
  open,
  onClose,
  totalIssues,
  summary,
  samples,
  onAskQuestion,
}: {
  open: boolean;
  onClose: () => void;
  totalIssues: number;
  summary: DataQualitySummaryItem[];
  samples: DataQualitySampleItem[];
  onAskQuestion: (q: string) => void;
}) {
  const [severityFilter, setSeverityFilter] = useState<"all" | "high" | "warning" | "info">("all");

  if (!open) return null;

  const filteredSummary =
    severityFilter === "all"
      ? summary
      : summary.filter((s) => s.severity === severityFilter);
  const filteredSamples =
    severityFilter === "all"
      ? samples
      : samples.filter((s) => s.severity === severityFilter);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-950 px-6 py-5 text-white">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
              <AlertTriangle className="h-3 w-3" />
              ETL Data Hygiene Audit
            </div>
            <h2 className="mt-2 text-lg font-bold tracking-tight">
              What “{totalIssues} Dirty-Data Fixes” Means
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Real-world Excel files have typos, mixed date strings, outlet codes, and missing bills.
              Instead of guessing or failing silently, our ETL fixed them for SQL while preserving
              every original raw value here.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Severity Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-6 py-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all", label: `All (${totalIssues})` },
                { id: "high", label: "High Risk (9)" },
                { id: "warning", label: "Auto-Cleaned (124)" },
                { id: "info", label: "Compliance Notes (73)" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setSeverityFilter(tab.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  severityFilter === tab.id
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => {
              onClose();
              onAskQuestion("Show messy data issues caught across all 13 sheets");
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Run Full Audit in Chat
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Category Breakdown */}
          <div>
            <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500">
              Breakdown by Issue Type
            </h3>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {filteredSummary.map((item, idx) => {
                const meta = ISSUE_FRIENDLY_META[item.issue_type];
                const badgeCls =
                  item.severity === "high"
                    ? "bg-rose-100 text-rose-800"
                    : item.severity === "warning"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-sky-100 text-sky-800";
                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        {meta?.title ?? item.issue_type}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeCls}`}>
                        {item.count} rows
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-slate-600">
                      {meta?.meaning ?? item.sheet_name}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-[10px] font-medium text-slate-400">
                      <span>Sheet: {item.sheet_name}</span>
                      <span className="uppercase">{item.severity}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sample Raw -> Normalized Records */}
          <div>
            <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500">
              Sample Caught Records (Raw Excel → Cleaned SQL)
            </h3>
            <div className="space-y-2">
              {filteredSamples.slice(0, 20).map((s, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">
                      {s.sheet_name} · Row {s.source_row}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200">
                      {s.severity === "high" ? (
                        <AlertTriangle className="h-3 w-3 text-rose-500" />
                      ) : s.severity === "warning" ? (
                        <CheckCircle2 className="h-3 w-3 text-amber-500" />
                      ) : (
                        <Info className="h-3 w-3 text-sky-500" />
                      )}
                      {s.issue_type}
                    </span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-slate-600">{s.description}</p>
                  {(s.raw_value || s.normalized_value) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-800 line-through">
                        {s.raw_value || "(empty)"}
                      </span>
                      <span className="text-slate-400">→</span>
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800">
                        {s.normalized_value}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
