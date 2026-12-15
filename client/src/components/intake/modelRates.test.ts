import { describe, expect, it } from "vitest";
import { splitRatesByFault, type ModelRate } from "./modelRates";

const rate = (id: string, name: string): ModelRate => ({ id, name, price: "10.00", quality: null });
const RATES = [rate("1", "Pantalla iPhone 13"), rate("2", "Batería iPhone 13"), rate("3", "Cámara trasera iPhone 13")];

describe("splitRatesByFault", () => {
  it("recommends the rate of the declared symptom and keeps the rest apart", () => {
    const { recommended, others } = splitRatesByFault(RATES, ["battery"]);
    expect(recommended.map((r) => r.id)).toEqual(["2"]);
    expect(others.map((r) => r.id)).toEqual(["1", "3"]);
  });

  it("joins several symptoms and ignores accents", () => {
    const { recommended } = splitRatesByFault(RATES, ["broken_screen", "camera"]);
    expect(recommended.map((r) => r.id)).toEqual(["1", "3"]);
  });

  it("recommends nothing when no symptom points to a rate", () => {
    const { recommended, others } = splitRatesByFault(RATES, ["other"]);
    expect(recommended).toEqual([]);
    expect(others).toHaveLength(3);
  });
});
