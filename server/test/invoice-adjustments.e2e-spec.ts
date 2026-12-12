import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/**
 * Daniel, 2026-12-12: an invoiced order is not changed; a mistake is
 * corrected with a signed line on a later invoice.
 */
describe('Correction lines on the invoice', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let vcId: string;
  let clientId: string;

  const call = (
    m: 'post' | 'patch' | 'get' | 'delete',
    c: string,
    u: string,
    b: object = {},
  ) => t.http()[m](u).set('Cookie', c).set('Origin', ORIGIN).send(b);
  const monthsAgo = (n: number) => {
    const d = new Date();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - n);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid',
      year: 'numeric',
      month: '2-digit',
    }).format(d);
  };
  const last = monthsAgo(1);
  const now = monthsAgo(0);

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    vcId = (
      await call('post', sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
        commissionType: 'fixed',
        commissionValue: 20,
      })
    ).body.id;
    await call('post', sa, '/api/users', {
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
    clientId = (await call('post', vc, '/api/clients', { firstName: 'Iker' }))
      .body.id;
  });
  afterAll(() => t.close());

  it('cancels an invoiced order with a negative line, in review only, owner only', async () => {
    const o = (
      await call('post', vc, '/api/service-orders', {
        clientId,
        totalPrice: 100,
      })
    ).body;
    await call('patch', sa, `/api/service-orders/${o.id}`, {
      status: 'finalizado',
    });
    await t.db.query(
      `UPDATE service_orders SET "finishedAt" = ($1 || '-10 12:00')::timestamptz WHERE id=$2`,
      [last, o.id],
    );
    const prev = (
      await call('post', sa, '/api/invoice-reports', {
        storeId: vcId,
        month: last,
      })
    ).body;
    await call('post', sa, `/api/invoice-reports/${prev.id}/ready`, {});
    await call('post', sa, `/api/invoice-reports/${prev.id}/registered`, {
      odooRef: 'F-1',
    });
    // …and a correction goes on the current month's invoice.
    const cur = (
      await call('post', sa, '/api/invoice-reports', {
        storeId: vcId,
        month: now,
      })
    ).body;
    expect(cur.toKenova).toBe('0.00');
    const add = await call(
      'post',
      sa,
      `/api/invoice-reports/${cur.id}/adjustments`,
      {
        description: 'Anula la orden facturada en error',
        amount: -80,
        orderId: o.id,
      },
    );
    expect(add.status).toBe(201);
    expect(add.body.toKenova).toBe('-80.00');
    expect(add.body.orders).toBe(0);
    const line = add.body.lines[0];
    expect(line.adjustment).toEqual({
      description: 'Anula la orden facturada en error',
      orderId: o.id,
    });
    expect(line.orderCode).toBe(o.code);
    // Not the owner, not another store's order, not zero.
    expect(
      (
        await call('post', vc, `/api/invoice-reports/${cur.id}/adjustments`, {
          description: 'x',
          amount: 5,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call('post', sa, `/api/invoice-reports/${cur.id}/adjustments`, {
          description: 'x',
          amount: 0,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call('post', sa, `/api/invoice-reports/${cur.id}/adjustments`, {
          description: 'x',
          amount: 5,
          orderId: '00000000-0000-4000-8000-000000000000',
        })
      ).status,
    ).toBe(404);
    // An adjustment is not an order: it cannot be "left out".
    const out = await t
      .http()
      .put(`/api/invoice-reports/${cur.id}/exclusions/${line.orderId}`)
      .set('Cookie', sa)
      .set('Origin', ORIGIN)
      .send({});
    expect(out.status).toBe(404);

    // Frozen with the report, still counted.
    const ready = await call(
      'post',
      sa,
      `/api/invoice-reports/${cur.id}/ready`,
      {},
    );
    // (the month is not over yet: it cannot be closed)
    expect(ready.status).toBe(400);
    // Move the report to last-last month to close it.
    await t.db.query(`UPDATE invoice_reports SET month = $1 WHERE id = $2`, [
      monthsAgo(2),
      cur.id,
    ]);
    const closed = await call(
      'post',
      sa,
      `/api/invoice-reports/${cur.id}/ready`,
      {},
    );
    expect(closed.status).toBe(201);
    expect(closed.body.toKenova).toBe('-80.00');
    expect(
      closed.body.lines.some((l: { adjustment?: object }) => l.adjustment),
    ).toBe(true);
    // Closed: no more corrections; back to review keeps them.
    expect(
      (
        await call('post', sa, `/api/invoice-reports/${cur.id}/adjustments`, {
          description: 'x',
          amount: 1,
        })
      ).status,
    ).toBe(409);
    const back = await call(
      'post',
      sa,
      `/api/invoice-reports/${cur.id}/review`,
    );
    expect(back.body.toKenova).toBe('-80.00');
    const del = await call(
      'delete',
      sa,
      `/api/invoice-reports/${cur.id}/adjustments/${line.orderId}`,
    );
    expect(del.status).toBe(200);
    expect(del.body.lines).toHaveLength(0);

    // Finanzas counts the correction in the month of its invoice.
    await call('post', sa, `/api/invoice-reports/${cur.id}/adjustments`, {
      description: 'Falta cobrar',
      amount: 121,
    });
    const fin = await call(
      'get',
      sa,
      `/api/finance/summary?from=${monthsAgo(2)}&to=${now}`,
    );
    const m = (
      fin.body.months as { month: string; partnerIncome: string }[]
    ).find((x) => x.month === monthsAgo(2));
    expect(m?.partnerIncome).toBe('121.00');
  });
});
