import { stripOwnerOnly } from './owner-only-fields.interceptor';

describe('stripOwnerOnly', () => {
  it('drops the cost fields at any depth, in arrays and objects', () => {
    const body = {
      id: 1,
      services: [{ price: '99.00', partCost: '12.00', partRef: 'X' }],
      nested: { a: { labourMinutes: 30, keep: true } },
    };
    expect(stripOwnerOnly(body)).toEqual({
      id: 1,
      services: [{ price: '99.00' }],
      nested: { a: { keep: true } },
    });
  });

  it('does not touch the original and returns clean data as it came', () => {
    const dirty = { partCost: '1', price: 2 };
    stripOwnerOnly(dirty);
    expect(dirty).toEqual({ partCost: '1', price: 2 });

    const clean = { a: [{ b: 1 }], when: new Date(0) };
    expect(stripOwnerOnly(clean)).toBe(clean);
  });

  it('keeps dates, nulls and class instances intact', () => {
    class Row {
      price = '5.00';
      partRef = 'Y';
    }
    const when = new Date(0);
    const out = stripOwnerOnly({ when, nothing: null, row: new Row() }) as {
      when: Date;
      nothing: null;
      row: Row;
    };
    expect(out.when).toBe(when);
    expect(out.nothing).toBeNull();
    expect(out.row).toBeInstanceOf(Row);
    expect(out.row).toEqual({ price: '5.00' });
  });

  it('survives circular references', () => {
    const a: Record<string, unknown> = { partCost: '1' };
    a.self = a;
    expect(() => stripOwnerOnly(a)).not.toThrow();
  });
});
