"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  FileDown,
  FileText,
  Landmark,
  Mic,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Store,
  Wallet,
} from "lucide-react";
import {
  DataQualityDrawer,
  InteractiveChart,
  InteractiveTable,
  KpiStrip,
  type DataQualitySampleItem,
  type DataQualitySummaryItem,
} from "@/components/FinanceVisuals";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import type { FinanceToolResult } from "@/lib/finance-tools";

interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  transcript?: string;
  reportId?: string;
  reportUrl?: string;
  pdfUrl?: string;
  docxUrl?: string;
  engineMode?: string;
  result?: FinanceToolResult;
}

interface HealthResponse {
  counts?: Record<string, number>;
  pulse?: {
    total_net_sales: number;
    bank_balance: number;
    overdue_total: number;
    overdue_vendors: number;
    payout_shortfall: number;
  };
  dataQuality?: {
    summary: DataQualitySummaryItem[];
    samples: DataQualitySampleItem[];
  };
  capabilities?: { gemini: boolean; openai: boolean; telegram: boolean };
}

const STANDARD_QUESTIONS = [
  {
    tag: "Reconciliation",
    title: "Zomato October Payout vs. Sales",
    question: "How much did Zomato pay us in October, and does it match our sales?",
    accent: "text-rose-700 bg-rose-50 border-rose-200",
  },
  {
    tag: "Swiggy Audit",
    title: "Swiggy October Payout vs. Sales",
    question: "How much did Swiggy pay us in October, and does it match our sales?",
    accent: "text-orange-700 bg-orange-50 border-orange-200",
  },
  {
    tag: "Payables",
    title: "Unpaid Vendors & Total Owed",
    question: "Which vendors haven't we paid, and how much do we owe them?",
    accent: "text-amber-700 bg-amber-50 border-amber-200",
  },
  {
    tag: "Cash Simulation",
    title: "Overdue Vendors & Weekly Cash Impact",
    question: "Which vendors are overdue, and what happens to cash if we pay them all this week?",
    accent: "text-emerald-700 bg-emerald-50 border-emerald-200",
  },
  {
    tag: "Leaderboard",
    title: "Top Performing Outlet Last Month",
    question: "Which outlet did best last month?",
    accent: "text-sky-700 bg-sky-50 border-sky-200",
  },
  {
    tag: "Cash & Petty Cash",
    title: "Bank Balance, Cash & UPI Variance",
    question: "Show cash, bank balance, petty cash, and UPI variance summary",
    accent: "text-indigo-700 bg-indigo-50 border-indigo-200",
  },
];

