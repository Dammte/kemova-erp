import { formatEur } from "@/lib/format";
import { storeLines, type ReceiptStore } from "@/components/receipt/receiptModel";
import { qualityLabel } from "@/lib/qualities";
import { formatDay, type QuoteDetail } from "./quotes";

/**
 * The quote as a PDF file, to send it from the ERP (Daniel, 2026-12-02):
 * the same content as QuoteDocument, drawn as real text so it stays small
 * and sharp. jsPDF is loaded only when a PDF is asked for.
 */
export type PdfBlock =
  | { kind: "brand" | "store" | "small" | "title" | "label" | "text"; text: string }
  | { kind: "code"; code: string; date: string }
  | { kind: "line" | "total"; text: string; amount: string }
  | { kind: "gap" };

/** What the document says, in order; drawn by quotePdf, tested on its own. */
export function quoteBlocks(quote: QuoteDetail, store: ReceiptStore | null): PdfBlock[] {
  const device = [quote.brand, quote.model].filter(Boolean).join(" ");
  const out: PdfBlock[] = [{ kind: "brand", text: "Kemova" }];
  if (store) out.push({ kind: "store", text: store.name });
  for (const l of storeLines(store, "a4")) out.push({ kind: "small", text: l });
  out.push(
    { kind: "gap" },
    { kind: "title", text: "Presupuesto" },
    { kind: "small", text: "No es una factura" },
    { kind: "code", code: quote.code, date: formatDay(quote.createdAt) },
    { kind: "gap" },
    { kind: "label", text: "Cliente" },
    { kind: "text", text: quote.clientName },
    { kind: "text", text: `Tel. ${quote.clientPhone}` },
    { kind: "gap" },
    { kind: "label", text: "Equipo" },
    { kind: "text", text: device },
  );
  if (quote.fault) out.push({ kind: "text", text: quote.fault });
  out.push({ kind: "gap" });
  for (const l of quote.lines)
    out.push({
      kind: "line",
      text: l.quality ? `${l.description} (${qualityLabel(l.quality, null, l.qualityNote).toLowerCase()})` : l.description,
      amount: formatEur(l.unitPrice),
    });
  out.push({ kind: "total", text: "Total", amount: formatEur(quote.total) }, { kind: "gap" });
  out.push({ kind: "small", text: `Válido hasta el ${formatDay(quote.validUntil)}.` });
  if (quote.diagnosticFee)
    out.push({ kind: "small", text: `Si no se acepta, se cobra el diagnóstico (${formatEur(quote.diagnosticFee)}).` });
  if (store) out.push({ kind: "small", text: `Garantía de la reparación: ${store.warrantyDays} días desde la entrega.` });
  out.push({ kind: "gap" }, { kind: "small", text: "Documento de uso interno. No es una factura." });
  return out;
}

/** «Presupuesto-PR-0042.pdf». */
export const quoteFileName = (quote: Pick<QuoteDetail, "code">) =>
  `Presupuesto-${quote.code.replace(/[^\w-]+/g, "-")}.pdf`;

// A4 in millimetres, with the print page's 15 mm margin.
const PAGE = { width: 210, height: 297, margin: 15 };

/** Builds the PDF file of a quote. */
export async function quotePdf(quote: QuoteDetail, store: ReceiptStore | null): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.setProperties({ title: `Presupuesto ${quote.code}`, creator: "Kemova" });
  const left = PAGE.margin;
  const right = PAGE.width - PAGE.margin;
  const width = right - left;
  let y = PAGE.margin;

  const font = (size: number, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
  };
  // Millimetres a line of this size takes.
  const lineOf = (size: number) => size * 0.3528 * 1.35;
  const room = (needed: number) => {
    if (y + needed <= PAGE.height - PAGE.margin) return;
    doc.addPage();
    y = PAGE.margin;
  };
  const write = (text: string, size: number, bold = false, maxWidth = width) => {
    font(size, bold);
    const rows = doc.splitTextToSize(text, maxWidth) as string[];
    for (const row of rows) {
      room(lineOf(size));
      y += lineOf(size);
      doc.text(row, left, y);
    }
  };

  for (const b of quoteBlocks(quote, store)) {
    switch (b.kind) {
      case "brand":
        write(b.text, 20, true);
        break;
      case "store":
        write(b.text, 12, true);
        break;
      case "title":
        write(b.text.toUpperCase(), 14, true);
        break;
      case "label":
        write(b.text.toUpperCase(), 8, true);
        break;
      case "small":
        write(b.text, 9);
        break;
      case "text":
        write(b.text, 11);
        break;
      case "code":
        font(11, true);
        room(lineOf(11));
        y += lineOf(11);
        doc.text(`Presupuesto ${b.code}`, left, y);
        font(11);
        doc.text(b.date, right, y, { align: "right" });
        break;
      case "line":
      case "total": {
        const bold = b.kind === "total";
        if (bold) {
          room(lineOf(12) + 2);
          doc.setLineWidth(0.3);
          doc.line(left, y + 1.5, right, y + 1.5);
          y += 1.5;
        }
        font(bold ? 12 : 11, bold);
        const amountWidth = doc.getTextWidth(b.amount);
        const rows = doc.splitTextToSize(b.text, width - amountWidth - 6) as string[];
        rows.forEach((row, i) => {
          room(lineOf(11));
          y += lineOf(bold ? 12 : 11);
          doc.text(row, left, y);
          if (i === 0) doc.text(b.amount, right, y, { align: "right" });
        });
        break;
      }
      case "gap":
        y += 4;
        break;
    }
  }
  return doc.output("blob");
}

/**
 * Hands the file over: the phone's share sheet (WhatsApp, mail) when it can
 * take files, a download otherwise. False when the person closed the sheet.
 */
export async function sendFile(blob: Blob, name: string, share: boolean): Promise<boolean> {
  const file = new File([blob], name, { type: "application/pdf" });
  if (share && typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch {
      return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
