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
