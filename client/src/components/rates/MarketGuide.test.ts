import { describe, expect, it } from "vitest";
import { EMPTY_MARKET, marketBody, marketFrom, marketSummary, marketVerdict } from "./MarketGuide";

const market = { min: 49, max: 65, median: 51.5, evidence: "orientativa" as const, checkedAt: "2026-12-15" };

describe("market guide", () => {
  it("reads the owner's decimals and sends them back", () => {
    expect(marketFrom({ marketMin: "49.00", marketMax: "65.00", marketMedian: "51.50", marketEvidence: "orientativa", marketCheckedAt: "2026-12-15" })).toEqual(market);
    expect(marketFrom({})).toEqual(EMPTY_MARKET);
    expect(marketBody(market)).toEqual({ marketMin: 49, marketMax: 65, marketMedian: 51.5, marketEvidence: "orientativa", marketCheckedAt: "2026-12-15" });
  });

  it("says where a price stands, only as a guide", () => {
    expect(marketVerdict(55, market)?.tone).toBe("ok");
    // Above the highest public price.
    expect(marketVerdict(79, market)?.tone).toBe("low");
    // Above the median by more than a sixth, but inside the range.
    expect(marketVerdict(62, market)?.tone).toBe("warn");
    expect(marketVerdict(40, market)?.tone).toBe("warn");
    // Without a max the median is the ceiling.
    expect(marketVerdict(60, { ...EMPTY_MARKET, median: 51.5 })?.tone).toBe("low");
    // No market, no verdict.
    expect(marketVerdict(55, EMPTY_MARKET)).toBeNull();
  });

  it("summarises what is known and when it was looked at", () => {
    expect(marketSummary(market).replace(/\u00a0/g, " ")).toBe("49,00 € – 65,00 € · mediana 51,50 € · orientativa · revisado 15/12/2026");
  });
});
