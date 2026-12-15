import { currentKey, parsePeriod } from '../src/stores/billing-period';
import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

describe('Period keys (month and ISO week)', () => {
  it('reads months and Monday-to-Sunday weeks', () => {
    expect(parsePeriod('2026-12')).toEqual({
      kind: 'month',
      from: '2026-12-01',
      to: '2027-01-01',
    });
    expect(parsePeriod('2026-W51')).toEqual({
      kind: 'week',
      from: '2026-12-14',
      to: '2026-12-21',
    });
    // ISO week 1 of 2026 starts on Monday 29 December 2025.
    expect(parsePeriod('2026-W01').from).toBe('2025-12-29');
    // 2026 has 53 weeks; 2025 has 52.
    expect(parsePeriod('2026-W53').to).toBe('2027-01-04');
    expect(() => parsePeriod('2025-W53')).toThrow();
    expect(() => parsePeriod('2026-13')).toThrow();
    expect(currentKey('week')).toMatch(/^\d{4}-W\d{2}$/);
  });
});

describe('Facturación semanal', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let vcId: string;
  let orderId: string;
  const send = (
    method: 'post' | 'patch' | 'put',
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
  // Finished on Tuesday 2026-01-13 (ISO week 3 of 2026, 12-18 January).
  const week = '2026-W03';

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
    const clientId = (
      await send('post', vc, '/api/clients', { firstName: 'Iker' })
    ).body.id;
    orderId = (
      await send('post', vc, '/api/service-orders', {
        clientId,
        totalPrice: 100,
        amountPaid: 100,
      })
    ).body.id;
    await send('patch', sa, `/api/service-orders/${orderId}`, {
      status: 'entregado',
      result: 'repaired',
      workDone: 'Reparada',
    });
    await t.db.query(
      `UPDATE service_orders
          SET "finishedAt" = '2026-01-13 12:00'::timestamp AT TIME ZONE 'Europe/Madrid'
        WHERE id = $1`,
      [orderId],
    );
  });
  afterAll(() => t.close());

  it("lists a week's orders, and only that week's", async () => {
    const inWeek = (await get(`/api/invoice-reports?month=${week}`)).body;
    const store = inWeek.find(
      (r: { store: { id: string } }) => r.store.id === vcId,
    );
    expect(store).toMatchObject({ month: week, orders: 1, status: null });
    const before = (await get('/api/invoice-reports?month=2026-W02')).body;
    expect(
      before.find((r: { store: { id: string } }) => r.store.id === vcId).orders,
    ).toBe(0);
  });

  it('opens, freezes and registers a week', async () => {
    const opened = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: week,
    });
    expect(opened.status).toBe(201);
    expect(opened.body).toMatchObject({ month: week, status: 'review' });
    const ready = await send(
      'post',
      sa,
      `/api/invoice-reports/${opened.body.id}/ready`,
    );
    expect(ready.status).toBe(201);
    expect(ready.body).toMatchObject({
      status: 'ready',
      orders: 1,
      toKenova: '80.00',
    });
  });

  it('refuses a month that shares days with an open week', async () => {
    const res = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: '2026-01',
    });
    expect(res.status).toBe(409);
    // The next week does not clash.
    const next = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: '2026-W04',
    });
    expect(next.status).toBe(201);
  });

  it('does not close a week that has not ended, nor open a future one', async () => {
    const current = currentKey('week');
    const opened = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: current,
    });
    expect(opened.status).toBe(201);
    const ready = await send(
      'post',
      sa,
      `/api/invoice-reports/${opened.body.id}/ready`,
    );
    expect(ready.status).toBe(400);
    const future = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: '2099-W10',
    });
    expect(future.status).toBe(400);
  });

  it('rejects a malformed period', async () => {
    const res = await send('post', sa, '/api/invoice-reports', {
      storeId: vcId,
      month: '2026-W54',
    });
    expect(res.status).toBe(400);
  });
});
