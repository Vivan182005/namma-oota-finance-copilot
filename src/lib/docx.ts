import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { SavedReport } from "./reports";

export async function generateReportDocx(report: SavedReport): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [
    new Paragraph({
      text: "Namma Oota Kitchens Pvt Ltd — Executive Finance Brief",
      heading: HeadingLevel.HEADING_1,
    }),
    new Paragraph({
      children: [
        new TextRun({ text: "Question: ", bold: true }),
        new TextRun(report.question),
      ],
      spacing: { after: 160 },
    }),
    new Paragraph({
      children: [
        new TextRun({ text: report.result.headline, bold: true, color: "047857" }),
      ],
      spacing: { after: 200 },
    }),
  ];

  for (const line of report.result.answerMarkdown.split("\n")) {
    const clean = line.replace(/^#+\s*/, "").replace(/\*\*/g, "").trim();
    if (!clean) continue;
    children.push(new Paragraph({ text: clean, spacing: { after: 80 } }));
  }

  for (const t of report.result.tables) {
    children.push(
      new Paragraph({
        text: t.title,
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 240, after: 120 },
      })
    );

    const headerRow = new TableRow({
      children: t.columns.map(
        (c) =>
          new TableCell({
            children: [
              new Paragraph({
                children: [new TextRun({ text: c, bold: true })],
              }),
            ],
          })
      ),
    });

    const dataRows = t.rows.slice(0, 45).map(
      (r) =>
        new TableRow({
          children: r.map(
            (cell) =>
              new TableCell({
                children: [new Paragraph(String(cell))],
              })
          ),
        })
    );

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [headerRow, ...dataRows],
      })
    );
  }

  if (report.result.citations.length > 0) {
    children.push(
      new Paragraph({
        text: "Data Lineage & Sources",
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 240, after: 80 },
      })
    );
    for (const c of report.result.citations) {
      children.push(new Paragraph({ text: `• ${c}`, spacing: { after: 60 } }));
    }
  }

  if (report.result.anomalies.length > 0) {
    children.push(
      new Paragraph({
        text: "Messy Data Warnings",
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
      })
    );
    for (const a of report.result.anomalies) {
      children.push(
        new Paragraph({
          text: `• ${a.replace(/\*\*/g, "")}`,
          spacing: { after: 60 },
        })
      );
    }
  }

  const doc = new Document({
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}
