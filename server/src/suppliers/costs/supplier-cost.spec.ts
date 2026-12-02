import { costFrom, untilNext } from './supplier-cost';

const p = (ref: string | null, price: string | null) => ({
  name: `p ${ref}`,
  ref,
  price,
  url: `https://b2b.test/${ref}`,
  imageUrl: null,
});

describe('the cost a supplier search gives', () => {
  it('takes the price of the products with exactly that reference', () => {
    expect(
      costFrom([p('PT17051', '9'), p('pt 1705', '17.7686')], 'PT1705'),
    ).toEqual({
      status: 'OK',
      cost: '17.7686',
    });
  });

  it('accepts a reference shared by products with one price', () => {
    expect(
      costFrom([p('3D001', '1.0331'), p('3D001', '1.0331')], '3D001'),
    ).toEqual({
      status: 'OK',
      cost: '1.0331',
    });
  });

  it('says why when there is no single price', () => {
    expect(costFrom([p('PT2', '1')], 'PT1')).toEqual({
      status: 'NO_ENCONTRADA',
      cost: null,
    });
    expect(costFrom([p('PT1', null)], 'PT1')).toEqual({
      status: 'SIN_PRECIO',
      cost: null,
    });
    expect(
      costFrom([p('PT1', '1'), p('PT1', '2'), p('PT1', null)], 'PT1'),
    ).toEqual({
      status: 'AMBIGUA',
      cost: null,
    });
  });

  it('waits until the next run time, today or tomorrow', () => {
    const at = (h: number, m: number) => new Date(2026, 11, 2, h, m, 0, 0);
    expect(untilNext(at(1, 0), 3, 30)).toBe(150 * 60_000);
    expect(untilNext(at(3, 30), 3, 30)).toBe(24 * 3600_000);
    expect(untilNext(at(18, 0), 3, 30)).toBe(9.5 * 3600_000);
  });
});
