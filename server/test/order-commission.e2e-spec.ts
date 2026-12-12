import { CommissionAtFinish1768000000000 } from '../src/migration/1768000000000-CommissionAtFinish';
import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/** Daniel, 2026-12-06: each order can carry its own commission, shown in Finanzas. */
describe("An order's own commission", () => {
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
  const get = (cookie: string, url: string) =>
    t.http().get(url).set('Cookie', cookie);
  const commission = async (id: string) =>
    (await get(sa, `/api/service-orders/${id}/commission`)).body as {
      partner: boolean;
      store: { type: string; value: string } | null;
      override: { type: string; value: string } | null;
      applied: { type: string; value: string } | null;
      amount: string | null;
      frozen: boolean;
      locked: string | null;
    };
  const setCommission = (id: string, body: object, cookie = sa) =>
    send('patch', cookie, `/api/service-orders/${id}/commission`, body);
  const newOrder = async (total: number, paid: number) =>
    (
      await send('post', vc, '/api/service-orders', {
        clientId,
        totalPrice: total,
        amountPaid: paid,
      })
    ).body.id as string;
  const deliver = async (id: string) => {
    // The workshop finishes it; then the store delivers it.
    await send('patch', sa, `/api/service-orders/${id}`, {
      status: 'finalizado',
      result: 'repaired',
      workDone: 'Reparada',
    });
    const res = await send('patch', vc, `/api/service-orders/${id}`, {
      status: 'entregado',
    });
    expect(res.status).toBe(200);
  };
  const frozenAmount = async (id: string) =>
    (
      await t.db.query(
        `SELECT "commissionAmount" FROM service_orders WHERE id = $1`,
        [id],
      )
    )[0].commissionAmount as string | null;

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    vcId = (
      await send('post', sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
        commissionType: 'fixed',
        commissionValue: 20,
      })
    ).body.id;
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

  it("shows the store's commission and freezes the order's own when finished", async () => {
    const id = await newOrder(100, 100);
    expect(await commission(id)).toMatchObject({
      partner: true,
      store: { type: 'fixed', value: '20.00' },
      override: null,
      amount: '20.00',
      frozen: false,
    });

    const res = await setCommission(id, { type: 'percent', value: 10 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      override: { type: 'percent', value: '10.00' },
      applied: { type: 'percent', value: '10.00' },
      amount: '10.00',
    });
    await deliver(id);
    expect(await frozenAmount(id)).toBe('10.00');

    const history = await get(sa, `/api/service-history/order/${id}`);
    const text = JSON.stringify(history.body);
    expect(text).toContain('Comisión de la tienda: 20,00 € → 10 %');
  });

  it('a finished order recounts with the new rule, or back with the store one', async () => {
    const id = await newOrder(100, 100);
    await deliver(id);
    expect(await frozenAmount(id)).toBe('20.00');
    await setCommission(id, { type: 'fixed', value: 5 });
    expect(await frozenAmount(id)).toBe('5.00');
    const back = await setCommission(id, { type: null });
    expect(back.body).toMatchObject({ override: null, amount: '20.00' });
    expect(await frozenAmount(id)).toBe('20.00');
  });

  it('goes on the price, whatever has been paid (Daniel, 2026-12-10)', async () => {
    const id = await newOrder(59, 0);
    await deliver(id);
    expect(await frozenAmount(id)).toBe('20.00');
    const pay = await send('post', vc, `/api/service-orders/${id}/payments`, {
      kind: 'charge',
      amount: 59,
      method: 'cash',
    });
    expect(pay.status).toBe(201);
    expect(await frozenAmount(id)).toBe('20.00');
  });

  it('is frozen when the workshop finishes it and follows a later price change', async () => {
    const id = await newOrder(100, 0);
    await setCommission(id, { type: 'percent', value: 10 });
    const done = await send('patch', sa, `/api/service-orders/${id}`, {
      status: 'finalizado',
      result: 'repaired',
      workDone: 'Reparada',
    });
    expect(done.status).toBe(200);
    expect(await frozenAmount(id)).toBe('10.00');
    expect((await commission(id)).frozen).toBe(true);
    const dearer = await send('patch', sa, `/api/service-orders/${id}`, {
      totalPrice: 150,
    });
    expect(dearer.status).toBe(200);
    expect(await frozenAmount(id)).toBe('15.00');
  });

  it('the migration freezes it on the price of orders finished before', async () => {
    const id = await newOrder(80, 0);
    await send('patch', sa, `/api/service-orders/${id}`, {
      status: 'finalizado',
      result: 'repaired',
      workDone: 'Reparada',
    });
    // As an order finished before 2026-12-10 was left: nothing frozen yet.
    await t.db.query(
      `UPDATE service_orders SET "commissionType" = NULL, "commissionValue" = NULL,
              "commissionAmount" = NULL WHERE id = $1`,
      [id],
    );
    const runner = t.db.createQueryRunner();
    await new CommissionAtFinish1768000000000().up(runner);
    await runner.release();
    expect(await frozenAmount(id)).toBe('20.00');
  });

  it('cannot change once the month is closed for Odoo', async () => {
    const id = await newOrder(100, 100);
    await deliver(id);
    const month = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    await t.db.query(
      `INSERT INTO invoice_reports ("storeId", month, status, lines, "readyAt")
       VALUES ($1, $2, 'ready', '[]'::jsonb, now())`,
      [vcId, month],
    );
    expect((await commission(id)).locked).toMatch(/cerrada para Odoo/);
    const res = await setCommission(id, { type: 'fixed', value: 1 });
    expect(res.status).toBe(409);
    expect(await frozenAmount(id)).toBe('20.00');
    await t.db.query(`DELETE FROM invoice_reports WHERE "storeId" = $1`, [
      vcId,
    ]);
  });

  it('is for the owner only, and workshop orders have none', async () => {
    const id = await newOrder(100, 100);
    expect(
      (await setCommission(id, { type: 'fixed', value: 0 }, vc)).status,
    ).toBe(403);
    expect((await get(vc, `/api/service-orders/${id}/commission`)).status).toBe(
      403,
    );
    const over = await setCommission(id, { type: 'percent', value: 120 });
    expect(over.status).toBe(400);

    const mine = (
      await send('post', sa, '/api/service-orders', {
        clientId,
        totalPrice: 50,
      })
    ).body.id as string;
    expect((await commission(mine)).partner).toBe(false);
    const res = await setCommission(mine, { type: 'fixed', value: 5 });
    expect(res.status).toBe(400);
  });

  it('Finanzas shows what each store kept, already left out of the income', async () => {
    const res = await get(sa, '/api/finance/summary');
    expect(res.status).toBe(200);
    const body = res.body as {
      months: { commissions: string; partnerIncome: string }[];
      totals: {
        commissions: string;
        commissionsByStore: { store: string; amount: string; orders: number }[];
      };
    };
    const [{ total }] = await t.db.query(
      `SELECT sum("commissionAmount")::text AS total FROM service_orders WHERE "commissionAmount" IS NOT NULL`,
    );
    expect(Number(body.totals.commissions)).toBe(Number(total));
    expect(body.totals.commissionsByStore).toEqual([
      expect.objectContaining({
        store: 'Villarcayo',
        amount: Number(total).toFixed(2),
      }),
    ]);
    const month = body.months[body.months.length - 1];
    const [{ kept }] = await t.db.query(
      `SELECT sum("totalPrice" - "commissionAmount")::text AS kept
         FROM service_orders WHERE "commissionAmount" IS NOT NULL`,
    );
    expect(Number(month.partnerIncome)).toBe(Number(kept));
  });
});