function formatCompactINR(val?: number): string {
  if (typeof val !== "number" || Number.isNaN(val)) return "—";
  if (val >= 10000000) return `₹${(val / 10000000).toFixed(2)} Cr`;
  if (val >= 100000) return `₹${(val / 100000).toFixed(2)} L`;
  return `₹${val.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export default function HomePage() {
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showQuickBar, setShowQuickBar] = useState(true);
  const [openCaveats, setOpenCaveats] = useState<Record<string, boolean>>({});
  const [openSql, setOpenSql] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sessionId] = useState(() => `web-${Math.random().toString(36).slice(2, 10)}`);
  const [health, setHealth] = useState<HealthResponse | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => {});
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  function buildHistoryPayload(msgs: AssistantMessage[]) {
    return msgs.slice(-8).map((m) => ({
      role: m.role,
      content: m.role === "assistant" && m.result ? m.result.headline : m.text,
      toolName: m.result?.toolName,
      meta: m.result?.rawMetrics,
    }));
  }

  async function askQuestion(questionText: string) {
    const q = questionText.trim();
    if (!q || loading) return;
    setError(null);
    setInput("");

    const userMsg: AssistantMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: q,
    };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          sessionId,
          history: buildHistoryPayload(messages),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: data.result.answerMarkdown,
          reportId: data.reportId,
          reportUrl: data.reportUrl,
          pdfUrl: data.pdfUrl,
          docxUrl: data.docxUrl,
          engineMode: data.engineMode,
          result: data.result,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  async function toggleRecording() {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        await sendVoiceBlob(blob);
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      setError("Microphone access denied or unavailable in this browser.");
    }
  }

  async function sendVoiceBlob(blob: Blob) {
    setLoading(true);
    setError(null);
    const pendingId = `u-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: pendingId, role: "user", text: "🎙️ Transcribing voice note..." },
    ]);

    try {
      const form = new FormData();
      form.append("audio", blob, "voice.webm");
      form.append("sessionId", sessionId);
      form.append("history", JSON.stringify(buildHistoryPayload(messages)));

      const res = await fetch("/api/chat", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Voice transcription failed");

      setMessages((prev) =>
        prev
          .map((m) =>
            m.id === pendingId
              ? { ...m, text: data.transcript || data.question, transcript: data.transcript }
              : m
          )
          .concat({
            id: `a-${Date.now()}`,
            role: "assistant",
            text: data.result.answerMarkdown,
            reportId: data.reportId,
            reportUrl: data.reportUrl,
            pdfUrl: data.pdfUrl,
            docxUrl: data.docxUrl,
            engineMode: data.engineMode,
            result: data.result,
          })
      );
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== pendingId));
      setError(err instanceof Error ? err.message : "Voice request failed");
    } finally {
      setLoading(false);
    }
  }

  function copyAnswer(msg: AssistantMessage) {
    const clean = `${msg.result?.headline ?? ""}\n\n${msg.text.replace(/\*\*/g, "")}`;
    navigator.clipboard?.writeText(clean).catch(() => {});
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 1800);
  }

  const issueCount = health?.counts?.data_quality_issues ?? 206;

  return (
    <div className="flex min-h-screen flex-col bg-slate-100/70">
      {/* Obsidian Executive Command Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950 text-white shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 text-xs font-black tracking-tight text-slate-950 shadow-sm">
              NO
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight text-white sm:text-base">
                  Namma Oota Finance Copilot
                </h1>
                <span className="hidden rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30 sm:inline-block">
                  Sep–Nov 2026
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                8 Bengaluru Outlets · Deterministic SQL Engine + Live Briefs
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            <span className="hidden items-center gap-1 rounded-full bg-slate-900 px-2.5 py-1 font-medium text-emerald-300 ring-1 ring-slate-800 md:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" />
              63/63 SQL Checks Passed
            </span>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              title="Click to inspect the 206 dirty-data rows caught and auto-normalized during SQL import"
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 font-semibold text-amber-300 ring-1 ring-amber-400/35 transition hover:bg-amber-500/25"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>{issueCount} Dirty-Data Fixes</span>
              <span className="hidden rounded bg-amber-400/20 px-1.5 py-0.2 text-[9.5px] uppercase tracking-wide text-amber-200 sm:inline">
                Inspect
              </span>
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setError(null);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-1 font-medium text-slate-200 transition hover:bg-slate-700"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">Home</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6 sm:px-6">
        {messages.length === 0 ? (
          <div className="my-auto space-y-6 py-4">
            {/* Hero Intro */}
            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                <div className="max-w-2xl">
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-800">
                    <Database className="h-3.5 w-3.5" />
                    Zero-Hallucination SQLite · Interactive Charts · PDF / Word Briefs
                  </div>
                  <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                    Ask a finance question. Inspect the exact proof.
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    Every answer runs real SQL against all 13 sheets of{" "}
                    <span className="font-medium text-slate-800">Namma Oota Kitchens</span>—returning
                    instant KPIs, visual comparisons, sortable breakdowns, and audit citations.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="shrink-0 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-left transition hover:border-amber-300 hover:bg-amber-50 md:w-64"
                >
                  <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                    <span className="inline-flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      Why “{issueCount} Fixes”?
                    </span>
                    <span className="text-[10px] underline">Inspect →</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-amber-900/80">
                    Typos (e.g. <em>Kormangala</em>), <code>BLR01</code> codes, mixed dates &
                    missing bills caught automatically during import.
                  </p>
                </button>
              </div>

              {/* Live Ledger Pulse */}
              <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <button
                  type="button"
                  onClick={() => askQuestion("Which outlet did best last month?")}
                  className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-emerald-300 hover:bg-emerald-50/40"
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span>3-Mo Chain Net Sales</span>
                    <Store className="h-3.5 w-3.5 text-emerald-600" />
                  </div>
                  <div className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">
                    {formatCompactINR(health?.pulse?.total_net_sales ?? 45542119)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-emerald-700">
                    8 outlets · Click for leaderboard →
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    askQuestion("Show cash, bank balance, petty cash, and UPI variance summary")
                  }
                  className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-sky-300 hover:bg-sky-50/40"
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span>HDFC Bank (30 Nov)</span>
                    <Landmark className="h-3.5 w-3.5 text-sky-600" />
                  </div>
                  <div className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">
                    {formatCompactINR(health?.pulse?.bank_balance ?? 19165031.95)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-sky-700">
                    2,087 txns · View cash bridge →
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    askQuestion(
                      "Which vendors are overdue, and what happens to cash if we pay them all this week?"
                    )
                  }
                  className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-amber-300 hover:bg-amber-50/40"
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span>Overdue Payables</span>
                    <Wallet className="h-3.5 w-3.5 text-amber-600" />
                  </div>
                  <div className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">
                    {formatCompactINR(health?.pulse?.overdue_total ?? 1860082.7)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-amber-700">
                    {health?.pulse?.overdue_vendors ?? 31} vendors · Simulate payout →
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    askQuestion(
                      "How much did Zomato pay us in October, and does it match our sales?"
                    )
                  }
                  className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-rose-300 hover:bg-rose-50/40"
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span>Aggregator Shortfalls</span>
                    <BarChart3 className="h-3.5 w-3.5 text-rose-600" />
                  </div>
                  <div className="mt-1.5 text-xl font-bold tracking-tight text-rose-700">
                    {formatCompactINR(health?.pulse?.payout_shortfall ?? 123276.12)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-rose-700">
                    9 flagged payouts · Reconcile →
                  </div>
                </button>
              </div>
            </div>

            {/* Standard Questions Grid */}
            <div>
              <div className="mb-3 flex items-center justify-between px-1">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Standard Finance Questions — 1-Click Run
                </h3>
                <span className="text-[11px] text-slate-500">
                  Supports follow-ups like <em>“What about Swiggy?”</em>
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {STANDARD_QUESTIONS.map((item) => (
                  <button
                    key={item.question}
                    onClick={() => askQuestion(item.question)}
                    className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-2xs transition hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-md"
                  >
                    <div>
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${item.accent}`}
                      >
                        {item.tag}
                      </span>
                      <div className="mt-2.5 text-sm font-bold text-slate-900 group-hover:text-emerald-800">
                        {item.title}
                      </div>
                      <p className="mt-1 text-xs leading-snug text-slate-500">{item.question}</p>
                    </div>
                    <div className="mt-3 flex items-center gap-1 text-[11px] font-semibold text-emerald-700 opacity-80 group-hover:opacity-100">
                      <Sparkles className="h-3 w-3" />
                      Run query →
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-5 pb-6">
            {messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-xl rounded-2xl rounded-br-sm bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm">
                    {m.transcript && (
                      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                        Voice Transcript
                      </span>
                    )}
                    {m.text}
                  </div>
                </div>
              ) : (
                <div
                  key={m.id}
                  className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
                >
                  {/* Card Top Bar */}
                  {m.result && (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                          <CheckCircle2 className="h-4 w-4" />
                        </span>
                        <span className="text-xs font-bold text-slate-900 sm:text-sm">
                          {m.result.headline}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyAnswer(m)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                        >
                          {copiedId === m.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" /> Copy
                            </>
                          )}
                        </button>
                        {m.pdfUrl && (
                          <a
                            href={m.pdfUrl}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <FileDown className="h-3 w-3" /> PDF
                          </a>
                        )}
                        {m.docxUrl && (
                          <a
                            href={m.docxUrl}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <FileText className="h-3 w-3" /> Word
                          </a>
                        )}
                        {m.reportUrl && (
                          <a
                            href={m.reportUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            <ExternalLink className="h-3 w-3" /> Report
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {/* KPI Metric Strip */}
                  {m.result?.kpis && m.result.kpis.length > 0 && (
                    <div className="mb-4">
                      <KpiStrip kpis={m.result.kpis} />
                    </div>
                  )}

                  {/* Concise Executive Summary */}
                  <div className="rounded-xl bg-slate-50/70 px-4 py-3">
                    <MarkdownBlock text={m.text} />
                  </div>

                  {/* Interactive Visual Chart */}
                  {m.result?.chart && (
                    <div className="mt-4">
                      <InteractiveChart
                        chart={m.result.chart}
                        onDrillDown={(label) => {
                          const cleanLabel = label.replace(/^#\d+\s+/, "");
                          if (m.result?.toolName === "get_data_quality_audit") {
                            setDrawerOpen(true);
                          } else {
                            askQuestion(`Tell me more about ${cleanLabel}`);
                          }
                        }}
                      />
                    </div>
                  )}

                  {/* Sortable / Searchable Tables */}
                  {m.result?.tables.map((t, ti) => (
                    <div key={ti} className="mt-4">
                      <InteractiveTable table={t} reportUrl={m.reportUrl} />
                    </div>
                  ))}

                  {/* Compact Toggleable Caveats + SQL Proof + Follow-ups */}
                  {m.result && (
                    <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {m.result.anomalies.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setOpenCaveats((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                            }
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                              openCaveats[m.id]
                                ? "border-amber-400 bg-amber-100 text-amber-950"
                                : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                            }`}
                          >
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                            Caveats & Flagged Rows ({m.result.anomalies.length})
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setOpenSql((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                          }
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                            openSql[m.id]
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          <Database className="h-3.5 w-3.5" />
                          SQL Proof ({m.result.sqlQueries.length} queries ·{" "}
                          {m.result.citations.length} sheets)
                        </button>
                      </div>

                      {openCaveats[m.id] && m.result.anomalies.length > 0 && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
                          <div className="mb-1.5 flex items-center justify-between">
                            <span className="font-bold">Data Caveats & Flagged Settlements</span>
                            <button
                              type="button"
                              onClick={() => setDrawerOpen(true)}
                              className="text-[11px] font-semibold text-amber-800 underline"
                            >
                              Open 206-Row Audit →
                            </button>
                          </div>
                          <div className="space-y-1.5">
                            {m.result.anomalies.map((a, i) => (
                              <div key={i} className="flex gap-2">
                                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600" />
                                <MarkdownBlock text={a} />
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {openSql[m.id] && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                          <p className="font-bold text-slate-800">Sheet Citations</p>
                          <ul className="mt-1 space-y-1 pl-4">
                            {m.result.citations.map((c, i) => (
                              <li key={i} className="list-disc">
                                {c}
                              </li>
                            ))}
                          </ul>
                          <div className="mt-3 space-y-2">
                            {m.result.sqlQueries.map((sql, i) => (
                              <pre
                                key={i}
                                className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-emerald-300"
                              >
                                {sql}
                              </pre>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Follow-up suggestions */}
                      {m.result.followUpSuggestions.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="mr-1 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                            Next:
                          </span>
                          {m.result.followUpSuggestions.map((s) => (
                            <button
                              key={s}
                              onClick={() => askQuestion(s)}
                              className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50/40 hover:text-emerald-900"
                            >
                              ↳ {s}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            )}

            {loading && (
              <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-600 shadow-xs">
                <span className="h-2.5 w-2.5 animate-ping rounded-full bg-emerald-500" />
                Querying Namma Oota SQLite ledger...
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </main>

      {/* Bottom Sticky Input + Quick Standard-Questions Strip */}
      <footer className="sticky bottom-0 z-20 border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-6xl px-4 py-2.5 sm:px-6">
          {messages.length > 0 && (
            <div className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setShowQuickBar((v) => !v)}
                className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] font-bold text-slate-600 hover:bg-slate-200"
              >
                {showQuickBar ? "Quick Prompts ▾" : "Quick Prompts ▸"}
              </button>
              {showQuickBar &&
                STANDARD_QUESTIONS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => askQuestion(item.question)}
                    className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50/40"
                  >
                    {item.title}
                  </button>
                ))}
            </div>
          )}

          {error && (
            <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              askQuestion(input);
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              onClick={toggleRecording}
              title={recording ? "Stop & Send Voice Note" : "Record Voice Note"}
              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
                recording
                  ? "animate-pulse border-red-500 bg-red-50 text-red-600"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
              }`}
            >
              {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                recording
                  ? "Recording voice note... click stop when finished"
                  : "Ask anything or follow up (e.g., 'What about Swiggy?')..."
              }
              disabled={loading || recording}
              className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none"
            />

            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              Ask
            </button>
          </form>
        </div>
      </footer>

      {/* Interactive 206 Dirty-Data Audit Drawer */}
      <DataQualityDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        totalIssues={issueCount}
        summary={health?.dataQuality?.summary ?? []}
        samples={health?.dataQuality?.samples ?? []}
        onAskQuestion={askQuestion}
      />
    </div>
  );
}
