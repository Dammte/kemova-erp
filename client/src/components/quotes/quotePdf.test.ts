import { describe, expect, it } from "vitest";
import type { ReceiptStore } from "@/components/receipt/receiptModel";
import { quoteBlocks, quoteFileName, quotePdf } from "./quotePdf";
import type { QuoteDetail } from "./quotes";

const QUOTE: QuoteDetail = {
  id: "q1",
  code: "MP-P0031",
  storeId: "st1",
  status: "sent",
  clientId: null,
  clientName: "Aitor Etxeberria",
  clientPhone: "688 450 117",
  brand: "Apple",
  model: "iPhone 13",
  fault: "Pantalla rota",
  total: "155.00",
  diagnosticFee: "20.00",
  validUntil: "2026-11-27",
  sentAt: null,
  decidedAt: null,
  createdAt: "2026-10-28T10:00:00Z",
  createdBy: null,
  order: null,
  lines: [
    { id: "l1", serviceId: null, description: "Pantalla", quality: "original", unitPrice: "140.00" },
    { id: "l2", serviceId: null, description: "Protector", quality: null, unitPrice: "15.00" },
  ],
};
const STORE: ReceiptStore = {
  id: "st1",
  name: "Kemova Medina",
  city: null,
  address: "C/ Mayor 1",
  phone: "947 000 000",
  email: null,
  legalName: "Nombre Fiscal",
  taxId: "X1234567L",
  warrantyDays: 90,
};

const texts = (store: ReceiptStore | null) =>
  quoteBlocks(QUOTE, store).flatMap((b) =>
    b.kind === "gap" ? [] : b.kind === "code" ? [`${b.code} ${b.date}`] : "amount" in b ? [`${b.text} = ${b.amount}`] : [b.text],
  );

describe("quote PDF", () => {
  it("says what the printed quote says", () => {
    const t = texts(STORE);
    expect(t.slice(0, 4)).toEqual(["Kemova", "Kemova Medina", "Nombre Fiscal · NIF X1234567L", "C/ Mayor 1 · Tel. 947 000 000"]);
    expect(t).toContain("MP-P0031 28/10/2026");
    expect(t).toContain("Apple iPhone 13");
    expect(t).toContain("Pantalla (original) = 140,00 €");
    expect(t).toContain("Protector = 15,00 €");
    expect(t).toContain("Total = 155,00 €");
    expect(t).toContain("Válido hasta el 27/11/2026.");
    expect(t).toContain("Si no se acepta, se cobra el diagnóstico (20,00 €).");
    expect(t).toContain("Garantía de la reparación: 90 días desde la entrega.");
  });

  it("goes out without the store's data when it could not be read", () => {
    const t = texts(null);
    expect(t[0]).toBe("Kemova");
    expect(t.some((x) => x.startsWith("Garantía"))).toBe(false);
  });

  it("names the file after the quote", () => {
    expect(quoteFileName(QUOTE)).toBe("Presupuesto-MP-P0031.pdf");
    expect(quoteFileName({ code: "A/1 2" })).toBe("Presupuesto-A-1-2.pdf");
  });

  it("builds a PDF file", async () => {
    const blob = await quotePdf(QUOTE, STORE);
    const head = await new Promise<string>((done) => {
      const reader = new FileReader();
      reader.onload = () => done(String(reader.result));
      reader.readAsText(blob.slice(0, 5));
    });
    expect(head).toBe("%PDF-");
    expect(blob.type).toBe("application/pdf");
  });
});
