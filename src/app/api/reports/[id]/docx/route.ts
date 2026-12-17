import { NextRequest, NextResponse } from "next/server";
import { generateReportDocx } from "@/lib/docx";
import { getOrRehydrateReport } from "@/lib/reports";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const report = await getOrRehydrateReport(id);
  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  const docxBuffer = await generateReportDocx(report);
  return new NextResponse(new Uint8Array(docxBuffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="namma-oota-finance-brief.docx"`,
      "Cache-Control": "no-store",
    },
  });
}
