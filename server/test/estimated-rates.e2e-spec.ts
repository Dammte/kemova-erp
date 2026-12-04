import { ORIGIN, TestContext, createTestApp } from './utils/harness';

interface Row {
  id: string;
  category: string | null;
  price: string;
  estimated: boolean;
  available: boolean;
  model: { name: string; brand: string | null } | null;
}

/**
 * Daniel, 2026-12-04: a starting, hypothetical price for the usual repairs of
 * every model, to change later.
 */
describe('Estimated rates («Añadir tarifas orientativas»)', () => {
  let t: TestContext;
  let sa: string;
  let store: string;

  const post = (cookie: string, url: string, body: object = {}) =>
    t.http().post(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);
  const patch = (cookie: string, url: string, body: object) =>
    t.http().patch(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);
  const get = (cookie: string, url: string) =>
    t.http().get(url).set('Cookie', cookie);
  const ratesOf = async (model: string) =>
    ((await get(sa, '/api/services/catalog')).body as Row[]).filter(
      (r) => r.model?.name === model,
    );

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
    store = await t.login(t.storeAdmin.email);
    // The owner already priced the iPhone 13 screen: it stays as it is.
    const [m]: { id: string }[] = await t.db.query(
      `SELECT id FROM model WHERE name = 'iPhone 13'`,
    );
    await post(sa, '/api/services', {
      name: 'Pantalla iPhone 13',
      description: '',
      category: 'Pantalla',
      price: 139,
      modelId: m.id,
    });
  });
  afterAll(() => t.close());

  it('is for the owner only', async () => {
    expect((await get(store, '/api/services/estimates')).status).toBe(403);
    expect((await post(store, '/api/services/estimates')).status).toBe(403);
  });

  it('prices the usual repairs of each model by its range, marked, once', async () => {
    const before = (await get(sa, '/api/services/estimates')).body as {
      missing: number;
    };
    expect(before.missing).toBeGreaterThan(1000);

    const res = await post(sa, '/api/services/estimates');
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ created: before.missing });

    const iphone = await ratesOf('iPhone 13');
    const by = (c: string) => iphone.filter((r) => r.category === c);
    expect(by('Pantalla')).toEqual([
      expect.objectContaining({ price: '139.00', estimated: false }),
    ]);
    expect(by('Batería')).toEqual([
      expect.objectContaining({
        price: '69.00',
        estimated: true,
        available: true,
      }),
    ]);
    const cheap = await ratesOf('Galaxy A14');
    expect(cheap.find((r) => r.category === 'Batería')?.price).toBe('45.00');

    expect((await get(sa, '/api/services/estimates')).body).toEqual({
      missing: 0,
    });
    expect((await post(sa, '/api/services/estimates')).body).toEqual({
      created: 0,
    });
  });

  it('stops being «Orientativo» once the owner sets its price', async () => {
    const [battery] = (await ratesOf('iPhone 13')).filter(
      (r) => r.category === 'Batería',
    );
    // Saving it without touching the price keeps the mark.
    await patch(sa, `/api/services/${battery.id}`, { available: true });
    expect(
      (await ratesOf('iPhone 13')).find((r) => r.id === battery.id)?.estimated,
    ).toBe(true);
    await patch(sa, `/api/services/${battery.id}`, { price: 75 });
    expect(
      (await ratesOf('iPhone 13')).find((r) => r.id === battery.id),
    ).toMatchObject({ price: '75.00', estimated: false });
  });
});
