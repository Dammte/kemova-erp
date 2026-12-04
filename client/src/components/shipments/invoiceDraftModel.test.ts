import { describe, expect, it } from "vitest";
import type { CommissionMonth } from "./Commissions";
import { draftLines, invoiceDrafts, weekOf } from "./invoiceDraftModel";

const line = (
  id: string,
  paid: string,
  commission: string,
  device: string | null = "Apple iPhone 13",
  deliveredAt = "2026-10-12T10:00:00Z",
) => ({
  orderId: id,
  orderCode: `VC-${id}`,
  deliveredAt,
  clientName: "Iker",
  device,
  amountPaid: paid,
  commissionType: "percent" as const,
  commissionValue: "15.00",
  commissionAmount: commission,
  warranty: false,
});
const month = (lines: CommissionMonth["lines"]): CommissionMonth => ({
  month: "2026-10",
  store: { id: "s2", name: "Villarcayo" },
  lines,
  collected: "0",
  commission: "0",
  toKenova: "0",
  carriedIn: "0",
  due: "0",
  settlement: null,
});

describe("invoice draft «precio menos comisión»", () => {
  it("invoices what was paid minus the commission, VAT included", () => {
    const [l] = draftLines(month([line("1", "129.00", "19.35")]));
    expect(l).toMatchObject({
      total: 10965,
      base: 9062,
      vat: 1903,
      concept: "Reparación Apple iPhone 13 · orden VC-1",
    });
  });

  it("leaves out orders that leave nothing, like a free warranty claim", () => {
    expect(draftLines(month([line("1", "0.00", "0.00", null)]))).toEqual([]);
    expect(
      invoiceDrafts(month([line("1", "0.00", "0.00")]), "monthly"),
    ).toEqual([]);
  });

  it("makes one draft a month, or one per order", () => {
    const data = month([
      line("1", "129.00", "19.35"),
      line("2", "59.00", "8.85"),
    ]);
    const [monthly] = invoiceDrafts(data, "monthly");
    expect(monthly.lines).toHaveLength(2);
    expect(monthly.total).toBe(10965 + 5015);
    expect(monthly.base + monthly.vat).toBe(monthly.total);
    expect(
      invoiceDrafts(data, "per_order").map((d) =>
        d.lines.map((l) => l.orderCode),
      ),
    ).toEqual([["VC-1"], ["VC-2"]]);
  });

  it("makes one draft per week, Monday to Sunday in Madrid, cut to the month", () => {
    const data = month([
      // Thursday 1 Oct
      line("1", "50.00", "0.00", "Xiaomi", "2026-10-01T09:00:00Z"),
      // Sunday 4 Oct at 23:30 in Madrid (21:30 UTC): still the first week
      line("2", "30.00", "0.00", "Xiaomi", "2026-10-04T21:30:00Z"),
      // Monday 12 Oct
      line("3", "129.00", "19.35"),
      // Saturday 31 Oct: its week ends in November
      line("4", "20.00", "0.00", "Xiaomi", "2026-10-31T12:00:00Z"),
    ]);
    const drafts = invoiceDrafts(data, "weekly");
    expect(drafts.map((d) => [d.title, d.lines.map((l) => l.orderCode)])).toEqual([
      ["Factura de la semana del 1 al 4 oct.", ["VC-1", "VC-2"]],
      ["Factura de la semana del 12 al 18 oct.", ["VC-3"]],
      ["Factura de la semana del 26 al 31 oct.", ["VC-4"]],
    ]);
    expect(drafts[0].total).toBe(8000);
  });

  it("names the week of a day", () => {
    expect(weekOf("2026-12-04")).toEqual({ key: "2026-12-01", label: "del 1 al 6 dic." });
    expect(weekOf("2026-11-30")).toEqual({ key: "2026-11-30", label: "del 30 nov." });
  });
});
