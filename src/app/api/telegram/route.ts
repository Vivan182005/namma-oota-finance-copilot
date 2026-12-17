import { NextRequest, NextResponse } from "next/server";
import {
  answerFinanceQuestion,
  transcribeAudioBuffer,
  type ChatTurn,
} from "@/lib/agent";
import { generateReportDocx } from "@/lib/docx";
import { generateReportPdf } from "@/lib/pdf";
import {
  getOrRehydrateReport,
  saveReport,
  sessionMap,
} from "@/lib/reports";

export const dynamic = "force-dynamic";

function normalizeOrigin(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function getBaseUrl(req: NextRequest): string {
  const candidates = [
    process.env.NEXT_PUBLIC_BASE_URL,
    process.env.BASE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "",
  ];
  for (const raw of candidates) {
    const normalized = raw ? normalizeOrigin(raw) : "";
    // Ignore accidental Vercel dashboard URLs (https://vercel.com/<team>/<project>)
    if (normalized && !/^https?:\/\/vercel\.com\//i.test(normalized)) {
      return normalized;
    }
  }
  const proto = req.headers.get("x-forwarded-proto") || "https";
  const host = req.headers.get("host") || "";
  if (host) {
    return `${proto}://${host}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return "";
}

async function tgApi(token: string, method: string, payload: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return res.json();
}

async function tgSendFile(
  token: string,
  chatId: number | string,
  buffer: Buffer,
  filename: string,
  mimeType: string,
  caption: string
) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("caption", caption);
  const copy = new Uint8Array(buffer.byteLength);
  copy.set(buffer);
  form.append("document", new Blob([copy.buffer], { type: mimeType }), filename);

  await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
    method: "POST",
    body: form,
  });
}

function formatTelegramReply(
  question: string,
  transcript: string | null,
  reportId: string,
  baseUrl: string,
  answerMarkdown: string,
  citations: string[],
  anomalies: string[]
): string {
  const cleanBody = answerMarkdown
    .replace(/^###\s*/gm, "📌 ")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .slice(0, 2900);

  const parts: string[] = [];
  if (transcript) {
    parts.push(`🎙️ _Heard:_ "${transcript}"\n`);
  }
  parts.push(cleanBody);

  if (citations.length > 0) {
    parts.push(
      `\n📚 *Sources:*\n${citations.slice(0, 3).map((c) => `• ${c}`).join("\n")}`
    );
  }
  if (anomalies.length > 0) {
    parts.push(
      `\n⚠️ *Messy Data Caught:*\n${anomalies
        .slice(0, 2)
        .map((a) => `• ${a.replace(/\*\*/g, "")}`)
        .join("\n")}`
    );
  }
  if (baseUrl) {
    parts.push(`\n🔗 [Open Interactive Table & Report](${baseUrl}/reports/${reportId})`);
  }
  return parts.join("\n").slice(0, 4000);
}

export async function GET(req: NextRequest) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const action = req.nextUrl.searchParams.get("action");

  if (action === "setWebhook" && token) {
    const baseUrl = getBaseUrl(req);
    const webhookUrl = `${baseUrl}/api/telegram`;
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    const res = await tgApi(token, "setWebhook", {
      url: webhookUrl,
      ...(secret ? { secret_token: secret } : {}),
    });
    return NextResponse.json({ webhookUrl, telegramResponse: res });
  }

  return NextResponse.json({
    configured: Boolean(token),
    hint: "Set TELEGRAM_BOT_TOKEN on Vercel and visit ?action=setWebhook to bind Telegram.",
  });
}

export async function POST(req: NextRequest) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    return NextResponse.json(
      { error: "TELEGRAM_BOT_TOKEN is not configured" },
      { status: 500 }
    );
  }

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (secret && req.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const update = await req.json();

    // Handle inline button clicks (PDF / Word / Follow-ups)
    if (update.callback_query) {
      const cq = update.callback_query;
      const chatId = cq.message?.chat?.id;
      const data = String(cq.data || "");

      await tgApi(token, "answerCallbackQuery", { callback_query_id: cq.id });

      if (chatId && data.startsWith("pdf:")) {
        const report = await getOrRehydrateReport(data.slice(4));
        if (report) {
          const pdf = generateReportPdf(report);
          await tgSendFile(
            token,
            chatId,
            pdf,
            "namma-oota-finance-brief.pdf",
            "application/pdf",
            `📄 ${report.result.headline}`
          );
        }
      } else if (chatId && data.startsWith("docx:")) {
        const report = await getOrRehydrateReport(data.slice(5));
        if (report) {
          const docx = await generateReportDocx(report);
          await tgSendFile(
            token,
            chatId,
            docx,
            "namma-oota-finance-brief.docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            `📝 ${report.result.headline}`
          );
        }
      }
      return NextResponse.json({ ok: true });
    }

    const msg = update.message;
    if (!msg?.chat?.id) {
      return NextResponse.json({ ok: true });
    }

    const chatId = msg.chat.id;
    const sessionId = `tg-${chatId}`;
    const baseUrl = getBaseUrl(req);

    // Handle /start
    if (msg.text && (msg.text === "/start" || msg.text === "/help")) {
      await tgApi(token, "sendMessage", {
        chat_id: chatId,
        parse_mode: "Markdown",
        text: [
          "👋 *Namma Oota Kitchens — Finance Copilot*",
          "",
          "Ask me any finance question by *typing* or sending a *voice note*. Every number is queried live from our SQL ledger (13 sheets, Sep–Nov 2026).",
          "",
          "*Try asking:*",
          "• _How much did Zomato pay us in October, and does it match our sales?_",
          "• _Compare Zomato payouts to sales for each outlet in October. Which gap is biggest?_",
          "• _Which vendors are overdue, and what happens to cash if we pay them all this week?_",
          "• _Which outlet did best last month?_",
          "• _What about Swiggy?_ (follow-up!)",
        ].join("\n"),
      });
      return NextResponse.json({ ok: true });
    }

    await tgApi(token, "sendChatAction", {
      chat_id: chatId,
      action: "typing",
    });

    let question = String(msg.text || "").trim();
    let transcript: string | null = null;

    // Handle Telegram Voice Notes / Audio
    const voiceObj = msg.voice || msg.audio;
    if (!question && voiceObj?.file_id) {
      const fileInfo = await tgApi(token, "getFile", {
        file_id: voiceObj.file_id,
      });
      const filePath = fileInfo?.result?.file_path;
      if (!filePath) {
        await tgApi(token, "sendMessage", {
          chat_id: chatId,
          text: "Could not download the voice note from Telegram. Please try again.",
        });
        return NextResponse.json({ ok: true });
      }
      const audioRes = await fetch(
        `https://api.telegram.org/file/bot${token}/${filePath}`
      );
      const bytes = new Uint8Array(await audioRes.arrayBuffer());
      transcript = await transcribeAudioBuffer(
        bytes,
        voiceObj.mime_type || "audio/ogg"
      );
      question = transcript;
    }

    if (!question) {
      return NextResponse.json({ ok: true });
    }

    const store = sessionMap();
    const history: ChatTurn[] = store.get(sessionId) ?? [];
    const { result, engineMode } = await answerFinanceQuestion(question, history);
    const report = saveReport(question, result, engineMode);

    store.set(
      sessionId,
      [
        ...history,
        { role: "user" as const, content: question },
        {
          role: "assistant" as const,
          content: result.headline,
          toolName: result.toolName,
          meta: result.rawMetrics,
        },
      ].slice(-12)
    );

    const replyText = formatTelegramReply(
      question,
      transcript,
      report.reportId,
      baseUrl,
      result.answerMarkdown,
      result.citations,
      result.anomalies
    );

    const inlineKeyboard: Record<string, unknown>[][] = [
      [
        { text: "📄 Get PDF Brief", callback_data: `pdf:${report.reportId}` },
        { text: "📝 Get Word (.docx)", callback_data: `docx:${report.reportId}` },
      ],
    ];
    if (baseUrl) {
      inlineKeyboard.push([
        {
          text: "🌐 Open Interactive Table",
          url: `${baseUrl}/reports/${report.reportId}`,
        },
      ]);
    }

    await tgApi(token, "sendMessage", {
      chat_id: chatId,
      text: replyText,
      parse_mode: "Markdown",
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: inlineKeyboard },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Telegram webhook error:", err);
    return NextResponse.json({ ok: true });
  }
}
