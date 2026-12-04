import { estimatesFor, tierOf } from './estimated-rates';

const phone = (brand: string, name: string) => tierOf(brand, name, false);

describe('estimated rates', () => {
  it('ranks phones roughly by range', () => {
    expect(phone('Apple', 'iPhone 15 Pro Max')).toBe('premium');
    expect(phone('Apple', 'iPhone 14 Pro')).toBe('premium');
    expect(phone('Apple', 'iPhone 13')).toBe('high');
    expect(phone('Apple', 'iPhone 11 Pro')).toBe('high');
    expect(phone('Apple', 'iPhone XR')).toBe('mid');
    expect(phone('Apple', 'iPhone SE (2022)')).toBe('mid');
    expect(phone('Samsung', 'Galaxy S24 Ultra')).toBe('premium');
    expect(phone('Samsung', 'Galaxy Z Flip 5')).toBe('premium');
    expect(phone('Samsung', 'Galaxy S23')).toBe('high');
    expect(phone('Samsung', 'Galaxy S23 FE')).toBe('mid');
    expect(phone('Samsung', 'Galaxy A54')).toBe('mid');
    expect(phone('Samsung', 'Galaxy A14 5G')).toBe('budget');
    expect(phone('Xiaomi', 'Redmi Note 13 Pro')).toBe('mid');
    expect(phone('Xiaomi', 'Redmi Note 12')).toBe('budget');
    expect(phone('Xiaomi', 'Redmi 9A')).toBe('budget');
    expect(phone('Xiaomi', '14')).toBe('high');
    expect(phone('Xiaomi', '13T')).toBe('mid');
    expect(phone('Google', 'Pixel 8a')).toBe('mid');
    expect(phone('Google', 'Pixel 8 Pro')).toBe('high');
    expect(phone('Motorola', 'Moto G54')).toBe('budget');
    expect(phone('Xiaomi', 'Redmi Note 13 Pro+')).toBe('mid');
    expect(phone('Huawei', 'P30 Lite')).toBe('mid');
    expect(phone('Honor', 'Magic V3')).toBe('premium');
    expect(phone('Unknown brand', 'Phone 1')).toBe('mid');
  });

  it('ranks tablets apart', () => {
    expect(tierOf('Apple', 'iPad Pro 11 M4', true)).toBe('premium');
    expect(tierOf('Apple', 'iPad Air 5', true)).toBe('high');
    expect(tierOf('Apple', 'iPad 9 (2021)', true)).toBe('mid');
    expect(tierOf('Samsung', 'Galaxy Tab A8', true)).toBe('budget');
    expect(tierOf('Samsung', 'Galaxy Tab S9 Ultra', true)).toBe('premium');
  });

  it('prices the usual repairs of a model, more for higher ranges', () => {
    const cheap = estimatesFor({
      brand: 'Samsung',
      name: 'Galaxy A14',
      deviceType: 'movil',
    });
    const dear = estimatesFor({
      brand: 'Apple',
      name: 'iPhone 15 Pro',
      deviceType: 'movil',
    });
    expect(cheap.map((e) => e.repair.category)).toEqual([
      'Pantalla',
      'Batería',
      'Conector de carga',
      'Cámara trasera',
      'Tapa trasera',
    ]);
    cheap.forEach((e, i) => expect(dear[i].price).toBeGreaterThan(e.price));
    const tablet = estimatesFor({
      brand: 'Apple',
      name: 'iPad Air 5',
      deviceType: null,
    });
    expect(tablet.map((e) => e.repair.category)).toEqual([
      'Pantalla',
      'Batería',
    ]);
    expect(
      estimatesFor({ brand: 'HP', name: 'Pavilion', deviceType: 'computador' }),
    ).toEqual([]);
  });
});
