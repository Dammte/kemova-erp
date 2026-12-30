import { ORIGIN, TestContext, createTestApp } from './utils/harness';

interface Row {
  id: string;
  category: string | null;
  quality: string | null;
  price: string;
  estimated: boolean;
  available: boolean;
  description: string | null;
  model: { name: string; brand: string | null } | null;
}

interface Result {
  applied: boolean;
  rows: number;
  newBrands: number;
  newModels: number;
  created: number;
  updated: number;
  unchanged: number;
  hidden: number;
  kept: number;
  changes: { line: number; from: number | null; to: number }[];
  problems: { line: number; message: string }[];
}

const HEADER =
  'marca;modelo;tipo;reparacion;calidad;precio;minutos;tiempo;nota';

/** Tarifas 2026-12-04: the whole price list is loaded from a reviewed CSV. */
describe('Rate import and export («Importar tarifas»)', () => {
  let t: TestContext;
  let sa: string;
  let store: string;

  const get = (cookie: string, url: string) =>
    t.http().get(url).set('Cookie', cookie);
  const upload = (cookie: string, csv: string, apply = false) =>
    t
      .http()
      .post(`/api/services/import${apply ? '?apply=true' : ''}`)
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .attach('file', Buffer.from(csv, 'utf8'), 'tarifas.csv');
  const ratesOf = async (model: string) =>
    ((await get(sa, '/api/services/catalog')).body as Row[]).filter(
      (r) => r.model?.name === model,
    );

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    store = await t.login(t.storeAdmin.email);
    await t
      .http()
      .post('/api/services/estimates')
      .set('Cookie', sa)
      .set('Origin', ORIGIN);
  });
  afterAll(() => t.close());

  const FILE = [
    HEADER,
    'Apple;iPhone 13;movil;Pantalla;Oled;89;45;1 h;Incell PT2024',
    'Apple;iPhone 13;movil;Pantalla;Original;139;45;1 h;PT3108',
    'Apple;iPhone 13;movil;Batería;Compatible;59;30;;',
    'Apple;iPhone 17e;movil;Pantalla;Oled;149;;;',
    'Nothing;Phone (2a);movil;Pantalla;;119;;;',
  ].join('\n');

  it('is for the owner only', async () => {
    expect((await upload(store, FILE)).status).toBe(403);
    expect((await get(store, '/api/services/export')).status).toBe(403);
  });

  it('first says what it would change, and changes nothing', async () => {
    const res = await upload(sa, FILE);
    expect(res.status).toBe(200);
    expect(res.body as Result).toMatchObject({
      applied: false,
      rows: 5,
      newBrands: 1,
      // iPhone 17e and Phone (2a).
      newModels: 2,
      created: 3,
      updated: 2,
      problems: [],
    });
    const screen = (await ratesOf('iPhone 13')).find(
      (r) => r.category === 'Pantalla',
    );
    expect(screen).toMatchObject({ estimated: true, quality: 'oled' });
  });

  it('refuses a file with problems, saying which lines', async () => {
    const bad = `${FILE}\nApple;iPhone 13;movil;Pantalla;china;89;;;`;
    const preview = (await upload(sa, bad)).body as Result;
    expect(preview.problems).toEqual([
      { line: 7, message: 'Calidad desconocida: «china»' },
    ]);
    const res = await upload(sa, bad, true);
    expect(res.status).toBe(400);
    expect((await ratesOf('Phone (2a)')).length).toBe(0);
  });

  it('applies it: real prices, new models, one rate per quality', async () => {
    const res = await upload(sa, FILE, true);
    expect(res.status).toBe(200);
    expect((res.body as Result).applied).toBe(true);
    const iphone = await ratesOf('iPhone 13');
    const screens = iphone
      .filter((r) => r.category === 'Pantalla')
      .map((r) => [r.quality, r.price, r.estimated, r.available]);
    expect(screens).toEqual(
      expect.arrayContaining([
        ['oled', '89.00', false, true],
        ['original', '139.00', false, true],
      ]),
    );
    // The estimated battery without quality became the compatible one.
    const battery = iphone.filter((r) => r.category === 'Batería');
    expect(battery.map((r) => [r.quality, r.price])).toEqual([
      ['compatible', '59.00'],
    ]);
    // Repairs the file does not mention keep their estimated price.
    expect(
      iphone.find((r) => r.category === 'Conector de carga')?.estimated,
    ).toBe(true);
    expect(await ratesOf('Phone (2a)')).toEqual([
      expect.objectContaining({ price: '119.00', quality: null }),
    ]);
    const [nothing]: { name: string }[] = await t.db.query(
      `SELECT b.name FROM model m JOIN brand b ON b.id = m."brandId" WHERE m.name = 'Phone (2a)'`,
    );
    expect(nothing.name).toBe('Nothing');

    // Loading the same file again changes nothing.
    expect((await upload(sa, FILE)).body as Result).toMatchObject({
      created: 0,
      updated: 0,
      unchanged: 5,
    });
  });

  it('exports the price list in the same columns, so it loads back unchanged', async () => {
    const res = await get(sa, '/api/services/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const csv = res.text;
    expect(csv.split('\n')[0]).toBe(
      `\uFEFF${HEADER};orientativo;ref_pieza;coste_pieza;disponible;mercado_min;mercado_max;mercado_mediana;mercado_fiabilidad;mercado_fecha;precio_b2b;visible_b2b;aviso_calidad`,
    );
    expect(csv).toContain(
      'Apple;iPhone 13;movil;Pantalla;original;139,00;45;1 h;PT3108;;;;sí;;;;;;;sí;\n',
    );
    const again = (await upload(sa, csv)).body as Result;
    expect(again.problems).toEqual([]);
    // Estimated rates go out marked «sí» and come back still estimated.
    expect(csv).toMatch(
      /;Conector de carga;;\d+,00;\d+;[^;\n]*;[^;\n]*;sí;;;(sí|no);;;;;;;sí;\n/,
    );
    expect(again).toMatchObject({ created: 0, updated: 0, hidden: 0 });
    expect(again.unchanged).toBe(again.rows);
  });

  it('keeps a rate turned off by hand off when the file is loaded again', async () => {
    const [oled] = (await ratesOf('iPhone 13')).filter(
      (r) => r.quality === 'original',
    );
    const off = await t
      .http()
      .patch(`/api/services/${oled.id}`)
      .set('Cookie', sa)
      .set('Origin', ORIGIN)
      .send({ available: false });
    expect(off.status).toBe(200);

    const csv = (await get(sa, '/api/services/export')).text;
    expect(csv).toContain(';original;139,00;45;1 h;PT3108;;;;no;;;;;;;sí;\n');
    // The export loads back unchanged, and without the column nothing turns on.
    const again = (await upload(sa, csv, true)).body as Result;
    expect(again).toMatchObject({ updated: 0, unchanged: again.rows });
    const old = (
      await upload(
        sa,
        [
          HEADER,
          'Apple;iPhone 13;movil;Pantalla;Original;139;45;1 h;PT3108',
        ].join('\n'),
        true,
      )
    ).body as Result;
    expect(old).toMatchObject({ applied: true, updated: 0, unchanged: 1 });
    const still = (await ratesOf('iPhone 13')).find((r) => r.id === oled.id);
    expect(still?.available).toBe(false);

    // «sí» in the column turns it back on.
    const on = (
      await upload(
        sa,
        [
          `${HEADER};orientativo;ref_pieza;coste_pieza;disponible`,
          'Apple;iPhone 13;movil;Pantalla;Original;139;45;1 h;PT3108;;;;sí',
        ].join('\n'),
        true,
      )
    ).body as Result;
    expect(on).toMatchObject({ applied: true, updated: 1 });
    expect(
      (await ratesOf('iPhone 13')).find((r) => r.id === oled.id)?.available,
    ).toBe(true);
  });

  it('loads the B2B price and the visibility for B2B stores, and shows them in the preview as changes', async () => {
    const head = `${HEADER};orientativo;ref_pieza;coste_pieza;disponible;mercado_min;mercado_max;mercado_mediana;mercado_fiabilidad;mercado_fecha;precio_b2b;visible_b2b;aviso_calidad`;
    const file = (b2b: string, visible: string, note = '') =>
      [
        head,
        `Apple;iPhone 13;movil;Pantalla;Original;139;45;1 h;PT3108;;;;;;;;;;${b2b};${visible};${note}`,
      ].join('\n');
    const bad = (await upload(sa, file('-3', ''))).body as Result;
    expect(bad.problems[0].message).toMatch(/Precio B2B no válido/);
    const badVisible = (await upload(sa, file('', 'quizá'))).body as Result;
    expect(badVisible.problems[0].message).toMatch(/Visible B2B no válido/);
    // The preview already counts it, and changes nothing.
    expect((await upload(sa, file('88,50', 'no'))).body).toMatchObject({
      applied: false,
      updated: 1,
    });
    const [before] = await t.db.query(
      `SELECT "b2bPrice", "b2bVisible" FROM services s JOIN model m ON m.id = s."modelId"
        WHERE m.name = 'iPhone 13' AND s.quality = 'original' AND s.category = 'Pantalla'`,
    );
    expect(before.b2bPrice).toBeNull();
    expect((await upload(sa, file('88,50', 'no'), true)).body).toMatchObject({
      applied: true,
      updated: 1,
    });
    const [after] = await t.db.query(
      `SELECT "b2bPrice", "b2bVisible" FROM services s JOIN model m ON m.id = s."modelId"
        WHERE m.name = 'iPhone 13' AND s.quality = 'original' AND s.category = 'Pantalla'`,
    );
    expect(after).toEqual({ b2bPrice: '88.50', b2bVisible: false });
    // Empty cells leave both as they are; loading it again changes nothing.
    expect((await upload(sa, file('', ''), true)).body).toMatchObject({
      updated: 0,
    });
    expect((await upload(sa, file('88,50', 'no'))).body).toMatchObject({
      updated: 0,
      unchanged: 1,
    });
    // The export writes them, so the file loads back unchanged.
    const csv = (await get(sa, '/api/services/export')).text;
    expect(csv).toContain(
      ';original;139,00;45;1 h;PT3108;;;;sí;;;;;;88,50;no;\n',
    );
    // The notice next to the quality: set, left alone when empty, cleared with «-».
    const noteOf = async () =>
      (
        await t.db.query(
          `SELECT "qualityNote" FROM services s JOIN model m ON m.id = s."modelId"
            WHERE m.name = 'iPhone 13' AND s.quality = 'original' AND s.category = 'Pantalla'`,
        )
      )[0].qualityNote as string | null;
    expect(
      (await upload(sa, file('', '', 'x'.repeat(31)))).body.problems[0].message,
    ).toMatch(/demasiado largo/);
    await upload(sa, file('', '', 'remanufacturada'), true);
    expect(await noteOf()).toBe('remanufacturada');
    await upload(sa, file('', '', ''), true);
    expect(await noteOf()).toBe('remanufacturada');
    expect((await get(sa, '/api/services/export')).text).toContain(
      ';88,50;no;remanufacturada\n',
    );
    await upload(sa, file('', '', '-'), true);
    expect(await noteOf()).toBeNull();
    // A store cannot load a price list.
    expect((await upload(store, file('50', ''), true)).status).toBe(403);
  });
});
