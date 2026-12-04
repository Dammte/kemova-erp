import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/**
 * Daniel, 2026-12-04: orders from earlier days can be typed in later, with
 * the day the device really came in.
 */
describe('Order entry date', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let other: string;
  let clientId: string;

  const send = (cookie: string, url: string, body: object = {}) =>
    t.http().post(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);
  const setDate = (cookie: string, id: string, receivedAt: string) =>
    t
      .http()
      .patch(`/api/service-orders/${id}/received-at`)
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .send({ receivedAt });
  const storeUser = async (name: string, prefix: string) => {
    const store = (await send(sa, '/api/stores', { name, city: name, prefix }))
      .body as { id: string };
    const email = `${prefix.toLowerCase()}@kenova.test`;
    await send(sa, '/api/users', {
      username: `tienda${prefix.toLowerCase()}`,
      fullName: `Tienda ${name}`,
      email,
      temporaryPassword: PASSWORD,
      storeId: store.id,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = $1`,
      [email],
    );
    return t.login(email);
  };

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    vc = await storeUser('Villarcayo', 'VC');
    other = await storeUser('Espinosa', 'ES');
    clientId = (
      (await send(vc, '/api/clients', { firstName: 'Sonia' })).body as {
        id: string;
      }
    ).id;
  });
  afterAll(() => t.close());

  it('the store moves its own order back to the day it came in, with a trace', async () => {
    const o = (await send(vc, '/api/service-orders', { clientId })).body as {
      id: string;
    };
    const day = new Date(Date.now() - 3 * 86_400_000);
    day.setUTCSeconds(0, 0);
    const res = await setDate(vc, o.id, day.toISOString());
    expect(res.status).toBe(200);
    expect((res.body as { createdAt: string }).createdAt).toBe(
      day.toISOString(),
    );

    const [h]: { description: string }[] = await t.db.query(
      `SELECT description FROM service_history
        WHERE "serviceOrderId" = $1 AND action = 'fecha_entrada'`,
      [o.id],
    );
    expect(h.description).toMatch(/^Fecha de entrada: .+ → .+$/);

    // The administrator can too.
    expect((await setDate(sa, o.id, day.toISOString())).status).toBe(200);
  });

  it('refuses the future, nonsense, and other stores', async () => {
    const o = (await send(vc, '/api/service-orders', { clientId })).body as {
      id: string;
    };
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const bad = await setDate(vc, o.id, tomorrow);
    expect(bad.status).toBe(400);
    expect(String((bad.body as { message: unknown }).message)).toMatch(
      /futura/,
    );
    expect((await setDate(vc, o.id, 'ayer')).status).toBe(400);
    expect((await setDate(other, o.id, new Date().toISOString())).status).toBe(
      404,
    );
  });
});
