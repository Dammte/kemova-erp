import {
  isLcdFromFactory,
  planScreens,
  type ScreenModel,
  type ScreenRate,
} from './screen-consolidation';

const rate = (
  id: string,
  quality: ScreenRate['quality'],
  available = true,
): ScreenRate => ({ id, quality, available, price: 100 });
const model = (
  name: string,
  rates: ScreenRate[],
  extra: Partial<ScreenModel> = {},
): ScreenModel => ({
  id: name,
  brand: 'Samsung',
  name,
  deviceType: 'movil',
  screenType: 'oled',
  rates,
  ...extra,
});
const kinds = (m: ScreenModel, opts = {}) =>
  planScreens([m], opts).actions.map((a) =>
    [
      a.kind,
      'id' in a ? a.id : a.kind === 'screenType' ? a.to : '',
      'to' in a ? a.to : '',
    ].join(':'),
  );

describe('screen consolidation', () => {
  it('knows which Apple models are LCD from the factory, and never guesses Android', () => {
    const apple = (name: string, deviceType = 'movil') =>
      isLcdFromFactory({ brand: 'Apple', name, deviceType });
    expect(
      [
        'iPhone 11',
        'iPhone XR',
        'iPhone 8 Plus',
        'iPhone SE (2020)',
        'iPad 9 (2021)',
        'iPad Air 4',
      ].every((n) => apple(n, n.startsWith('iPad') ? 'tablet' : 'movil')),
    ).toBe(true);
    expect(
      ['iPhone 11 Pro', 'iPhone 12', 'iPhone X'].some((n) => apple(n)),
    ).toBe(false);
    expect(apple('iPad Pro 13 M4', 'tablet')).toBe(false);
    expect(
      isLcdFromFactory({
        brand: 'Xiaomi',
        name: 'Redmi 12',
        deviceType: 'movil',
      }),
    ).toBe(false);
  });

  it('turns the soft OLED into Oled and the service pack into Original, and hides the rest', () => {
    const m = model('Galaxy A54', [
      rate('c', 'compatible'),
      rate('f', 'oled_flexible'),
      rate('s', 'service_pack'),
    ]);
    expect(kinds(m)).toEqual([
      'relabel:f:oled',
      'relabel:s:original',
      'hide:c:',
    ]);
  });

  it('does not take an LCD/Incell «compatible» for an Oled on an OLED model', () => {
    const m = model('Galaxy A15', [
      rate('c', 'compatible'),
      rate('s', 'service_pack'),
    ]);
    const plan = planScreens([m]);
    // Original is made, but the cheap one stays offered: the model has no Oled.
    expect(
      plan.actions.map((a) => a.kind + ':' + ('id' in a ? a.id : '')),
    ).toEqual(['relabel:s']);
    expect(plan.kept.map((k) => k.rate.id)).toEqual(['c']);
    expect(kinds(m, { hideAll: true })).toEqual([
      'relabel:s:original',
      'hide:c:',
    ]);
  });

  it('on an LCD model the compatible one is the first quality', () => {
    const m = model(
      'iPhone 11',
      [rate('c', 'compatible'), rate('r', 'remanufacturada')],
      { brand: 'Apple' },
    );
    expect(kinds(m)).toEqual([
      'screenType:lcd:lcd',
      'relabel:c:oled',
      'relabel:r:original',
    ]);
  });

  it('leaves alone a model that has only a compatible, and never hides its last price', () => {
    const only = model('Redmi 12', [rate('c', 'compatible')]);
    const plan = planScreens([only], { hideAll: true });
    expect(plan.actions).toEqual([]);
    expect(plan.review).toHaveLength(1);
  });

  it('keeps what is already Oled or Original, and ignores models without screen rates', () => {
    const done = model('Pixel 8', [
      rate('o', 'oled'),
      rate('g', 'original'),
      rate('c', 'compatible'),
    ]);
    expect(kinds(done)).toEqual(['hide:c:']);
    expect(planScreens([model('Nada', [])]).actions).toEqual([]);
  });

  it('turns a compatible screen into the Oled of a model that has none, when asked', () => {
    const m = model('Galaxy S21 Ultra', [
      rate('c', 'compatible'),
      rate('o', 'original'),
    ]);
    expect(kinds(m)).toEqual([]);
    expect(kinds(m, { compatibleAsOled: true })).toEqual(['relabel:c:oled']);
    const only = model('iPad Pro 13 M4', [rate('c', 'compatible')]);
    expect(planScreens([only]).review).toHaveLength(1);
    expect(kinds(only, { compatibleAsOled: true })).toEqual(['relabel:c:oled']);
  });

  it('plans «Pantalla» and «Pantalla + batería» of one LCD model apart, turning it to LCD once', () => {
    const apple = (name: string, rates: ScreenRate[]) =>
      model(name, rates, { id: 'm11', brand: 'Apple', baseName: 'iPhone 11' });
    const plan = planScreens([
      apple('iPhone 11', [rate('a', 'compatible'), rate('b', 'service_pack')]),
      apple('iPhone 11 (pantalla + batería)', [
        rate('c', 'compatible'),
        rate('d', 'service_pack'),
      ]),
    ]);
    expect(plan.actions.filter((a) => a.kind === 'screenType')).toHaveLength(1);
    expect(
      plan.actions
        .filter((a) => a.kind === 'relabel')
        .map((a) => `${a.id}:${a.to}`)
        .sort(),
    ).toEqual(['a:oled', 'b:original', 'c:oled', 'd:original']);
  });
});
