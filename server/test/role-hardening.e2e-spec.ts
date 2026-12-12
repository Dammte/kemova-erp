import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

describe('What only the administrator may do', () => {
  let t: TestContext;
  let sa: string;
  let main: string;
  let vc: string;
  let brandId: string;
  let modelId: string;
  let partId: string;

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

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    main = await t.login(t.storeAdmin.email);

    const store = (
      await send('post', sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
      })
    ).body;
    await send('post', sa, '/api/users', {
      username: 'villarcayo',
      fullName: 'Tienda Villarcayo',
      email: 'vc@kenova.test',
      temporaryPassword: PASSWORD,
      storeId: store.id,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = 'vc@kenova.test'`,
    );
    vc = await t.login('vc@kenova.test');

    brandId = (await send('post', sa, '/api/brands', { name: 'Apple' })).body
      .id;
    modelId = (
      await send('post', sa, '/api/models', { name: 'iPhone 13', brandId })
    ).body.id;
    partId = (
      await send('post', sa, '/api/inventory', {
        sku: 'PANT-13',
        name: 'Pantalla iPhone 13',
        stock: 5,
      })
    ).body.id;
  });
  afterAll(() => t.close());

  it('a store reads brands and models but cannot change them', async () => {
    expect((await get(vc, '/api/brands')).status).toBe(200);
    expect((await get(vc, '/api/models')).status).toBe(200);
    for (const [method, url, body] of [
      ['post', '/api/brands', { name: 'Iphone' }],
      ['patch', `/api/brands/${brandId}`, { name: 'Manzana' }],
      ['delete', `/api/brands/${brandId}`, {}],
      ['post', '/api/models', { name: 'iPhone 99', brandId }],
      ['patch', `/api/models/${modelId}`, { name: 'iPhone X' }],
      ['delete', `/api/models/${modelId}`, {}],
    ] as const) {
      expect((await send(method, vc, url, body)).status).toBe(403);
    }
    const [brand] = await t.db.query(`SELECT name FROM brand WHERE id = $1`, [
      brandId,
    ]);
    expect(brand.name).toBe('Apple');
    expect((await send('patch', sa, `/api/models/${modelId}`, {})).status).toBe(
      200,
    );
  });

  it("a store cannot take parts out of the workshop's stock", async () => {
    const clientId = (
      await send('post', vc, '/api/clients', { firstName: 'Eva' })
    ).body.id;
    const order = (await send('post', vc, '/api/service-orders', { clientId }))
      .body.id;
    const parts = [{ inventoryId: partId, quantity: 1 }];

    const direct = await send(
      'post',
      vc,
      `/api/service-orders/${order}/consume-parts`,
      { parts },
    );
    expect(direct.status).toBe(403);
    const onEdit = await send('patch', vc, `/api/service-orders/${order}`, {
      parts,
    });
    expect(onEdit.status).toBe(403);
    const [part] = await t.db.query(
      `SELECT stock FROM inventory WHERE id = $1`,
      [partId],
    );
    expect(part.stock).toBe(5);

    const own = (await send('post', sa, '/api/service-orders', { clientId }))
      .body.id;
    expect(
      (
        await send('post', sa, `/api/service-orders/${own}/consume-parts`, {
          parts,
        })
      ).status,
    ).toBe(200);
  });

  it('a new order starts open, so delivery always freezes the commission', async () => {
    const clientId = (
      await send('post', vc, '/api/clients', { firstName: 'Iker' })
    ).body.id;
    for (const status of ['entregado', 'finalizado', 'cancelado']) {
      const res = await send('post', vc, '/api/service-orders', {
        clientId,
        status,
        totalPrice: 100,
        amountPaid: 100,
      });
      expect(res.status).toBe(400);
      const intake = await send('post', vc, '/api/service-orders/intake', {
        clientId,
        order: { status },
      });
      expect(intake.status).toBe(400);
    }
    const [{ n }] = (await t.db.query(
      `SELECT count(*) AS n FROM service_orders WHERE "clientId" = $1`,
      [clientId],
    )) as { n: string }[];
    expect(n).toBe('0');
    for (const status of [
      'en_progreso',
      'pendiente_cliente',
      'pendiente_piezas',
    ]) {
      const res = await send('post', vc, '/api/service-orders', {
        clientId,
        status,
      });
      expect(res.status).toBe(201);
    }
  });

  it('a partner store only sets En progreso, Cancelado and Entregado (Daniel, 2026-12-10)', async () => {
    const clientId = (
      await send('post', vc, '/api/clients', { firstName: 'Nora' })
    ).body.id;
    const id = (
      await send('post', vc, '/api/service-orders', {
        clientId,
        totalPrice: 50,
      })
    ).body.id as string;
    const status = (cookie: string, to: string) =>
      send('patch', cookie, `/api/service-orders/${id}`, {
        status: to,
        ...(to === 'finalizado'
          ? { result: 'repaired', workDone: 'Reparada' }
          : {}),
      });

    for (const to of ['pendiente_cliente', 'pendiente_piezas', 'finalizado']) {
      const res = await status(vc, to);
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/lo pone el taller/);
    }
    const bulk = await send('post', vc, '/api/service-orders/bulk-status', {
      ids: [id],
      status: 'pendiente_piezas',
    });
    expect(bulk.body.failed).toEqual([
      expect.objectContaining({ id, reason: expect.stringMatching(/taller/) }),
    ]);
    expect((await status(vc, 'entregado')).status).toBe(403);
    expect((await status(vc, 'cancelado')).status).toBe(200);
    expect((await status(vc, 'en_progreso')).status).toBe(200);
    // The workshop sets every status; then the store delivers.
    expect((await status(sa, 'pendiente_piezas')).status).toBe(200);
    expect((await status(sa, 'finalizado')).status).toBe(200);
    expect((await status(vc, 'entregado')).status).toBe(200);

    // The workshop's own staff are not a partner store.
    const mainClient = (
      await send('post', main, '/api/clients', { firstName: 'Ana' })
    ).body.id;
    const own = (
      await send('post', main, '/api/service-orders', { clientId: mainClient })
    ).body.id as string;
    expect(
      (
        await send('patch', main, `/api/service-orders/${own}`, {
          status: 'pendiente_piezas',
        })
      ).status,
    ).toBe(200);
  });

  it("a client found by phone does not bring another store's unlock codes", async () => {
    const clientId = (
      await send('post', main, '/api/clients', {
        firstName: 'Olga',
        phoneNumber: '600555444',
      })
    ).body.id;
    const device = (
      await send('post', main, '/api/devices', {
        clientId,
        type: 'movil',
        brand: 'Apple',
        model: 'iPhone 13',
        code: '2468',
      })
    ).body.id;
    await send('post', main, '/api/service-orders', {
      clientId,
      deviceId: device,
    });

    // Villarcayo finds her by phone and takes in another device of hers.
    const found = await get(vc, '/api/clients/search?q=600555444');
    expect(found.body[0].id).toBe(clientId);
    const intake = await send('post', vc, '/api/service-orders/intake', {
      clientId,
      device: { type: 'tablet', brand: 'Apple', model: 'iPad', code: '1357' },
      order: {},
    });
    expect(intake.status).toBe(201);
    const newDevice = intake.body.deviceId ?? intake.body.device?.id;

    expect((await get(vc, `/api/devices/${device}/unlock-secret`)).status).toBe(
      404,
    );
    expect(
      (await send('delete', vc, `/api/devices/${device}/unlock-secret`)).status,
    ).toBe(404);
    expect(
      (await get(vc, `/api/devices/${newDevice}/unlock-secret`)).body.value,
    ).toBe('1357');
    expect(
      (await get(main, `/api/devices/${device}/unlock-secret`)).body.value,
    ).toBe('2468');
    expect(
      (await get(sa, `/api/devices/${device}/unlock-secret`)).body.value,
    ).toBe('2468');
  });

  it('a store reads the code of a device it registered before any order', async () => {
    const clientId = (
      await send('post', vc, '/api/clients', { firstName: 'Pau' })
    ).body.id;
    const device = (
      await send('post', vc, '/api/devices', {
        clientId,
        type: 'movil',
        brand: 'Samsung',
        model: 'S21',
        code: '0000',
      })
    ).body.id;
    expect(
      (await get(vc, `/api/devices/${device}/unlock-secret`)).body.value,
    ).toBe('0000');
  });
});
