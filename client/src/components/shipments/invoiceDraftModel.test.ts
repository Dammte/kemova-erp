import { describe, expect, it } from "vitest";
import type { CommissionMonth } from "./Commissions";
import { draftLines, invoiceDrafts } from "./invoiceDraftModel";

const line = (
  id: string,
  paid: string,
  commission: string,
  device: string | null = "Apple iPhone 13",
) => ({
  orderId: id,
  orderCode: `VC-${id}`,
  deliveredAt: "2026-10-12T10:00:00Z",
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
});
