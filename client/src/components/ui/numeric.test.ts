import { describe, expect, it } from "vitest";
import { allZero, groupQuiet } from "./numeric";
import { formatEur, formatSignedEur } from "@/lib/format";

describe("groupQuiet", () => {
  it("joins each run of quiet rows and keeps the order", () => {
    const runs = groupQuiet([0, 0, 5, 0, 3, 0, 0, 0], (n) => n === 0);
    expect(runs).toEqual([
      { kind: "quiet", rows: [0, 0] },
      { kind: "row", row: 5 },
      { kind: "quiet", rows: [0] },
      { kind: "row", row: 3 },
      { kind: "quiet", rows: [0, 0, 0] },
    ]);
  });

  it("leaves a list without quiet rows as it is", () => {
    expect(groupQuiet([1, 2], () => false)).toEqual([
      { kind: "row", row: 1 },
      { kind: "row", row: 2 },
    ]);
  });
});

describe("allZero", () => {
  it("treats the API's string decimals and missing values as amounts", () => {
    expect(allZero("0.00", 0, null, undefined)).toBe(true);
    expect(allZero("0.00", "0.01")).toBe(false);
  });
});

describe("money rules", () => {
  const plain = (s: string) => s.replace(/\s/g, " ");
  it("writes one typographic minus glued to the number", () => {
    expect(plain(formatEur(-560.41))).toBe("−560,41 €");
    expect(plain(formatEur("-12.5"))).toBe("−12,50 €");
    expect(plain(formatEur(-0))).toBe("0,00 €");
  });

  it("always groups the thousands", () => {
    expect(plain(formatEur(1234.56))).toBe("1.234,56 €");
    expect(plain(formatEur(-4312.4))).toBe("−4.312,40 €");
  });

  it("signs a movement: «+» in, «−» out", () => {
    expect(plain(formatSignedEur(50))).toBe("+50,00 €");
    expect(plain(formatSignedEur("-12.50"))).toBe("−12,50 €");
    expect(plain(formatSignedEur(0))).toBe("0,00 €");
  });
});
