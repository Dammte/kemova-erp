import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

/** «Solo tú» (2026-12-03): each store downloads only its own orders and clients. */
describe('Excel de una tienda', () => {
  let t: TestContext;
  let sa: string;
  let store: string;
  let vc: string;

  const post = (cookie: string, url: string, body: object = {}) =>
    t.http().post(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);
  const intake = (
    cookie: string,
    firstName: string,
    model: string,
    phoneNumber: string,
    dni?: string,
  ) =>
    post(cookie, '/api/service-orders/intake', {
      client: { firstName, phoneNumber, dni },
      device: { type: 'movil', brand: 'Apple', model },
      order: { reportedFaults: ['battery'], totalPrice: 80 },
    });

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    store = await t.login(t.storeAdmin.email);
    const vcStore = (
      await post(sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
      })
    ).body.id as string;
    await post(sa, '/api/users', {
      username: 'villarcayo',
      fullName: 'Marta Ibáñez',
      email: 'vc@kenova.test',
      temporaryPassword: PASSWORD,
      storeId: vcStore,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = 'vc@kenova.test'`,
    );
    vc = await t.login('vc@kenova.test');

    expect(
      (await intake(store, 'Iker', 'iPhone 12', '611000111', '12345678Z'))
        .status,
    ).toBe(201);
    expect((await intake(vc, 'Marta', 'iPhone 13', '622000222')).status).toBe(
      201,
    );
    await post(store, '/api/clients', { firstName: 'Ane' });
    // A client only the administrator has: no store sees it.
    await post(sa, '/api/clients', { firstName: 'Jon' });
  });
  afterAll(() => t.close());

  it('is for store accounts only: the administrator has the full copy', async () => {
    expect((await post(sa, '/api/backup/store-export')).status).toBe(403);
  });

  it('gives the store its own orders and clients, nothing else', async () => {
    const res = await post(store, '/api/backup/store-export');
    expect(res.status).toBe(200);
    expect(res.body.storeName).toEqual(expect.any(String));
    expect(res.body.orders).toHaveLength(1);
    expect(res.body.orders[0]).toMatchObject({
      clientName: 'Iker',
      clientPhone: '611000111',
      clientDni: '12345678Z',
      deviceBrand: 'Apple',
      deviceModel: 'iPhone 12',
      reportedFaults: ['battery'],
      workshopStatus: null,
    });
    expect(
      res.body.clients.map((c: { firstName: string }) => c.firstName),
    ).toEqual(['Ane', 'Iker']);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('Marta');
    expect(text).not.toContain('Jon');
    expect(text).not.toContain('unlockSecret');
  });

  it('records who downloaded it', async () => {
    const [row] = await t.db.query(
      `SELECT metadata FROM audit_events WHERE action = 'STORE_DATA_EXPORTED' ORDER BY "createdAt" DESC LIMIT 1`,
    );
    expect(row.metadata).toEqual({ orders: 1, clients: 2 });
  });

  it('the other store gets only its own', async () => {
    const res = await post(vc, '/api/backup/store-export');
    expect(res.body.storeName).toBe('Villarcayo');
    expect(
      res.body.orders.map((o: { clientName: string }) => o.clientName),
    ).toEqual(['Marta']);
  });
});
