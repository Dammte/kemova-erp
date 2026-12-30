import { b2bAmounts, b2bGrossCents, kemovaCents } from './b2b';
import { OrderLineKind } from './entities/order-line.entity';
import { CommissionType } from '../stores/entities/store.entity';

const line = (
  unitPrice: number,
  b2bUnitPrice: number | null,
  quantity = 1,
  kind = OrderLineKind.SERVICE,
) => ({ kind, unitPrice, quantity, b2bUnitPrice });
const percent = (value: string) => () => ({
  type: CommissionType.PERCENT,
  value,
});

describe('B2B order amounts', () => {
  it('adds VAT to the B2B price, rounded to the cent', () => {
    expect(b2bGrossCents(54)).toBe(6534);
    expect(b2bGrossCents('54.01')).toBe(6535);
  });

  it('invoices the B2B price of every line, whatever the store charged', () => {
    const lines = [line(99, 54), line(40, 20, 2)];
    // (54 + 40) × 1.21 = 113.74.
    expect(kemovaCents({ totalPrice: 139 }, lines, percent('15'))).toBe(11374);
    // The store charged 120 instead of 139: Kemova still invoices the same.
    expect(kemovaCents({ totalPrice: 120 }, lines, percent('15'))).toBe(11374);
  });

  it('applies the fallback commission only to the lines with no B2B price', () => {
    const lines = [line(99, 54), line(100, null)];
    // 65.34 + (100 - 15 % of 100) = 150.34.
    expect(kemovaCents({ totalPrice: 199 }, lines, percent('15'))).toBe(15034);
    // Without a fallback rule the whole line goes to Kemova.
    expect(kemovaCents({ totalPrice: 199 }, lines, () => null)).toBe(16534);
  });

  it('ignores «Ajuste» lines and charges nothing on a warranty claim', () => {
    const lines = [line(99, 54), line(-20, null, 1, OrderLineKind.ADJUSTMENT)];
    expect(kemovaCents({ totalPrice: 79 }, lines, percent('15'))).toBe(6534);
    expect(
      kemovaCents({ totalPrice: 0, warrantyOfId: 'x' }, lines, percent('15')),
    ).toBe(0);
  });

  it('gives the store what is left, negative when it charged less than the B2B price', () => {
    const lines = [line(99, 54)];
    expect(b2bAmounts({ totalPrice: 99 }, lines, percent('15'))).toEqual({
      kemovaAmount: '65.34',
      commissionAmount: '33.66',
    });
    expect(b2bAmounts({ totalPrice: 60 }, lines, percent('15'))).toEqual({
      kemovaAmount: '65.34',
      commissionAmount: '-5.34',
    });
  });
});
