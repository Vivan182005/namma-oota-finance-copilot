import crypto from "node:crypto";
import { answerFinanceQuestion, type ChatTurn } from "./agent";
import type { FinanceToolResult } from "./finance-tools";

export interface SavedReport {
  reportId: string;
  question: string;
  createdAt: string;
  engineMode: string;
  result: FinanceToolResult;
}

const globalReports = globalThis as unknown as {
  __nammaOotaReports?: Map<string, SavedReport>;
  __nammaOotaSessions?: Map<string, ChatTurn[]>;
};

function reportMap(): Map<string, SavedReport> {
  if (!globalReports.__nammaOotaReports) {
    globalReports.__nammaOotaReports = new Map();
  }
  return globalReports.__nammaOotaReports;
}

export function sessionMap(): Map<string, ChatTurn[]> {
  if (!globalReports.__nammaOotaSessions) {
    globalReports.__nammaOotaSessions = new Map();
  }
  return globalReports.__nammaOotaSessions;
}

/**
 * Generates a stateless, URL-safe report ID containing the compressed question
 * so any Vercel serverless cold start can deterministically re-render the report.
 */
export function encodeStatelessReportId(question: string): string {
  const payload = Buffer.from(question, "utf8").toString("base64url");
  return `q_${payload}`;
}

export function decodeStatelessReportId(reportId: string): string | null {
  if (!reportId.startsWith("q_")) return null;
  try {
    return Buffer.from(reportId.slice(2), "base64url").toString("utf8");
  } catch {
    return null;
  }
}

export function saveReport(
  question: string,
  result: FinanceToolResult,
  engineMode: string
): SavedReport {
  const reportId =
    question.length <= 240
      ? encodeStatelessReportId(question)
      : `r_${crypto.randomBytes(6).toString("hex")}`;

  const report: SavedReport = {
    reportId,
    question,
    createdAt: new Date().toISOString(),
    engineMode,
    result,
  };
  reportMap().set(reportId, report);
  return report;
}

export async function getOrRehydrateReport(
  reportId: string
): Promise<SavedReport | null> {
  const cached = reportMap().get(reportId);
  if (cached) return cached;

  const decodedQuestion = decodeStatelessReportId(reportId);
  if (!decodedQuestion) return null;

  const { result, engineMode } = await answerFinanceQuestion(decodedQuestion, []);
  const report: SavedReport = {
    reportId,
    question: decodedQuestion,
    createdAt: new Date().toISOString(),
    engineMode,
    result,
  };
  reportMap().set(reportId, report);
  return report;
}
