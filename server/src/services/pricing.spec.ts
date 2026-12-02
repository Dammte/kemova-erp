import { endIn9, marginOf, suggestPrice, partCost } from './pricing';

const RULE = { labourPerHour: 30, partMarkupPct: 30, minMarginPct: 25 };

describe('rate pricing', () => {
  it('rounds up to a price ending in 9', () => {
    expect(endIn9(83.4)).toBe(89);
    expect(endIn9(89)).toBe(89);
    expect(endIn9(89.5)).toBe(99);
    expect(endIn9(0)).toBe(9);
  });

  it('suggests cost plus markup plus bench time, with VAT', () => {
    // (40 × 1.3 + 30 min × 30 €/h) × 1.21 = (52 + 15) × 1.21 = 81.07 → 89
    expect(suggestPrice(40, 30, RULE)).toBe(89);
    // No time: 40 × 1.3 × 1.21 = 62.92 → 69
    expect(suggestPrice(40, null, RULE)).toBe(69);
  });

  it('measures the margin on the price before VAT and flags a low one', () => {
    // 89 / 1.21 = 73.55; minus 40 = 33.55, 46 %
    expect(marginOf(89, 40, RULE)).toEqual({
      amount: 33.55,
      pct: 46,
      low: false,
    });
    // 49 / 1.21 = 40.50; minus 40 = 0.50, 1 %
    expect(marginOf(49, 40, RULE)).toEqual({ amount: 0.5, pct: 1, low: true });
    expect(marginOf(0, 10, RULE).low).toBe(true);
  });
});

describe('the cost prices start from', () => {
  it("is the supplier's price today, or else the average purchase cost", () => {
    expect(
      partCost({
        costPrice: '20',
        supplierCost: '17.7686',
        supplierCostStatus: 'OK',
      }),
    ).toBe(17.7686);
    // What was read is not a price to trust when the reference needs review.
    expect(
      partCost({
        costPrice: '20',
        supplierCost: '17',
        supplierCostStatus: 'AMBIGUA',
      }),
    ).toBe(20);
    expect(partCost({ costPrice: '0' })).toBeNull();
    expect(partCost({})).toBeNull();
  });
});
