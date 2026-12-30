import { ORIGIN, TestContext, createTestApp } from './utils/harness';

interface Rate {
  name: string;
  price: string;
  quality: string | null;
  model: { name: string; brand: string | null } | null;
  stock: { units: number; low: boolean } | null;
  margin: { amount: number; pct: number; low: boolean } | null;
  b2b: {
    net: number;
    gross: number;
    storeMargin: number;
    negative: boolean;
    kemovaMargin: number | null;
  } | null;
  breakdown: {
    net: number;
    part: { cost: number; ref: string | null; from: string } | null;
    labour: { minutes: number; amount: number } | null;
    fixed: number;
    profit: number;
    pct: number;
  } | null;
}

describe('Price list (tarifas)', () => {
  let t: TestContext;
  let sa: string;
  let store: string;

  const send = (
    method: 'post' | 'patch' | 'put' | 'delete',
    cookie: string,
    url: string,
    body: object = {},
  ) =>
    t
      .http()
      [method](url)
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .send(body);
  const rates = async (q: string, cookie = sa) =>
    (
      await t
        .http()
        .get(`/api/services/rates?q=${encodeURIComponent(q)}`)
        .set('Cookie', cookie)
    ).body as Rate[];
  const brief = (r: Rate) => [r.name, r.quality, r.model?.name ?? null];

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    store = await t.login(t.storeAdmin.email);

    const samsung = (await send('post', sa, '/api/brands', { name: 'Samsung' }))
      .body.id;
    const a54 = (
      await send('post', sa, '/api/models', {
        name: 'Galaxy A54',
        brandId: samsung,
      })
    ).body.id;
    const part = (
      await send('post', sa, '/api/inventory', {
        sku: 'BAT-A54-C',
        name: 'Batería Galaxy A54 compatible',
        stock: 2,
        minimalStock: 2,
        costPrice: '20',
      })
    ).body.id;
    const add = (body: object) =>
      send('post', sa, '/api/services', {
        available: true,
        description: '',
        ...body,
      });
    const first = await add({
      name: 'Batería Galaxy A54',
      category: 'Batería',
      price: 55,
      estimatedTime: '1 h',
      modelId: a54,
      quality: 'compatible',
      inventoryId: part,
    });
    expect(first.body).toMatchObject({ quality: 'compatible' });
    await add({
      name: 'Batería Galaxy A54',
      category: 'Batería',
      price: 79,
      modelId: a54,
      quality: 'original',
    });
    await add({
      name: 'Conector de carga Galaxy A54',
      category: 'Conector',
      price: 45,
      modelId: a54,
    });
    await add({
      name: 'Batería genérica',
      category: 'Batería',
      price: 30,
      available: false,
    });
  });
  afterAll(() => t.close());

  it('finds rates by any mix of service, model and brand, ignoring accents and case', async () => {
    expect((await rates('bateria a54')).map(brief)).toEqual([
      ['Batería Galaxy A54', 'compatible', 'Galaxy A54'],
      ['Batería Galaxy A54', 'original', 'Galaxy A54'],
    ]);
    expect((await rates('SAMSUNG conector')).map(brief)).toEqual([
      ['Conector de carga Galaxy A54', null, 'Galaxy A54'],
    ]);
    expect((await rates('bateria a54'))[0].model?.brand).toBe('Samsung');
  });

  it('leaves out services that are not available, and needs something to search', async () => {
    expect((await rates('generica')).length).toBe(0);
    expect(await rates('  ')).toEqual([]);
  });

  it('lists every available rate for the matrix, stock for SUPER_ADMIN only', async () => {
    const all = async (cookie: string) =>
      (await t.http().get('/api/services/rates/all').set('Cookie', cookie))
        .body as Rate[];
    const bySa = await all(sa);
    expect(bySa.map(brief)).toEqual([
      ['Batería Galaxy A54', 'compatible', 'Galaxy A54'],
      ['Batería Galaxy A54', 'original', 'Galaxy A54'],
      ['Conector de carga Galaxy A54', null, 'Galaxy A54'],
      // The seeded check-up: a general rate, for no model.
      ['Revisión', null, null],
    ]);
    expect(bySa[0].stock).toEqual({ units: 2, low: true });
    const byStore = await all(store);
    expect(byStore.map(brief)).toEqual(bySa.map(brief));
    expect(byStore.every((r) => r.stock === null)).toBe(true);
  });

  it('shows the linked part stock to SUPER_ADMIN only', async () => {
    const [compatible, original] = await rates('bateria a54');
    expect(compatible.stock).toEqual({ units: 2, low: true });
    expect(original.stock).toBeNull();
    const seenByStore = await rates('bateria a54', store);
    expect(seenByStore.map(brief)).toEqual(
      (await rates('bateria a54')).map(brief),
    );
    expect(seenByStore.every((r) => r.stock === null)).toBe(true);
  });

  it('gives SUPER_ADMIN the margin left after VAT and the part, by its rule', async () => {
    const [compatible, original] = await rates('bateria a54');
    // 55 / 1.21 = 45.45; minus the part's 20 = 25.45, 56 % of 45.45.
    expect(compatible.margin).toEqual({ amount: 25.45, pct: 56, low: false });
    expect(original.margin).toBeNull();
    expect(
      (await rates('bateria a54', store)).every((r) => r.margin === null),
    ).toBe(true);

    const get = (cookie: string) =>
      t.http().get('/api/services/pricing').set('Cookie', cookie);
    expect((await get(sa)).body).toEqual({
      labourPerHour: 30,
      partMarkupPct: 30,
      minMarginPct: 25,
      fixedCostPerRepair: 0,
    });
    expect((await get(store)).status).toBe(403);
    const rule = { labourPerHour: 35.5, partMarkupPct: 40, minMarginPct: 60 };
    expect(
      (await send('put', store, '/api/services/pricing', rule)).status,
    ).toBe(403);
    const bad = await send('put', sa, '/api/services/pricing', {
      ...rule,
      minMarginPct: 120,
    });
    expect(bad.status).toBe(400);
    const saved = await send('put', sa, '/api/services/pricing', rule);
    expect(saved.body).toEqual({ ...rule, fixedCostPerRepair: 0 });
    expect((await rates('bateria a54'))[0].margin).toMatchObject({ low: true });
    await send('put', sa, '/api/services/pricing', {
      labourPerHour: 30,
      partMarkupPct: 30,
      minMarginPct: 25,
    });
  });

  it("works the margin out from the supplier's price today, when it was read", async () => {
    await t.db.query(
      `UPDATE inventory SET "supplierCost" = 15, "supplierCostStatus" = 'OK' WHERE sku = 'BAT-A54-C'`,
    );
    // 55 / 1.21 = 45.45; minus today's 15 = 30.45, 67 % of 45.45.
    expect((await rates('bateria a54'))[0].margin).toEqual({
      amount: 30.45,
      pct: 67,
      low: false,
    });
    // A reference to review is not trusted: back to the purchases' 20.
    await t.db.query(
      `UPDATE inventory SET "supplierCostStatus" = 'AMBIGUA' WHERE sku = 'BAT-A54-C'`,
    );
    expect((await rates('bateria a54'))[0].margin).toMatchObject({
      amount: 25.45,
    });
    await t.db.query(
      `UPDATE inventory SET "supplierCost" = NULL, "supplierCostStatus" = NULL WHERE sku = 'BAT-A54-C'`,
    );
  });

  it('breaks the price down for SUPER_ADMIN: part, bench time, fixed costs and profit', async () => {
    await send('put', sa, '/api/services/pricing', {
      labourPerHour: 20,
      partMarkupPct: 30,
      minMarginPct: 25,
      fixedCostPerRepair: 8,
    });
    // Without a stock part, the part the rate was priced with (Importar tarifas).
    await t.db.query(
      `UPDATE services SET "partRef" = 'BT0999', "partCost" = 30, "labourMinutes" = 30
        WHERE name = 'Batería Galaxy A54' AND quality = 'original'`,
    );
    const [compatible, original] = await rates('bateria a54');
    // 79 / 1.21 = 65.29; minus 30 of part, 10 of bench time and 8 fixed = 17.29.
    expect(original.breakdown).toMatchObject({
      net: 65.29,
      part: { cost: 30, ref: 'BT0999', from: 'tarifa' },
      labour: { minutes: 30, amount: 10 },
      fixed: 8,
      profit: 17.29,
      pct: 26,
    });
    // The linked stock part wins over the rate's own.
    expect(compatible.breakdown?.part).toEqual({
      cost: 20,
      ref: null,
      from: 'inventario',
    });
    expect(
      (await rates('bateria a54', store)).every((r) => r.breakdown === null),
    ).toBe(true);
    // A rule saved without the fixed costs keeps them.
    await send('put', sa, '/api/services/pricing', {
      labourPerHour: 30,
      partMarkupPct: 30,
      minMarginPct: 25,
    });
    expect(
      (await t.http().get('/api/services/pricing').set('Cookie', sa)).body,
    ).toMatchObject({ fixedCostPerRepair: 8 });
    await send('put', sa, '/api/services/pricing', {
      labourPerHour: 30,
      partMarkupPct: 30,
      minMarginPct: 25,
      fixedCostPerRepair: 0,
    });
  });

  it('offers screens in two qualities only: Oled and Original', async () => {
    const screen = (quality: string | null, extra: object = {}) =>
      send('post', sa, '/api/services', {
        name: 'Cambio de pantalla',
        category: 'Pantalla',
        description: '',
        price: 99,
        quality,
        ...extra,
      });
    const refused = await screen('compatible');
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body.message)).toContain(
      'solo hay dos calidades',
    );
    expect((await screen('service_pack')).status).toBe(400);
    // «Pantalla + batería» carries the screen, so it has the same two qualities.
    const bundle = (quality: string) =>
      send('post', sa, '/api/services', {
        name: 'Cambio de pantalla y batería',
        category: 'Pantalla + batería',
        description: '',
        price: 149,
        quality,
      });
    expect((await bundle('compatible')).status).toBe(400);
    expect((await bundle('oled')).status).toBe(201);
    expect((await screen('oled')).status).toBe(201);
    expect((await screen('original')).status).toBe(201);
    // Another repair keeps every quality, and an old screen may exist turned off.
    expect(
      (
        await send('post', sa, '/api/services', {
          name: 'Batería X',
          category: 'Batería',
          description: '',
          price: 59,
          quality: 'compatible_premium',
        })
      ).status,
    ).toBe(201);
    const hidden = await screen('compatible', { available: false });
    expect(hidden.status).toBe(201);
    // It cannot be offered again, neither by editing nor in bulk.
    expect(
      (
        await send('patch', sa, `/api/services/${hidden.body.id}`, {
          available: true,
        })
      ).status,
    ).toBe(400);
    await send('patch', sa, '/api/services/availability', {
      ids: [hidden.body.id],
      available: true,
    });
    expect(
      (await t.http().get(`/api/services/${hidden.body.id}`).set('Cookie', sa))
        .body.available,
    ).toBe(false);
    // Its price can still be corrected while it stays off.
    expect(
      (
        await send('patch', sa, `/api/services/${hidden.body.id}`, {
          price: 105,
        })
      ).status,
    ).toBe(200);
  });

  it('keeps the public market prices of a rate for the owner only', async () => {
    const list = (await t.http().get('/api/services').set('Cookie', sa))
      .body as { id: string; name: string; quality: string | null }[];
    const id = list.find(
      (s) => s.name === 'Batería Galaxy A54' && s.quality === 'original',
    )?.id;
    expect(
      (
        await send('patch', sa, `/api/services/${id}`, {
          marketMin: 49,
          marketMax: 65,
          marketMedian: 51.5,
          marketEvidence: 'orientativa',
          marketCheckedAt: '2026-12-15',
        })
      ).status,
    ).toBe(200);
    const read = (await t.http().get(`/api/services/${id}`).set('Cookie', sa))
      .body;
    expect(read).toMatchObject({
      marketMin: '49.00',
      marketMax: '65.00',
      marketMedian: '51.50',
      marketEvidence: 'orientativa',
      marketCheckedAt: '2026-12-15',
    });
    const asStore = (
      await t.http().get(`/api/services/${id}`).set('Cookie', store)
    ).body;
    expect(Object.keys(asStore).filter((k) => k.startsWith('market'))).toEqual(
      [],
    );
    expect(
      (await send('patch', sa, `/api/services/${id}`, { marketMin: -1 }))
        .status,
    ).toBe(400);
    expect(
      (
        await send('patch', sa, `/api/services/${id}`, {
          marketEvidence: 'seguro',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send('patch', sa, `/api/services/${id}`, {
          marketCheckedAt: '15/12/2026',
        })
      ).status,
    ).toBe(400);
    // The export carries them, so a copy can be loaded back.
    const csv = (await t.http().get('/api/services/export').set('Cookie', sa))
      .text;
    expect(csv).toContain(';49,00;65,00;51,50;orientativa;2026-12-15');
  });

  it('lets SUPER_ADMIN type the part cost by hand, and that cost wins over the stock part', async () => {
    const list = (await t.http().get('/api/services').set('Cookie', sa))
      .body as { id: string; name: string; quality: string | null }[];
    const id = list.find(
      (s) => s.name === 'Batería Galaxy A54' && s.quality === 'compatible',
    )?.id;
    expect(id).toBeDefined();
    const costOf = async () =>
      (await rates('bateria a54')).find((r) => r.quality === 'compatible')
        ?.breakdown?.part;
    // Typed without the flag, the linked stock part still wins.
    expect(
      (
        await send('patch', sa, `/api/services/${id}`, {
          partRef: ' BT0123 ',
          partCost: 25.5,
        })
      ).status,
    ).toBe(200);
    expect(await costOf()).toMatchObject({ cost: 20, from: 'inventario' });
    // With the flag, the typed cost wins and its reference shows.
    await send('patch', sa, `/api/services/${id}`, { partCostManual: true });
    expect(await costOf()).toEqual({
      cost: 25.5,
      ref: 'BT0123',
      from: 'tarifa',
    });
    const read = (await t.http().get(`/api/services/${id}`).set('Cookie', sa))
      .body;
    expect(read).toMatchObject({
      partRef: 'BT0123',
      partCost: '25.50',
      partCostManual: true,
    });
    // A store neither writes nor reads any of it.
    expect(
      (await send('patch', store, `/api/services/${id}`, { partCost: 1 }))
        .status,
    ).toBe(403);
    const asStore = (
      await t.http().get(`/api/services/${id}`).set('Cookie', store)
    ).body;
    for (const k of ['partRef', 'partCost', 'partCostManual']) {
      expect(asStore).not.toHaveProperty(k);
    }
    // Bad values are refused.
    expect(
      (await send('patch', sa, `/api/services/${id}`, { partCost: -1 })).status,
    ).toBe(400);
    expect(
      (await send('patch', sa, `/api/services/${id}`, { partCost: 1.234 }))
        .status,
    ).toBe(400);
    // Clearing the cost gives the stock part back.
    await send('patch', sa, `/api/services/${id}`, { partCost: null });
    expect(await costOf()).toMatchObject({ cost: 20, from: 'inventario' });
  });

  it('keeps the B2B price of a rate private and works out what it leaves each side', async () => {
    const list = (await t.http().get('/api/services').set('Cookie', sa))
      .body as { id: string; name: string; quality: string | null }[];
    const id = list.find(
      (s) => s.name === 'Batería Galaxy A54' && s.quality === 'compatible',
    )!.id;
    const row = async (cookie = sa) =>
      (await rates('bateria a54', cookie)).find(
        (r) => r.quality === 'compatible',
      )!;
    expect((await row()).b2b).toBeNull();
    expect(
      (await send('patch', sa, `/api/services/${id}`, { b2bPrice: 40 })).status,
    ).toBe(200);
    const price = Number((await row()).price);
    const b2b = (await row()).b2b!;
    expect(b2b.net).toBe(40);
    expect(b2b.gross).toBe(48.4);
    expect(b2b.storeMargin).toBe(Math.round((price / 1.21 - 40) * 100) / 100);
    expect(b2b.kemovaMargin).toBe(20); // 40 - the stock part's 20
    expect(
      (await t.http().get(`/api/services/${id}`).set('Cookie', sa)).body,
    ).toMatchObject({ b2bPrice: '40.00' });
    // Priced above the recommended price, the store would lose money.
    await send('patch', sa, `/api/services/${id}`, { b2bPrice: 5000 });
    expect((await row()).b2b!.negative).toBe(true);
    // A store neither writes nor reads it, here or in the price list.
    expect(
      (await send('patch', store, `/api/services/${id}`, { b2bPrice: 1 }))
        .status,
    ).toBe(403);
    expect(
      (await t.http().get(`/api/services/${id}`).set('Cookie', store)).body,
    ).not.toHaveProperty('b2bPrice');
    expect(await row(store)).not.toHaveProperty('b2bPrice');
    expect((await row(store)).b2b).toBeNull();
    // Bad values are refused; clearing it takes the rate out of the B2B list.
    for (const bad of [-1, 1.234]) {
      expect(
        (await send('patch', sa, `/api/services/${id}`, { b2bPrice: bad }))
          .status,
      ).toBe(400);
    }
    await send('patch', sa, `/api/services/${id}`, { b2bPrice: null });
    expect((await row()).b2b).toBeNull();
  });

  it('keeps the bench time of a rate', async () => {
    const all = (await t.http().get('/api/services').set('Cookie', sa))
      .body as { id: string; name: string }[];
    const id = all.find((s) => s.name === 'Batería Galaxy A54')!.id;
    expect(
      (await send('patch', sa, `/api/services/${id}`, { labourMinutes: 45 }))
        .body,
    ).toMatchObject({ labourMinutes: 45 });
    expect(
      (await send('patch', sa, `/api/services/${id}`, { labourMinutes: -1 }))
        .status,
    ).toBe(400);
  });

  it('rejects an unknown quality and lets only SUPER_ADMIN change the price list', async () => {
    const bad = await send('post', sa, '/api/services', {
      name: 'X',
      description: '',
      price: 1,
      quality: 'premium',
    });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body.message)).toContain(
      'La calidad de la pieza no es válida',
    );
    // The finer qualities of a part are accepted (tarifas 2026-12-04).
    const oled = await send('post', sa, '/api/services', {
      name: 'Pantalla OLED',
      description: '',
      price: 139,
      quality: 'oled_flexible',
    });
    expect(oled.status).toBe(201);
    expect(oled.body).toMatchObject({ quality: 'oled_flexible' });
    expect(
      (await send('post', store, '/api/services', { name: 'X', price: 1 }))
        .status,
    ).toBe(403);
    const [first] = await rates('conector');
    const id = (
      await t.http().get('/api/services').set('Cookie', sa)
    ).body.find((s: { name: string }) => s.name === first.name).id as string;
    expect(
      (await send('patch', store, `/api/services/${id}`, { price: 1 })).status,
    ).toBe(403);
    expect((await send('delete', store, `/api/services/${id}`)).status).toBe(
      403,
    );
    expect(
      (await send('patch', sa, `/api/services/${id}`, { modelId: null }))
        .status,
    ).toBe(200);
    expect((await rates('conector'))[0].model).toBeNull();
  });

  it('lists the whole catalog, withdrawn services included, with the part for partners only', async () => {
    interface Row {
      name: string;
      available: boolean;
      quality: string | null;
      model: { brand: string | null } | null;
      part: { sku: string } | null;
    }
    const catalog = async (cookie: string) =>
      (await t.http().get('/api/services/catalog').set('Cookie', cookie))
        .body as Row[];
    const all = await catalog(sa);
    const generic = all.find((r) => r.name === 'Batería genérica');
    expect(generic?.available).toBe(false);
    const linked = all.find((r) => r.quality === 'compatible');
    expect(linked?.part?.sku).toBe('BAT-A54-C');
    expect(linked?.model?.brand).toBe('Samsung');
    const forStore = await catalog(store);
    expect(forStore.length).toBe(all.length);
    expect(forStore.every((r) => r.part === null)).toBe(true);
  });

  it('keeps a withdrawn service withdrawn when a PATCH does not mention it', async () => {
    const id = (
      await t.http().get('/api/services/catalog').set('Cookie', sa)
    ).body.find((s: { name: string }) => s.name === 'Batería genérica')
      .id as string;
    const res = await send('patch', sa, `/api/services/${id}`, { price: 32 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ available: false });
    expect((await rates('generica')).length).toBe(0);
  });

  it('deletes only a rate nobody used; a used one is only withdrawn', async () => {
    const add = async (name: string) =>
      (
        await send('post', sa, '/api/services', {
          name,
          description: '',
          price: 30,
          available: true,
        })
      ).body.id as string;
    const unused = await add('Limpieza de altavoz');
    const used = await add('Cambio de lente');
    const clientId = (
      await send('post', sa, '/api/clients', { firstName: 'Noa' })
    ).body.id as string;
    expect(
      (
        await send('post', sa, '/api/service-orders', {
          clientId,
          serviceIds: [used],
        })
      ).status,
    ).toBe(201);

    expect((await send('delete', sa, `/api/services/${unused}`)).status).toBe(
      200,
    );
    const refused = await send('delete', sa, `/api/services/${used}`);
    expect(refused.status).toBe(409);
    expect(refused.body.message).toMatch(/desactívala/);
    const off = await send('patch', sa, `/api/services/${used}`, {
      available: false,
    });
    expect(off.status).toBe(200);
    expect(off.body.available).toBe(false);
  });

  it('turns many rates on or off at once, for the owner only', async () => {
    const add = async (name: string) =>
      (
        await send('post', sa, '/api/services', {
          name,
          description: '',
          price: 40,
          available: true,
        })
      ).body.id as string;
    const ids = [await add('Lote uno'), await add('Lote dos')];
    expect(
      (
        await send('patch', store, '/api/services/availability', {
          ids,
          available: false,
        })
      ).status,
    ).toBe(403);
    const off = await send('patch', sa, '/api/services/availability', {
      ids,
      available: false,
    });
    expect(off.status).toBe(200);
    expect(off.body).toEqual({ updated: 2 });
    // Only the ones that change count.
    const again = await send('patch', sa, '/api/services/availability', {
      ids: [ids[0]],
      available: false,
    });
    expect(again.body).toEqual({ updated: 0 });
    const catalog = (
      await t.http().get('/api/services/catalog').set('Cookie', sa)
    ).body as { id: string; available: boolean }[];
    expect(
      catalog.filter((r) => ids.includes(r.id)).map((r) => r.available),
    ).toEqual([false, false]);
    expect(
      (
        await send('patch', sa, '/api/services/availability', {
          ids: ['no-es-id'],
          available: true,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send('patch', sa, '/api/services/availability', {
          ids,
          available: true,
        })
      ).body,
    ).toEqual({ updated: 2 });
  });
});
