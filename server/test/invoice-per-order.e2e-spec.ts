import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

describe('Facturación por orden', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let vcId: string;
  let clientId: string;
  const send = (
    method: 'post' | 'patch',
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
  const get = (url: string) => t.http().get(url).set('Cookie', sa);

  /** An order of the store finished on the given day (Madrid noon). */
  const finished = async (price: number, day: string) => {
    const order = (
      await send('post', vc, '/api/service-orders', {
        clientId,
        totalPrice: price,
        amountPaid: price,
      })
    ).body as { id: string; code: string };
    await send('patch', sa, `/api/service-orders/${order.id}`, {
      status: 'entregado',
      result: 'repaired',
      workDone: 'Reparada',
    });
    await t.db.query(
      `UPDATE service_orders
          SET "finishedAt" = ($2 || ' 12:00')::timestamp AT TIME ZONE 'Europe/Madrid'
        WHERE id = $1`,
      [order.id, day],
    );
    return order;
  };

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    vcId = (
      await send('post', sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
      })
    ).body.id;
    await send('patch', sa, `/api/stores/${vcId}`, {
      commissionType: 'fixed',
      commissionValue: 20,
      taxId: 'B09123456',
    });
    await send('post', sa, '/api/users', {
      username: 'villarcayo',
      fullName: 'Tienda Villarcayo',
      email: 'vc@kenova.test',
      temporaryPassword: PASSWORD,
      storeId: vcId,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = 'vc@kenova.test'`,
    );
    vc = await t.login('vc@kenova.test');
    clientId = (await send('post', vc, '/api/clients', { firstName: 'Iker' }))
      .body.id;
  });
  afterAll(() => t.close());

  it('invoices one order on its own and takes it off the pending list', async () => {
    const a = await finished(100, '2026-02-10');
    const b = await finished(60, '2026-02-11');
    const pending = (await get('/api/invoice-reports/pending-orders')).body as {
      orderCode: string;
    }[];
    expect(pending.map((o) => o.orderCode).sort()).toEqual(
      [a.code, b.code].sort(),
    );

    const key = `O-${a.code}`;
    const list = (await get(`/api/invoice-reports?month=${key}`)).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ month: key, orders: 1, status: null });

    const opened = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: key,
    });
    expect(opened.status).toBe(201);
    const ready = await send(
      'post',
      sa,
      `/api/invoice-reports/${opened.body.id}/ready`,
    );
    expect(ready.status).toBe(201);
    expect(ready.body).toMatchObject({ status: 'ready', toKenova: '80.00' });

    const after = (await get('/api/invoice-reports/pending-orders')).body as {
      orderCode: string;
    }[];
    expect(after.map((o) => o.orderCode)).toEqual([b.code]);
  });

  it('does not let one order go in two invoices', async () => {
    // 2026-02-10 and -11 are in ISO week 7 (9-15 February) and in 2026-02.
    const week = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: '2026-W07',
    });
    expect(week.status).toBe(409);
    const month = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: '2026-02',
    });
    expect(month.status).toBe(409);
  });

  it('refuses an order inside an open week, an unknown code and an internal order', async () => {
    const c = await finished(40, '2026-03-17'); // week 12 (16-22 March)
    const week = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: '2026-W12',
    });
    expect(week.status).toBe(201);
    const inWeek = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: `O-${c.code}`,
    });
    expect(inWeek.status).toBe(409);
    const unknown = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: 'O-NOPE-1',
    });
    expect(unknown.status).toBe(400);
    expect((await get('/api/invoice-reports?month=O-NOPE-1')).status).toBe(404);

    const d = await finished(30, '2026-04-02');
    await t.db.query(
      `UPDATE service_orders SET "internalUse" = true WHERE id = $1`,
      [d.id],
    );
    const internal = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: `O-${d.code}`,
    });
    expect(internal.status).toBe(400);
  });
});
