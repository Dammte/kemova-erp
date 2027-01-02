import { expenseBreakdown, monthsBetween } from './finance.service';

describe('monthsBetween', () => {
  it('lists every month from the first to the last, across years', () => {
    expect(monthsBetween('2026-11', '2027-02')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
    expect(monthsBetween('2026-05', '2026-05')).toEqual(['2026-05']);
    expect(monthsBetween('2026-06', '2026-05')).toEqual([]);
  });
});

describe('expenseBreakdown', () => {
  it('splits a 400 € rent with 21 % VAT and 19 % IRPF', () => {
    expect(
      expenseBreakdown({ amount: '400.00', vatPct: 21, irpfPct: 19 }),
    ).toEqual({ base: 40000, vat: 8400, withheld: 7600, toSupplier: 40800 });
  });

  it('splits 392,16 € the same way as the invoice', () => {
    expect(
      expenseBreakdown({ amount: '392.16', vatPct: 21, irpfPct: 19 }),
    ).toEqual({ base: 39216, vat: 8235, withheld: 7451, toSupplier: 40000 });
  });

  it('changes nothing without withholding', () => {
    expect(
      expenseBreakdown({ amount: '400.00', vatPct: 21, irpfPct: 0 }),
    ).toEqual({ base: 40000, vat: 8400, withheld: 0, toSupplier: 48400 });
  });
});
