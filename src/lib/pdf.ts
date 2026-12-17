import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { SavedReport } from "./reports";

function pdfSafeText(text: string): string {
  return text
    .replace(/₹/g, "Rs. ")
    .replace(/—/g, "-")
    .replace(/–/g, "-")
    .replace(/→/g, "->")
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(/^#+\s*/gm, "");
}

export function generateReportPdf(report: SavedReport): Buffer {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 72, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Namma Oota Kitchens Pvt Ltd - Finance Brief", 40, 32);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Generated live on ${new Date(report.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST | Source: Verified SQL Ledger`,
    40,
    52
  );

  let y = 96;

  // Question box
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(40, y - 14, pageWidth - 80, 42, 4, 4, "F");
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("QUESTION:", 52, y + 2);
  doc.setFont("helvetica", "normal");
  const qLines = doc.splitTextToSize(pdfSafeText(report.question), pageWidth - 165);
  doc.text(qLines, 118, y + 2);
  y += Math.max(40, qLines.length * 14 + 18);

  // Headline
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(16, 185, 129);
  const headLines = doc.splitTextToSize(
    pdfSafeText(report.result.headline),
    pageWidth - 80
  );
  doc.text(headLines, 40, y);
  y += headLines.length * 15 + 8;

  // Answer body
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  const bodyLines = doc.splitTextToSize(
    pdfSafeText(report.result.answerMarkdown),
    pageWidth - 80
  );
  for (const line of bodyLines) {
    if (y > 760) {
      doc.addPage();
      y = 48;
    }
    doc.text(line, 40, y);
    y += 13;
  }
  y += 10;

  // Tables
  for (const table of report.result.tables) {
    if (y > 680) {
      doc.addPage();
      y = 48;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(table.title), 40, y);
    y += 8;

    autoTable(doc, {
      startY: y,
      head: [table.columns.map((c) => pdfSafeText(c))],
      body: table.rows.slice(0, 45).map((r) =>
        r.map((cell) => pdfSafeText(String(cell)))
      ),
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      margin: { left: 40, right: 40 },
    });
    const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } })
      .lastAutoTable?.finalY;
    y = (lastY ?? y + 60) + 20;
  }

  // Citations & Data Caveats
  if (report.result.citations.length > 0 || report.result.anomalies.length > 0) {
    if (y > 680) {
      doc.addPage();
      y = 48;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text("Data Lineage & Sources", 40, y);
    y += 14;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    for (const c of report.result.citations) {
      const lines = doc.splitTextToSize(`• ${pdfSafeText(c)}`, pageWidth - 80);
      doc.text(lines, 44, y);
      y += lines.length * 11 + 2;
    }

    if (report.result.anomalies.length > 0) {
      y += 8;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.5);
      doc.setTextColor(180, 83, 9);
      doc.text("Messy Data Warnings Caught Automatically", 40, y);
      y += 14;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      for (const a of report.result.anomalies) {
        if (y > 760) {
          doc.addPage();
          y = 48;
        }
        const lines = doc.splitTextToSize(`• ${pdfSafeText(a)}`, pageWidth - 80);
        doc.text(lines, 44, y);
        y += lines.length * 11 + 2;
      }
    }
  }

  const arr = doc.output("arraybuffer");
  return Buffer.from(arr);
}
