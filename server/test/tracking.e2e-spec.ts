import { ORIGIN, PASSWORD, TestContext, createTestApp } from './utils/harness';

describe('Localiza mi reparación (POST /api/tracking)', () => {
  let t: TestContext;
  let code: string;

  const track = (body: object) =>
    t.http().post('/api/tracking').set('Origin', ORIGIN).send(body);

  beforeAll(async () => {
    t = await createTestApp();
    const sa = await t.login(t.superAdmin.email);
    const res = await t
      .http()
      .post('/api/service-orders/intake')
      .set('Cookie', sa)
      .set('Origin', ORIGIN)
      .send({
        client: {
          firstName: 'Lucía',
          lastName: 'Gómez',
          phoneNumber: '611 22 33 44',
        },
        device: { type: 'movil', brand: 'Apple', model: 'iPhone 13' },
        order: {
          status: 'en_progreso',
          reportedFaults: ['battery'],
          totalPrice: 4321,
        },
      });
    expect(res.status).toBe(201);
    code = (res.body as { code: string }).code;
  });
  afterAll(() => t.close());

  it('shows how the repair goes, without signing in, and nothing personal', async () => {
    const res = await track({
      code: code.toLowerCase().replace(/-0+/, '-'),
      phone: '+34 611 223 344',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      code,
      status: 'en_progreso',
      label: 'En reparación',
      device: 'Apple iPhone 13',
      deliveredAt: null,
    });
    expect((res.body as { store: { name: string } }).store.name).toEqual(
      expect.any(String),
    );
    const text = JSON.stringify(res.body);
    for (const secret of ['Lucía', 'Gómez', '611 22', 'totalPrice', '4321']) {
      expect(text).not.toContain(secret);
    }
  });

  it('answers the same for a wrong code or a wrong phone', async () => {
    const wrongPhone = await track({ code, phone: '622 22 33 44' });
    const wrongCode = await track({ code: 'ZZ-9999', phone: '611223344' });
    const notACode = await track({ code: 'hola', phone: '611223344' });
    for (const res of [wrongPhone, wrongCode, notACode]) {
      expect(res.status).toBe(404);
    }
    const message = (r: { body: unknown }) =>
      (r.body as { message: string }).message;
    expect(message(wrongPhone)).toBe(message(wrongCode));
    // The last 4 digits are no longer enough: the whole phone is asked for.
    expect((await track({ code, phone: '3344' })).status).toBe(400);
    expect((await track({ code, phone: '611-22-hola' })).status).toBe(400);
  });

  it('reads the phone with spaces, dashes or the 0034 prefix', async () => {
    for (const phone of [
      '611223344',
      '0034 611-22-33-44',
      '(+34) 611 22 33 44',
    ]) {
      expect((await track({ code, phone })).status).toBe(200);
    }
  });
});

describe('Localizar reparación (GET /api/tracking/locate)', () => {
  let t: TestContext;
  let sa: string;
  let vc: string;
  let mp: { id: string; code: string };

  const locate = (cookie: string, code: string) =>
    t.http().get('/api/tracking/locate').query({ code }).set('Cookie', cookie);

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    const send = (cookie: string, url: string, body: object) =>
      t.http().post(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);
    const res = await send(sa, '/api/service-orders/intake', {
      client: {
        firstName: 'Lucía',
        lastName: 'Gómez',
        phoneNumber: '611223344',
      },
      device: { type: 'movil', brand: 'Apple', model: 'iPhone 13' },
      order: { status: 'en_progreso', reportedFaults: ['battery'] },
    });
    mp = res.body as { id: string; code: string };
    const store = (
      await send(sa, '/api/stores', {
        name: 'Villarcayo',
        city: 'Villarcayo',
        prefix: 'VC',
      })
    ).body as { id: string };
    await send(sa, '/api/users', {
      username: 'villarcayo',
      fullName: 'Tienda Villarcayo',
      email: 'vc@kenova.test',
      temporaryPassword: PASSWORD,
      storeId: store.id,
    });
    await t.db.query(
      `UPDATE users SET "mustChangePassword" = false WHERE email = 'vc@kenova.test'`,
    );
    vc = await t.login('vc@kenova.test');
  });
  afterAll(() => t.close());

  it('finds the order by its code alone, however it is typed', async () => {
    const res = await locate(sa, mp.code.toLowerCase().replace(/-0+/, ' '));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: mp.id,
      code: mp.code,
      status: 'en_progreso',
      label: 'En reparación',
      device: 'Apple iPhone 13',
      clientName: 'Lucía Gómez',
    });
  });

  it("does not find another store's order, nor without signing in", async () => {
    const other = await locate(vc, mp.code);
    const missing = await locate(vc, 'VC-9999');
    expect(other.status).toBe(404);
    expect((other.body as { message: string }).message).toBe(
      (missing.body as { message: string }).message,
    );
    const anonymous = await t
      .http()
      .get('/api/tracking/locate')
      .query({ code: mp.code });
    expect(anonymous.status).toBe(401);
  });
});
