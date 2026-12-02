import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/**
 * Daniel, 2026-12-02: as an exception, the administrator lets one store see
 * («Ver») or also edit («Ver y editar») another store's orders. One way only,
 * and never its money.
 */
describe('Orders granted from one store to another', () => {
  let t: TestContext;
  let sa: string;
  let main: string;
  let vc: string;
  let mainStore: string;
  let vcStore: string;
  let esStore: string;
  let mainOrder: string;
  let mainCode: string;
  let vcOrder: string;
  let esOrder: string;
  let mainClient: string;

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
  const grant = (canEdit: boolean) =>
    send('put', sa, `/api/stores/${vcStore}/grants/${mainStore}`, { canEdit });

  const storeWithAccount = async (name: string, prefix: string) => {
    const store = (
      await send('post', sa, '/api/stores', { name, city: name, prefix })
    ).body as { id: string };
    const email = `${prefix.toLowerCase()}@kenova.test`;
    await send('post', sa, '/api/users', {
      username: name.toLowerCase(),
      fullName: `Tienda ${name}`,
      email,
      temporaryPassword: PASSWORD,
      storeId: store.id,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = $1`,
      [email],
    );
    return { id: store.id, cookie: await t.login(email) };
  };

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    main = await t.login(t.storeAdmin.email);
    [{ id: mainStore }] = await t.db.query(
      `SELECT id FROM stores WHERE "isMain"`,
    );
    const v = await storeWithAccount('Villarcayo', 'VC');
    vcStore = v.id;
    vc = v.cookie;
    const e = await storeWithAccount('Espinosa', 'ES');
    esStore = e.id;

    mainClient = (
      await send('post', main, '/api/clients', { firstName: 'Lucía' })
    ).body.id;
    const order = (
      await send('post', main, '/api/service-orders', {
        clientId: mainClient,
        totalPrice: 80,
      })
    ).body;
    mainOrder = order.id;
    mainCode = order.code;
    const vcClient = (
      await send('post', vc, '/api/clients', { firstName: 'Pedro' })
    ).body.id;
    vcOrder = (
      await send('post', vc, '/api/service-orders', { clientId: vcClient })
    ).body.id;
    const esClient = (
      await send('post', e.cookie, '/api/clients', { firstName: 'Rosa' })
    ).body.id;
    esOrder = (
      await send('post', e.cookie, '/api/service-orders', {
        clientId: esClient,
      })
    ).body.id;
  });
  afterAll(() => t.close());

  it('only the administrator manages grants, with sane rules', async () => {
    expect((await get(vc, `/api/stores/${vcStore}/grants`)).status).toBe(403);
    expect(
      (
        await send('put', vc, `/api/stores/${vcStore}/grants/${mainStore}`, {
          canEdit: true,
        })
      ).status,
    ).toBe(403);
    // The workshop already sees everything; a store already sees its own.
    expect(
      (
        await send('put', sa, `/api/stores/${mainStore}/grants/${vcStore}`, {
          canEdit: false,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send('put', sa, `/api/stores/${vcStore}/grants/${vcStore}`, {
          canEdit: false,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send(
          'put',
          sa,
          `/api/stores/${vcStore}/grants/00000000-0000-4000-8000-000000000000`,
          { canEdit: false },
        )
      ).status,
    ).toBe(404);
    expect((await get(vc, `/api/service-orders/${mainOrder}`)).status).toBe(
      404,
    );
  });

  it('«Ver»: the store sees the order and what hangs from it, and changes nothing', async () => {
    const res = await grant(false);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      expect.objectContaining({
        ownerStore: { id: mainStore, name: expect.any(String) },
        canEdit: false,
        grantedBy: 'Usuario SUPER_ADMIN',
      }),
    ]);

    const url = `/api/service-orders/${mainOrder}`;
    expect((await get(vc, url)).status).toBe(200);
    expect((await get(vc, `${url}/sticky-notes`)).status).toBe(200);
    expect((await get(vc, `${url}/payments`)).status).toBe(200);
    expect((await get(vc, `${url}/notices`)).status).toBe(200);
    expect((await get(vc, `/api/clients/${mainClient}`)).status).toBe(200);
    expect((await get(vc, `/api/clients/${mainClient}/summary`)).body).toEqual(
      expect.objectContaining({
        stats: expect.objectContaining({ orders: 1 }),
      }),
    );

    const list = (await get(vc, '/api/service-orders/list?tab=all')).body;
    expect(list.rows.map((r: { id: string }) => r.id).sort()).toEqual(
      [mainOrder, vcOrder].sort(),
    );
    expect(list.stores.map((s: { id: string }) => s.id).sort()).toEqual(
      [mainStore, vcStore].sort(),
    );
    const only = (
      await get(vc, `/api/service-orders/list?tab=all&store=${mainStore}`)
    ).body;
    expect(only.rows).toEqual([
      expect.objectContaining({ id: mainOrder, storeId: mainStore }),
    ]);
    const found = (await get(vc, `/api/search?q=${mainCode}`)).body;
    expect(JSON.stringify(found)).toContain(mainOrder);

    expect((await send('patch', vc, url, { status: 'cancelado' })).status).toBe(
      403,
    );
    expect(
      (
        await send('post', vc, `${url}/sticky-notes`, {
          content: 'Hola',
          type: 'normal',
        })
      ).status,
    ).toBe(403);
    expect(
      (await send('put', vc, `/api/clients/${mainClient}`, { firstName: 'X' }))
        .status,
    ).toBe(404);
    const [row] = await t.db.query(
      `SELECT status FROM service_orders WHERE id = $1`,
      [mainOrder],
    );
    expect(row.status).not.toBe('cancelado');
  });

  it('goes one way only and reaches no other store', async () => {
    expect((await get(main, `/api/service-orders/${vcOrder}`)).status).toBe(
      404,
    );
    expect((await get(vc, `/api/service-orders/${esOrder}`)).status).toBe(404);
    const list = (await get(main, '/api/service-orders/list?tab=all')).body;
    expect(list.rows.map((r: { id: string }) => r.id)).toEqual([mainOrder]);
    expect(list.stores).toEqual([]);
  });

  it('«Ver y editar»: the store edits the order, but its money stays with the owner', async () => {
    expect((await grant(true)).body[0].canEdit).toBe(true);
    const url = `/api/service-orders/${mainOrder}`;
    expect(
      (await send('patch', vc, url, { status: 'pendiente_cliente' })).status,
    ).toBe(200);
    expect(
      (
        await send('post', vc, `${url}/sticky-notes`, {
          content: 'Pedida la pieza',
          type: 'normal',
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await send('put', vc, `/api/clients/${mainClient}`, {
          firstName: 'Lucía María',
        })
      ).status,
    ).toBe(200);

    expect((await send('patch', vc, url, { amountPaid: 80 })).status).toBe(403);
    expect(
      (
        await send('post', vc, `${url}/payments`, {
          kind: 'charge',
          amount: 80,
          method: 'cash',
        })
      ).status,
    ).toBe(404);
    const [row] = await t.db.query(
      `SELECT status, "amountPaid", "storeId" FROM service_orders WHERE id = $1`,
      [mainOrder],
    );
    expect(row).toEqual({
      status: 'pendiente_cliente',
      amountPaid: expect.anything(),
      storeId: mainStore,
    });
    expect(Number(row.amountPaid ?? 0)).toBe(0);
  });

  it('taking the grant away closes the door at once, and leaves a trail', async () => {
    const res = await send(
      'delete',
      sa,
      `/api/stores/${vcStore}/grants/${mainStore}`,
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect((await get(vc, `/api/service-orders/${mainOrder}`)).status).toBe(
      404,
    );
    const audit = await t.db.query(
      `SELECT action, metadata FROM audit_events
        WHERE action LIKE 'STORE_GRANT_%' ORDER BY "createdAt", action`,
    );
    expect(audit.map((a: { action: string }) => a.action)).toEqual([
      'STORE_GRANT_SET',
      'STORE_GRANT_SET',
      'STORE_GRANT_REMOVED',
    ]);
    expect(esStore).toBeTruthy();
  });
});
