import { CommissionType } from '../stores/entities/store.entity';
import {
  commissionFor,
  NO_COMMISSION,
  recountedCommission,
  ruleText,
} from './commission';

const store = (type: CommissionType | null, value: string | null) => ({
  isMain: false,
  commissionType: type,
  commissionValue: value,
});

describe('commissionFor', () => {
  it("takes the percentage of the order's price", () => {
    expect(
      commissionFor(store(CommissionType.PERCENT, '15.00'), {
        totalPrice: '129.00',
      }),
    ).toEqual({
      commissionType: 'percent',
      commissionValue: '15.00',
      commissionAmount: '19.35',
    });
  });

  it('rounds to the cent', () => {
    expect(
      commissionFor(store(CommissionType.PERCENT, '12.50'), {
        totalPrice: 59.99,
      }).commissionAmount,
    ).toBe('7.50');
  });

  it('pays a fixed amount per device, never more than the price', () => {
    const fixed = (price: number) =>
      commissionFor(store(CommissionType.FIXED, '20.00'), { totalPrice: price })
        .commissionAmount;
    expect(fixed(129)).toBe('20.00');
    expect(fixed(15)).toBe('15.00');
    expect(fixed(0)).toBe('0.00');
  });

  it('a warranty claim earns nothing', () => {
    expect(
      commissionFor(store(CommissionType.FIXED, '8.00'), {
        totalPrice: 0,
        warrantyOfId: 'x',
      }).commissionAmount,
    ).toBe('0.00');
  });

  it('the workshop and stores without commission get none', () => {
    expect(
      commissionFor(
        { ...store(CommissionType.PERCENT, '15.00'), isMain: true },
        { totalPrice: 100 },
      ),
    ).toEqual(NO_COMMISSION);
    expect(commissionFor(store(null, null), { totalPrice: 100 })).toEqual(
      NO_COMMISSION,
    );
  });
});

describe('a lower commission on cheap repairs (Daniel, 2026-12-10)', () => {
  const tiered = {
    ...store(CommissionType.PERCENT, '30.00'),
    commissionLowBelow: '40.00',
    commissionLowType: CommissionType.PERCENT,
    commissionLowValue: '25.00',
  };

  it('takes the low rule under the threshold and the normal one from it up', () => {
    expect(commissionFor(tiered, { totalPrice: '39.99' })).toEqual({
      commissionType: 'percent',
      commissionValue: '25.00',
      commissionAmount: '10.00',
    });
    expect(commissionFor(tiered, { totalPrice: '40.00' })).toEqual({
      commissionType: 'percent',
      commissionValue: '30.00',
      commissionAmount: '12.00',
    });
  });

  it("can be a fixed amount, and the order's own commission still wins", () => {
    const fixed = {
      ...tiered,
      commissionLowType: CommissionType.FIXED,
      commissionLowValue: '5.00',
    };
    expect(commissionFor(fixed, { totalPrice: 20 }).commissionAmount).toBe(
      '5.00',
    );
    expect(
      commissionFor(fixed, {
        totalPrice: 20,
        commissionOverrideType: CommissionType.FIXED,
        commissionOverrideValue: '8.00',
      }).commissionAmount,
    ).toBe('8.00');
  });

  it('needs the store to have a normal commission', () => {
    expect(
      commissionFor(
        { ...tiered, commissionType: null, commissionValue: null },
        {
          totalPrice: 20,
        },
      ),
    ).toEqual(NO_COMMISSION);
  });
});

describe("an order's own commission", () => {
  it('wins over the store one, even for a store without commission', () => {
    const own = {
      commissionOverrideType: CommissionType.FIXED,
      commissionOverrideValue: '10.00',
    };
    expect(
      commissionFor(store(CommissionType.PERCENT, '15.00'), {
        totalPrice: 100,
        ...own,
      }),
    ).toEqual({
      commissionType: CommissionType.FIXED,
      commissionValue: '10.00',
      commissionAmount: '10.00',
    });
    expect(
      commissionFor(store(null, null), { totalPrice: 100, ...own })
        .commissionAmount,
    ).toBe('10.00');
    expect(
      commissionFor(
        { ...store(null, null), isMain: true },
        { totalPrice: 100, ...own },
      ),
    ).toEqual(NO_COMMISSION);
  });

  it('recounts the frozen rule when the price changes', () => {
    const frozen = {
      commissionType: CommissionType.FIXED,
      commissionValue: '20.00',
    };
    expect(recountedCommission({ ...frozen, totalPrice: 0 })).toBe('0.00');
    expect(recountedCommission({ ...frozen, totalPrice: 59 })).toBe('20.00');
    expect(recountedCommission({ totalPrice: 59 })).toBeNull();
  });

  it('says the rule for the history', () => {
    expect(ruleText({ type: CommissionType.FIXED, value: '20.00' })).toBe(
      '20,00 €',
    );
    expect(ruleText({ type: CommissionType.PERCENT, value: '12.50' })).toBe(
      '12,5 %',
    );
    expect(ruleText(null)).toBe('sin comisión');
  });
});
