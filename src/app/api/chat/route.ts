import { NextRequest, NextResponse } from "next/server";
import {
  answerFinanceQuestion,
  transcribeAudioBuffer,
  type ChatTurn,
} from "@/lib/agent";
import { saveReport, sessionMap } from "@/lib/reports";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") ?? "";
    let question = "";
    let sessionId = "web-default";
    let clientHistory: ChatTurn[] = [];
    let transcript: string | undefined;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const audio = form.get("audio");
      sessionId = String(form.get("sessionId") || "web-default");
      const rawHist = form.get("history");
      if (typeof rawHist === "string" && rawHist) {
        clientHistory = JSON.parse(rawHist) as ChatTurn[];
      }
      if (audio instanceof File) {
        const bytes = new Uint8Array(await audio.arrayBuffer());
        transcript = await transcribeAudioBuffer(
          bytes,
          audio.type || "audio/webm"
        );
        question = transcript;
      } else {
        question = String(form.get("question") || "").trim();
      }
    } else {
      const body = await req.json();
      question = String(body.question || "").trim();
      sessionId = String(body.sessionId || "web-default");
      if (Array.isArray(body.history)) {
        clientHistory = body.history as ChatTurn[];
      }
    }

    if (!question) {
      return NextResponse.json(
        { error: "Please enter a question or upload a voice note." },
        { status: 400 }
      );
    }

    const store = sessionMap();
    const history =
      clientHistory.length > 0 ? clientHistory : store.get(sessionId) ?? [];

    const { result, engineMode } = await answerFinanceQuestion(question, history);
    const report = saveReport(question, result, engineMode);

    const updatedHistory: ChatTurn[] = [
      ...history,
      { role: "user" as const, content: question },
      {
        role: "assistant" as const,
        content: result.headline,
        toolName: result.toolName,
        meta: result.rawMetrics,
      },
    ].slice(-12);
    store.set(sessionId, updatedHistory);

    return NextResponse.json({
      question,
      transcript,
      engineMode,
      reportId: report.reportId,
      reportUrl: `/reports/${report.reportId}`,
      pdfUrl: `/api/reports/${report.reportId}/pdf`,
      docxUrl: `/api/reports/${report.reportId}/docx`,
      result,
    });
  } catch (err) {
    console.error("Chat API error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process request" },
      { status: 500 }
    );
  }
}
