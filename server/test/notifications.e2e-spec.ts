import { ORIGIN, TestContext, createTestApp } from './utils/harness';

/** Daniel, 2026-12-15: the owner's bell. */
describe('Notifications', () => {
  let t: TestContext;
  let sa: string;
  let store: string;
  let orderId: string;
  const call = (m: 'post' | 'get', c: string, u: string, b: object = {}) =>
    t.http()[m](u).set('Cookie', c).set('Origin', ORIGIN).send(b);

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    store = await t.login(t.storeAdmin.email);
    const clientId = (
      await call('post', store, '/api/clients', { firstName: 'Iker' })
    ).body.id;
    orderId = (
      await call('post', store, '/api/service-orders', {
        clientId,
        totalPrice: 50,
      })
    ).body.id;
  });
  afterAll(() => t.close());

  it("rings for a store's urgent note, not for a normal one", async () => {
    await call('post', store, `/api/service-orders/${orderId}/sticky-notes`, {
      content: 'El cliente llamó',
      type: 'normal',
    });
    expect((await call('get', sa, '/api/notifications')).body.unread).toBe(0);
    await call('post', store, `/api/service-orders/${orderId}/sticky-notes`, {
      content: 'Necesita la pantalla hoy',
      type: 'urgent',
    });
    const list = (await call('get', sa, '/api/notifications')).body;
    expect(list.unread).toBe(1);
    expect(list.items[0]).toMatchObject({ kind: 'store_note', orderId });
    expect(list.items[0].title).toMatch(/Nota urgente en /);
  });

  it('marks one or all as read, and only the owner sees the bell', async () => {
    expect((await call('get', store, '/api/notifications')).status).toBe(403);
    const [item] = (await call('get', sa, '/api/notifications')).body.items;
    expect(
      (await call('post', sa, `/api/notifications/${item.id}/read`)).status,
    ).toBe(204);
    expect((await call('get', sa, '/api/notifications')).body.unread).toBe(0);
    expect((await call('post', sa, '/api/notifications/read-all')).status).toBe(
      204,
    );
  });
});
