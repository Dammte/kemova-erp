import {
  b2bOf,
  breakdownOf,
  endIn9,
  marginOf,
  suggestPrice,
  partCost,
} from './pricing';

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

describe('the breakdown of a rate (Daniel, 2026-12-05)', () => {
  const rule = { labourPerHour: 20, minMarginPct: 25, fixedCostPerRepair: 8 };

  it('takes VAT, the part, the bench time and the fixed costs from the price', () => {
    expect(
      breakdownOf(
        119,
        { cost: 37.15, ref: 'PT3108', from: 'tarifa' },
        45,
        rule,
      ),
    ).toEqual({
      price: 119,
      net: 98.35,
      vat: 20.65,
      part: { cost: 37.15, ref: 'PT3108', from: 'tarifa' },
      labour: { minutes: 45, perHour: 20, amount: 15 },
      fixed: 8,
      profit: 38.2,
      pct: 39,
      low: false,
    });
  });

  it('flags a price that leaves too little, and works without part or time', () => {
    const cheap = breakdownOf(
      49,
      { cost: 20, ref: null, from: 'inventario' },
      60,
      rule,
    );
    expect(cheap.profit).toBe(-7.5);
    expect(cheap.low).toBe(true);
    expect(
      breakdownOf(20, null, null, { ...rule, fixedCostPerRepair: 0 }),
    ).toMatchObject({
      part: null,
      labour: null,
      profit: 16.53,
      pct: 100,
    });
  });
});

describe('B2B price', () => {
  it('shows the invoice with VAT and what each side keeps', () => {
    // A 99 € recommended price is 81.82 without VAT.
    const b2b = b2bOf(54, 99, 35);
    expect(b2b).toMatchObject({
      net: 54,
      gross: 65.34,
      storeMargin: 27.82,
      storeMarginPct: 52,
      negative: false,
      kemovaMargin: 19,
    });
  });

  it('flags a B2B price above the recommended one and works without a cost', () => {
    const b2b = b2bOf(90, 99, null);
    expect(b2b.storeMargin).toBe(-8.18);
    expect(b2b.negative).toBe(true);
    expect(b2b.kemovaMargin).toBeNull();
  });
});
