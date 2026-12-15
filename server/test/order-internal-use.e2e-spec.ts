import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/**
 * Daniel, 2026-12-15: an order a store runs for itself through the system is
 * marked by the owner and never counts in the invoice, commission or Finanzas.
 */
describe('Orders for the store’s own use', () => {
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
  const finished = async (price: number) => {
    const o = (
      await call('post', vc, '/api/service-orders', {
        clientId,
        totalPrice: price,
      })
    ).body;
    await call('patch', sa, `/api/service-orders/${o.id}`, {
      status: 'finalizado',
      result: 'repaired',
      workDone: 'Reparada',
    });
    return o.id as string;
  };
  const lines = async () =>
    (await call('get', sa, `/api/stores/${vcId}/commissions`)).body.lines as {
      orderId: string;
    }[];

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

  it('leaves the order out of the commissions and brings it back', async () => {
    const id = await finished(100);
    expect((await lines()).map((l) => l.orderId)).toContain(id);

    const marked = await call(
      'patch',
      sa,
      `/api/service-orders/${id}/internal-use`,
      {
        internalUse: true,
      },
    );
    expect(marked.status).toBe(200);
    expect((await lines()).map((l) => l.orderId)).not.toContain(id);
    const [{ total }] = await t.db.query(
      `SELECT sum("totalPrice")::text AS total FROM service_orders WHERE "internalUse"`,
    );
    expect(Number(total)).toBe(100);

    await call('patch', sa, `/api/service-orders/${id}/internal-use`, {
      internalUse: false,
    });
    expect((await lines()).map((l) => l.orderId)).toContain(id);
  });

  it('is the owner’s mark: a store cannot set it', async () => {
    const id = await finished(50);
    const res = await call(
      'patch',
      vc,
      `/api/service-orders/${id}/internal-use`,
      {
        internalUse: true,
      },
    );
    expect(res.status).toBe(403);
  });
});
