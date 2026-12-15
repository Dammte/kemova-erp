import { ORIGIN, TestContext, createTestApp } from './utils/harness';

/** Daniel, 2026-12-15: the total can be changed from the list, never below what was charged. */
describe('Changing an order total', () => {
  let t: TestContext;
  let sa: string;
  let clientId: string;
  const call = (m: 'post' | 'patch' | 'get', u: string, b: object = {}) =>
    t.http()[m](u).set('Cookie', sa).set('Origin', ORIGIN).send(b);

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    clientId = (await call('post', '/api/clients', { firstName: 'Iker' })).body
      .id;
  });
  afterAll(() => t.close());

  it('accepts a new total and refuses one below the amount already charged', async () => {
    const o = (
      await call('post', '/api/service-orders', { clientId, totalPrice: 100 })
    ).body;
    const pay = await call('post', `/api/service-orders/${o.id}/payments`, {
      kind: 'charge',
      amount: 60,
      method: 'cash',
    });
    expect(pay.status).toBe(201);

    const low = await call('patch', `/api/service-orders/${o.id}`, {
      totalPrice: 50,
    });
    expect(low.status).toBe(400);
    expect(low.body.message).toMatch(/el total no puede ser menor/);

    const ok = await call('patch', `/api/service-orders/${o.id}`, {
      totalPrice: 120,
    });
    expect(ok.status).toBe(200);
    const after = (await call('get', `/api/service-orders/${o.id}`)).body;
    expect(Number(after.totalPrice)).toBe(120);
    expect(Number(after.balance)).toBe(60);
  });
});
