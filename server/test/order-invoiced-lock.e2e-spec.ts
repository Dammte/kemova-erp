import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/**
 * Daniel, 2026-12-12 (audit A2): an order already in a closed invoice is not
 * changed behind the invoice's back.
 */
describe('Orders in a closed invoice', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let vcId: string;
  let clientId: string;

  const call = (
    m: 'post' | 'patch' | 'get',
    c: string,
    u: string,
    b: object = {},
  ) => t.http()[m](u).set('Cookie', c).set('Origin', ORIGIN).send(b);
  const month = (() => {
    const d = new Date();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - 1);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid',
      year: 'numeric',
      month: '2-digit',
    }).format(d);
  })();
  const finishedLastMonth = async () => {
    const o = (
      await call('post', vc, '/api/service-orders', {
        clientId,
        totalPrice: 100,
      })
    ).body;
    await call('patch', sa, `/api/service-orders/${o.id}`, {
      status: 'finalizado',
      result: 'repaired',
      workDone: 'Reparada',
    });
    await t.db.query(
      `UPDATE service_orders SET "finishedAt" = ($1 || '-10 12:00')::timestamptz WHERE id=$2`,
      [month, o.id],
    );
    return o.id as string;
  };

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

  it('changes freely while the invoice is in review, locks once it is ready', async () => {
    const id = await finishedLastMonth();
    const rep = (
      await call('post', sa, '/api/invoice-reports', { storeId: vcId, month })
    ).body;
    // In review: the price still changes (and the order recounts).
    expect(
      (await call('patch', vc, `/api/service-orders/${id}`, { totalPrice: 90 }))
        .status,
    ).toBe(200);
    await call('post', sa, `/api/invoice-reports/${rep.id}/ready`, {});

    const price = await call('patch', vc, `/api/service-orders/${id}`, {
      totalPrice: 10,
    });
    expect(price.status).toBe(409);
    expect(price.body.code).toBe('ORDER_INVOICED');
    // Same price sent again, notes and delivering are not changes to the invoice.
    expect(
      (await call('patch', vc, `/api/service-orders/${id}`, { totalPrice: 90 }))
        .status,
    ).toBe(200);
    for (const status of ['en_progreso', 'cancelado', 'pendiente_piezas']) {
      expect(
        (await call('patch', sa, `/api/service-orders/${id}`, { status }))
          .status,
      ).toBe(409);
    }
    expect(
      (
        await call('patch', vc, `/api/service-orders/${id}`, {
          status: 'entregado',
        })
      ).status,
    ).toBe(200);
    const row = (
      await t.db.query(
        `SELECT status, "totalPrice" FROM service_orders WHERE id=$1`,
        [id],
      )
    )[0];
    expect(row.status).toBe('entregado');
    expect(row.totalPrice).toBe('90.00');

    // Back to review: it can change again (no double billing: still one invoice).
    await call('post', sa, `/api/invoice-reports/${rep.id}/review`);
    expect(
      (await call('patch', sa, `/api/service-orders/${id}`, { totalPrice: 95 }))
        .status,
    ).toBe(200);
  });

  it('stays locked once registered in Odoo, and an order left out is free', async () => {
    const id = await finishedLastMonth();
    const left = await finishedLastMonth();
    const rep = (
      await call('post', sa, '/api/invoice-reports', { storeId: vcId, month })
    ).body;
    await t.db.query(`DELETE FROM invoice_exclusions`);
    await t
      .http()
      .put(`/api/invoice-reports/${rep.id}/exclusions/${left}`)
      .set('Cookie', sa)
      .set('Origin', ORIGIN)
      .send({ reason: 'No procede' });
    await call('post', sa, `/api/invoice-reports/${rep.id}/ready`, {});
    await call('post', sa, `/api/invoice-reports/${rep.id}/registered`, {
      odooRef: 'F-1',
    });
    const res = await call('patch', sa, `/api/service-orders/${id}`, {
      status: 'en_progreso',
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/apuntada en Odoo/);
    expect(
      (
        await call('patch', sa, `/api/service-orders/${left}`, {
          status: 'en_progreso',
        })
      ).status,
    ).toBe(200);
  });
});
