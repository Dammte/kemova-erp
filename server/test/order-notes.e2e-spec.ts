import { ORIGIN, TestContext, createTestApp } from './utils/harness';

interface Note {
  id: number;
  content: string;
  createdById: string | null;
  createdBy: Record<string, unknown> | null;
}

describe('Internal notes of an order', () => {
  let t: TestContext;
  let cookie: string;
  let orderId: string;
  let base: string;

  const send = (url: string, body: object) =>
    t.http().post(url).set('Cookie', cookie).set('Origin', ORIGIN).send(body);

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.login(t.storeAdmin.email);
    const clientId = (
      (await send('/api/clients', { firstName: 'Noa' })).body as { id: string }
    ).id;
    orderId = (
      (await send('/api/service-orders', { clientId })).body as { id: string }
    ).id;
    base = `/api/service-orders/${orderId}/sticky-notes`;
  });
  afterAll(() => t.close());

  it('keeps who wrote each note and shows only their name', async () => {
    const res = await send(base, {
      content: 'No restaurar',
      type: 'important',
    });
    expect(res.status).toBe(201);
    const created = res.body as Note;
    expect(created.createdById).toBe(t.storeAdmin.id);
    expect(created.createdBy).toEqual({
      id: t.storeAdmin.id,
      fullName: 'Usuario STORE_ADMIN',
    });

    const list = (
      await t.http().get(base).set('Cookie', cookie).set('Origin', ORIGIN)
    ).body as Note[];
    expect(list.map((n) => n.createdBy)).toEqual([
      { id: t.storeAdmin.id, fullName: 'Usuario STORE_ADMIN' },
    ]);
  });

  it('notes from before authors were kept have none', async () => {
    await t.db.query(
      `INSERT INTO sticky_notes (content, type, "orderServiceId") VALUES ('Antigua', 'normal', $1)`,
      [orderId],
    );
    const list = (
      await t.http().get(base).set('Cookie', cookie).set('Origin', ORIGIN)
    ).body as Note[];
    expect(list.find((n) => n.content === 'Antigua')?.createdBy).toBeNull();
  });

  describe("a store's important note waits for the admin in «Hoy»", () => {
    interface Pending {
      id: number;
      orderId: string;
      code: string;
      store: string;
      author: string | null;
      type: string;
      content: string;
    }
    const pending = async (who: string) =>
      (
        await t
          .http()
          .get('/api/today')
          .set('Cookie', who)
          .set('Origin', ORIGIN)
      ).body as { storeNotes: { total: number; rows: Pending[] } | null };

    it("lists urgent first, hides normal and the admin's own, and drops it once reviewed", async () => {
      const sa = await t.login(t.superAdmin.email);
      const before = (await pending(sa)).storeNotes!.total;
      const important = (
        await send(base, { content: 'Revisar cierre', type: 'important' })
      ).body as Note;
      const urgent = (
        await send(base, { content: 'Cliente espera', type: 'urgent' })
      ).body as Note;
      await send(base, { content: 'Solo para saber', type: 'normal' });
      await t
        .http()
        .post(base)
        .set('Cookie', sa)
        .set('Origin', ORIGIN)
        .send({ content: 'Mía', type: 'urgent' });

      const list = (await pending(sa)).storeNotes!;
      expect(list.total).toBe(before + 2);
      const mine = list.rows.filter(
        (r) => r.orderId === orderId && r.content !== 'No restaurar',
      );
      expect(mine.map((r) => r.content)).toEqual([
        'Cliente espera',
        'Revisar cierre',
      ]);
      expect(mine[0]).toMatchObject({
        id: urgent.id,
        type: 'urgent',
        author: 'Usuario STORE_ADMIN',
      });
      expect(typeof mine[0].code).toBe('string');
      expect(typeof mine[0].store).toBe('string');

      // A store neither sees the list nor marks notes read.
      expect((await pending(cookie)).storeNotes).toBeNull();
      const review = (who: string, id: number) =>
        t
          .http()
          .post(`${base}/${id}/review`)
          .set('Cookie', who)
          .set('Origin', ORIGIN);
      expect((await review(cookie, important.id)).status).toBe(403);

      const res = await review(sa, important.id);
      expect(res.status).toBe(201);
      expect((res.body as { reviewedAt: string }).reviewedAt).toBeTruthy();
      // Twice is harmless.
      expect((await review(sa, important.id)).status).toBe(201);
      const after = (await pending(sa)).storeNotes!.rows;
      expect(after.map((r) => r.content)).toContain('Cliente espera');
      expect(after.map((r) => r.content)).not.toContain('Revisar cierre');
    });
  });
});
