import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

describe('Tienda en modo B2B (Daniel, 2026-12-29)', () => {
  let t: TestContext;
  let sa: string;
  let b2bStoreId: string;
  let b2b: string;
  let rateId: string;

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
  const get = (cookie: string, url: string) =>
    t.http().get(url).set('Cookie', cookie);

  const newClient = async (cookie: string) =>
    (await send('post', cookie, '/api/clients', { firstName: 'Iker' })).body
      .id as string;
  const newOrder = async (cookie: string, body: object) => {
    const res = await send('post', cookie, '/api/service-orders', {
      clientId: await newClient(cookie),
      ...body,
    });
    expect(res.status).toBe(201);
    return res.body.id as string;
  };
  const finish = (id: string, extra: object = {}) =>
    send('patch', sa, `/api/service-orders/${id}`, {
      status: 'finalizado',
      result: 'repaired',
      workDone: 'Reparada',
      ...extra,
    });
  const read = async (id: string) =>
    (await get(sa, `/api/service-orders/${id}`)).body as {
      pricingModel: string;
      kemovaAmount: string | null;
      commissionAmount: string | null;
      commissionType: string | null;
      totalPrice: string | number;
    };

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    rateId = (
      await send('post', sa, '/api/services', {
        name: 'Pantalla B2B',
        category: 'Pantalla',
        description: '',
        available: true,
        price: 99,
        b2bPrice: 54,
      })
    ).body.id;
  });
  afterAll(() => t.close());

  it('only lets a store with a fallback commission use the B2B model', async () => {
    const bare = await send('post', sa, '/api/stores', {
      name: 'Sin respaldo',
      city: 'Burgos',
      prefix: 'SR',
      pricingModel: 'b2b',
    });
    expect(bare.status).toBe(400);
    const main = (await get(sa, '/api/stores')).body.find(
      (s: { isMain: boolean }) => s.isMain,
    );
    expect(
      (
        await send('patch', sa, `/api/stores/${main.id}`, {
          pricingModel: 'b2b',
        })
      ).status,
    ).toBe(400);

    const created = await send('post', sa, '/api/stores', {
      name: 'Villarcayo',
      city: 'Villarcayo',
      prefix: 'VC',
      pricingModel: 'b2b',
      commissionType: 'percent',
      commissionValue: 15,
    });
    expect(created.status).toBe(201);
    expect(created.body.pricingModel).toBe('b2b');
    b2bStoreId = created.body.id;
    // The fallback cannot be taken away while the store is B2B.
    expect(
      (
        await send('patch', sa, `/api/stores/${b2bStoreId}`, {
          commissionType: null,
          commissionValue: null,
        })
      ).status,
    ).toBe(400);
    await send('post', sa, '/api/users', {
      username: 'vcb2b',
      fullName: 'Tienda VC',
      email: 'vcb2b@kenova.test',
      temporaryPassword: PASSWORD,
      storeId: b2bStoreId,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = $1`,
      ['vcb2b@kenova.test'],
    );
    b2b = await t.login('vcb2b@kenova.test');
  });

  it('invoices the B2B price of the rate, whatever the store charged', async () => {
    const id = await newOrder(b2b, { serviceIds: [rateId], totalPrice: 99 });
    expect(await read(id)).toMatchObject({
      pricingModel: 'b2b',
      kemovaAmount: null,
    });
    expect((await finish(id)).status).toBe(200);
    // 54 + 21 % VAT = 65.34 for Kemova; the store keeps 99 - 65.34.
    expect(await read(id)).toMatchObject({
      kemovaAmount: '65.34',
      commissionAmount: '33.66',
      commissionType: null,
    });
    // A discount comes out of the store's share, never Kemova's.
    await send('patch', sa, `/api/service-orders/${id}`, { totalPrice: 79 });
    expect(await read(id)).toMatchObject({
      kemovaAmount: '65.34',
      commissionAmount: '13.66',
    });
    await send('patch', sa, `/api/service-orders/${id}`, { totalPrice: 150 });
    expect(await read(id)).toMatchObject({
      kemovaAmount: '65.34',
      commissionAmount: '84.66',
    });
    // The rate's price may change later: the order keeps the one it had.
    await send('patch', sa, `/api/services/${rateId}`, { b2bPrice: 70 });
    await send('patch', sa, `/api/service-orders/${id}`, { totalPrice: 99 });
    expect(await read(id)).toMatchObject({ kemovaAmount: '65.34' });
    // Back to work: nothing is frozen any more.
    await send('patch', sa, `/api/service-orders/${id}`, {
      status: 'en_progreso',
    });
    expect(await read(id)).toMatchObject({
      kemovaAmount: null,
      commissionAmount: null,
    });
    // The owner cannot put a commission on a B2B order.
    expect(
      (
        await send('patch', sa, `/api/service-orders/${id}/commission`, {
          type: 'fixed',
          value: 5,
        })
      ).status,
    ).toBe(400);
  });

  it('falls back to the store commission for a line with no B2B price', async () => {
    const id = await newOrder(b2b, {
      lines: [{ description: 'Reparación a medida', unitPrice: 100 }],
    });
    await finish(id);
    // 15 % of 100 stays with the store; Kemova invoices 85.
    expect(await read(id)).toMatchObject({
      kemovaAmount: '85.00',
      commissionAmount: '15.00',
    });
  });

  it('shows a B2B store the B2B price and its margin, and nobody else', async () => {
    const rowOf = async (cookie: string) =>
      (
        (await get(cookie, '/api/services/rates?q=pantalla%20b2b')).body as {
          name: string;
          b2b: Record<string, number> | null;
        }[]
      ).find((r) => r.name === 'Pantalla B2B')!;
    // The rate says 70 now: 70 + VAT = 84.70; 99 / 1.21 - 70 = 11.82.
    const asStore = await rowOf(b2b);
    expect(asStore.b2b).toEqual({
      net: 70,
      gross: 84.7,
      storeMargin: 11.82,
      storeMarginPct: 17,
      negative: false,
    });
    // Kemova's own margin and cost never reach the store.
    expect(asStore).not.toHaveProperty('breakdown.part');
    expect(JSON.stringify(asStore)).not.toContain('kemovaMargin');
    const all = (await get(b2b, '/api/services/rates/all')).body as {
      name: string;
      b2b: unknown;
    }[];
    expect(all.find((r) => r.name === 'Pantalla B2B')!.b2b).toMatchObject({
      net: 70,
    });
    // A store on the commission model sees none of it, nor does the catalog.
    const plain = await t.login(t.storeAdmin.email);
    expect((await rowOf(plain)).b2b).toBeNull();
    expect(
      JSON.stringify((await get(plain, '/api/services/rates/all')).body),
    ).not.toContain('"net":70');
    // The owner also sees what is left to Kemova.
    expect((await rowOf(sa)).b2b).toHaveProperty('kemovaMargin');
  });

  it('shows the notice next to a quality to the store and keeps it on a quote line', async () => {
    const id = (
      await send('post', sa, '/api/services', {
        name: 'Pantalla con aviso',
        category: 'Pantalla',
        description: '',
        available: true,
        price: 120,
        b2bPrice: 90,
        quality: 'original',
        qualityNote: 'remanufacturada',
      })
    ).body.id as string;
    const row = (
      (await get(b2b, '/api/services/rates?q=con aviso')).body as {
        id: string;
        qualityNote: string | null;
      }[]
    ).find((r) => r.id === id);
    expect(row?.qualityNote).toBe('remanufacturada');
    const quote = await send('post', b2b, '/api/quotes', {
      clientName: 'Aitor Etxeberria',
      clientPhone: '688 450 117',
      model: 'iPhone 13',
      lines: [
        {
          serviceId: id,
          description: 'Pantalla',
          quality: 'original',
          qualityNote: 'remanufacturada',
          unitPrice: 120,
        },
      ],
    });
    expect(quote.status).toBe(201);
    const read = await get(b2b, `/api/quotes/${quote.body.id as string}`);
    expect(
      (read.body as { lines: { qualityNote: string | null }[] }).lines[0]
        .qualityNote,
    ).toBe('remanufacturada');
  });

  it('hides a rate the owner did not enable from a B2B store, in the lists, orders and quotes', async () => {
    const hidden = (
      await send('post', sa, '/api/services', {
        name: 'Batería oculta B2B',
        category: 'Batería',
        description: '',
        available: true,
        price: 40,
        b2bPrice: 20,
        b2bVisible: false,
      })
    ).body.id as string;
    const names = async (cookie: string) =>
      (
        (await get(cookie, '/api/services/rates/all')).body as {
          name: string;
        }[]
      ).map((r) => r.name);
    expect(await names(b2b)).not.toContain('Batería oculta B2B');
    expect(
      ((await get(b2b, '/api/services/rates?q=oculta')).body as unknown[])
        .length,
    ).toBe(0);
    // The owner, and a store on the commission model, still see it.
    expect(await names(sa)).toContain('Batería oculta B2B');
    const plain = await t.login(t.storeAdmin.email);
    expect(await names(plain)).toContain('Batería oculta B2B');
    // Sending its id by hand does not get around it.
    const order = await send('post', b2b, '/api/service-orders', {
      clientId: await newClient(b2b),
      serviceIds: [hidden],
      totalPrice: 40,
    });
    expect(order.status).toBe(400);
    expect(order.body.message).toContain('no disponible para tu tienda');
    const quote = await send('post', b2b, '/api/quotes', {
      clientId: await newClient(b2b),
      lines: [{ serviceId: hidden, description: 'Batería', unitPrice: 40 }],
    });
    expect(quote.status).toBe(400);
    // The owner may enable it again.
    expect(
      (await send('patch', sa, `/api/services/${hidden}`, { b2bVisible: true }))
        .status,
    ).toBe(200);
    expect(await names(b2b)).toContain('Batería oculta B2B');
    expect(
      (
        await send('post', b2b, '/api/service-orders', {
          clientId: await newClient(b2b),
          serviceIds: [hidden],
          totalPrice: 40,
        })
      ).status,
    ).toBe(201);
  });

  it('lets the owner give a line written by hand its B2B price, only on a B2B order', async () => {
    const id = await newOrder(b2b, {
      lines: [{ description: 'Cambio de flex', unitPrice: 100 }],
    });
    const lineOf = async () =>
      (
        (await get(sa, `/api/service-orders/${id}`)).body as {
          lines: { id: string; b2bUnitPrice: string | null }[];
        }
      ).lines[0];
    const line = await lineOf();
    const path = `/api/service-orders/${id}/lines/${line.id}/b2b`;
    // The store cannot set it.
    expect((await send('patch', b2b, path, { b2bUnitPrice: 1 })).status).toBe(
      403,
    );
    await finish(id);
    // No B2B price yet: 15 % fallback, Kemova invoices 85.
    expect(await read(id)).toMatchObject({ kemovaAmount: '85.00' });
    // 60 + 21 % VAT = 72.60; the store keeps 27.40.
    expect((await send('patch', sa, path, { b2bUnitPrice: 60 })).status).toBe(
      200,
    );
    expect(await read(id)).toMatchObject({
      kemovaAmount: '72.60',
      commissionAmount: '27.40',
    });
    // The store edits the order's lines: the price stays with the line.
    const edited = await send('patch', b2b, `/api/service-orders/${id}`, {
      editedLines: [
        { description: 'Cambio de flex', unitPrice: 110, quantity: 1 },
      ],
    });
    expect(edited.status).toBe(200);
    expect((await lineOf()).b2bUnitPrice).toBe('60.00');
    expect(await read(id)).toMatchObject({
      kemovaAmount: '72.60',
      commissionAmount: '37.40',
    });
    // Taking it away goes back to the fallback.
    // (Editing the lines wrote them again, so the line has a new id.)
    const again = `/api/service-orders/${id}/lines/${(await lineOf()).id}/b2b`;
    expect(
      (await send('patch', sa, again, { b2bUnitPrice: null })).status,
    ).toBe(200);
    expect(await read(id)).toMatchObject({ kemovaAmount: '93.50' });
    // Bad values are refused.
    for (const bad of [-1, 1.234]) {
      expect(
        (await send('patch', sa, again, { b2bUnitPrice: bad })).status,
      ).toBe(400);
    }
    // An order of the commission model has no B2B lines.
    const plain = await t.login(t.storeAdmin.email);
    const other = await newOrder(plain, {
      lines: [{ description: 'Cambio de flex', unitPrice: 100 }],
    });
    const otherLine = (
      (await get(sa, `/api/service-orders/${other}`)).body as {
        lines: { id: string }[];
      }
    ).lines[0];
    expect(
      (
        await send(
          'patch',
          sa,
          `/api/service-orders/${other}/lines/${otherLine.id}/b2b`,
          { b2bUnitPrice: 5 },
        )
      ).status,
    ).toBe(400);
  });

  it('puts a B2B order on the invoice at what Kemova invoices, marked as B2B', async () => {
    const id = await newOrder(b2b, { serviceIds: [rateId], totalPrice: 99 });
    expect((await finish(id)).status).toBe(200);
    const { code } = (await get(sa, `/api/service-orders/${id}`)).body as {
      code: string;
    };
    const report = (await get(sa, `/api/invoice-reports?month=O-${code}`))
      .body as {
      toKenova: string;
      lines: { orderCode: string; pricingModel: string; toKenova: string }[];
    }[];
    expect(report).toHaveLength(1);
    expect(report[0].lines).toEqual([
      expect.objectContaining({
        orderCode: code,
        pricingModel: 'b2b',
        toKenova: '84.70',
      }),
    ]);
    expect(report[0].toKenova).toBe('84.70');
  });

  it('gives the owner, and nobody else, the overview of the B2B stores', async () => {
    // An order sold below the B2B price: the discount is the store's.
    const id = await newOrder(b2b, { serviceIds: [rateId], totalPrice: 50 });
    expect((await finish(id)).status).toBe(200);
    // A rate whose recommended price does not cover its B2B price plus VAT.
    const bad = (
      await send('post', sa, '/api/services', {
        name: 'Tarifa en pérdida',
        category: 'Pantalla',
        description: '',
        available: true,
        price: 60,
        b2bPrice: 55,
      })
    ).body.id as string;
    const res = await get(sa, '/api/finance/b2b');
    expect(res.status).toBe(200);
    const body = res.body as {
      stores: {
        storeId: string;
        orders: number;
        below: number;
        storeShare: string;
      }[];
      underpriced: { id: string; storeLoss: string }[];
      coverage: { available: number; withB2b: number };
    };
    const mine = body.stores.find((x) => x.storeId === b2bStoreId)!;
    expect(mine.below).toBeGreaterThanOrEqual(1);
    expect(Number(mine.orders)).toBeGreaterThanOrEqual(mine.below);
    // 55 + 21 % VAT = 66.55 against a price of 60.
    expect(body.underpriced.find((r) => r.id === bad)?.storeLoss).toBe('6.55');
    expect(body.coverage.withB2b).toBeGreaterThanOrEqual(2);
    // The store itself cannot read it.
    expect((await get(b2b, '/api/finance/b2b')).status).toBe(403);
  });

  it('changing the store model only affects the orders created afterwards', async () => {
    const before = await newOrder(b2b, {
      serviceIds: [rateId],
      totalPrice: 99,
    });
    expect(
      (
        await send('patch', sa, `/api/stores/${b2bStoreId}`, {
          pricingModel: 'commission',
        })
      ).status,
    ).toBe(200);
    const after = await newOrder(b2b, { serviceIds: [rateId], totalPrice: 99 });
    await finish(before);
    await finish(after);
    // The first keeps the model it was created under: 70 + 21 % VAT.
    expect(await read(before)).toMatchObject({
      pricingModel: 'b2b',
      kemovaAmount: '84.70',
    });
    // 15 % commission of 99 = 14.85; no B2B on it.
    expect(await read(after)).toMatchObject({
      pricingModel: 'commission',
      kemovaAmount: null,
      commissionAmount: '14.85',
    });
  });
});
