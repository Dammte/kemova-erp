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
  it('takes the percentage of what the customer paid', () => {
    expect(
      commissionFor(store(CommissionType.PERCENT, '15.00'), {
        amountPaid: '129.00',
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
        amountPaid: 59.99,
      }).commissionAmount,
    ).toBe('7.50');
  });

  it('pays a fixed amount per device, never more than was charged', () => {
    const fixed = (paid: number) =>
      commissionFor(store(CommissionType.FIXED, '20.00'), { amountPaid: paid })
        .commissionAmount;
    expect(fixed(129)).toBe('20.00');
    expect(fixed(15)).toBe('15.00');
    expect(fixed(0)).toBe('0.00');
  });

  it('a warranty claim earns nothing', () => {
    expect(
      commissionFor(store(CommissionType.FIXED, '8.00'), {
        amountPaid: 0,
        warrantyOfId: 'x',
      }).commissionAmount,
    ).toBe('0.00');
  });

  it('the workshop and stores without commission get none', () => {
    expect(
      commissionFor(
        { ...store(CommissionType.PERCENT, '15.00'), isMain: true },
        { amountPaid: 100 },
      ),
    ).toEqual(NO_COMMISSION);
    expect(commissionFor(store(null, null), { amountPaid: 100 })).toEqual(
      NO_COMMISSION,
    );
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
        amountPaid: 100,
        ...own,
      }),
    ).toEqual({
      commissionType: CommissionType.FIXED,
      commissionValue: '10.00',
      commissionAmount: '10.00',
    });
    expect(
      commissionFor(store(null, null), { amountPaid: 100, ...own })
        .commissionAmount,
    ).toBe('10.00');
    expect(
      commissionFor(
        { ...store(null, null), isMain: true },
        { amountPaid: 100, ...own },
      ),
    ).toEqual(NO_COMMISSION);
  });

  it('recounts the frozen rule with what is paid later', () => {
    const frozen = {
      commissionType: CommissionType.FIXED,
      commissionValue: '20.00',
    };
    expect(recountedCommission({ ...frozen, amountPaid: 0 })).toBe('0.00');
    expect(recountedCommission({ ...frozen, amountPaid: 59 })).toBe('20.00');
    expect(recountedCommission({ amountPaid: 59 })).toBeNull();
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
