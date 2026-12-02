import { COMMERCIAL_MODELS } from './commercial-models';

const key = (s: string) => s.toLowerCase().replace(/\s+/g, '');

describe('the commercial models loaded into the catalogue', () => {
  it('fit the catalogue and repeat no model within a brand', () => {
    const counts: Record<string, number> = {};
    for (const b of COMMERCIAL_MODELS) {
      const all = [...b.phones, ...(b.tablets ?? [])];
      const keys = all.map(key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const m of all) {
        expect(m.trim()).toBe(m);
        expect(m.length).toBeGreaterThan(0);
        expect(m.length).toBeLessThanOrEqual(50);
      }
      counts[b.brand] = all.length;
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(450);
    expect(Object.keys(counts)).toEqual([
      'Apple',
      'Samsung',
      'Xiaomi',
      'OPPO',
      'realme',
      'Motorola',
      'Huawei',
      'Honor',
      'Google',
      'OnePlus',
    ]);
  });
});
