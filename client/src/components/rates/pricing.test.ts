import { describe, expect, it } from "vitest";
import { endIn9, marginOf, marginText, partCost, suggestPrice } from "./pricing";

const RULE = { labourPerHour: 30, partMarkupPct: 30, minMarginPct: 25, fixedCostPerRepair: 0 };

// The same cases as the server's pricing.spec.ts, so both sides agree.
describe("rate pricing", () => {
  it("rounds up to a price ending in 9", () => {
    expect([83.4, 89, 89.5, 0].map(endIn9)).toEqual([89, 89, 99, 9]);
  });
  it("suggests cost plus markup plus bench time, with VAT", () => {
    expect(suggestPrice(40, 30, RULE)).toBe(89);
    expect(suggestPrice(40, null, RULE)).toBe(69);
  });
  it("measures the margin before VAT and flags a low one", () => {
    expect(marginOf(89, 40, RULE)).toEqual({ amount: 33.55, pct: 46, low: false });
    expect(marginOf(49, 40, RULE)).toEqual({ amount: 0.5, pct: 1, low: true });
    expect(marginText({ amount: 33.55, pct: 46 })).toBe("Margen 33,55 € (46 %)");
  });

  it("starts from the supplier's price today, when it was read cleanly", () => {
    expect(partCost({ costPrice: "20", supplierCost: "17.7686", supplierCostStatus: "OK" })).toEqual({
      cost: 17.7686,
      today: true,
    });
    expect(partCost({ costPrice: "20", supplierCost: "17", supplierCostStatus: "AMBIGUA" })).toEqual({
      cost: 20,
      today: false,
    });
    expect(partCost({ costPrice: "0" })).toBeNull();
  });
});
