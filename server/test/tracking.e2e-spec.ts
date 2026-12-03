import { ORIGIN, TestContext, createTestApp } from './utils/harness';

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
      phone: '3344',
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
    const wrongPhone = await track({ code, phone: '0000' });
    const wrongCode = await track({ code: 'ZZ-9999', phone: '3344' });
    const notACode = await track({ code: 'hola', phone: '3344' });
    for (const res of [wrongPhone, wrongCode, notACode]) {
      expect(res.status).toBe(404);
    }
    const message = (r: { body: unknown }) =>
      (r.body as { message: string }).message;
    expect(message(wrongPhone)).toBe(message(wrongCode));
    expect((await track({ code, phone: '33' })).status).toBe(400);
  });
});
