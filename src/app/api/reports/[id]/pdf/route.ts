import { NextRequest, NextResponse } from "next/server";
import { generateReportPdf } from "@/lib/pdf";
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

  const pdfBuffer = generateReportPdf(report);
  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="namma-oota-finance-brief.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
