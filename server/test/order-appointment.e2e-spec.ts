import { ORIGIN, TestContext, createTestApp } from './utils/harness';

interface Appointment {
  id: string;
  code: string;
  status: string;
  note: string | null;
  dayOffset: number;
}

/** Daniel, 2026-12-06: the starting status and the client's appointment. */
describe('Order appointment (starting status, Panel)', () => {
  let t: TestContext;
  let sa: string;
  let phone = 611000000;

  const send = (method: 'post' | 'patch', url: string, body: object) =>
    t.http()[method](url).set('Cookie', sa).set('Origin', ORIGIN).send(body);
  const intake = (order: object) => {
    phone += 1;
    return send('post', '/api/service-orders/intake', {
      client: { firstName: 'Irene', phoneNumber: String(phone) },
      device: { type: 'movil', brand: 'Apple', model: 'iPhone 13' },
      order: { reportedFaults: ['battery'], ...order },
    });
  };
  /** An instant N days from now at 10:30 Madrid, as the client sends it. */
  const at = async (days: number, time = '10:30') => {
    const [{ iso }] = await t.db.query<{ iso: string }[]>(
      `SELECT to_char((((now() AT TIME ZONE 'Europe/Madrid')::date + $1::int)::timestamp
                + $2::time) AT TIME ZONE 'Europe/Madrid' AT TIME ZONE 'UTC',
                'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS iso`,
      [days, time],
    );
    return iso;
  };
  const appointments = async () => {
    const res = await t.http().get('/api/today').set('Cookie', sa);
    expect(res.status).toBe(200);
    return res.body.appointments as { total: number; rows: Appointment[] };
  };

  beforeAll(async () => {
    t = await createTestApp();
    sa = await t.login(t.superAdmin.email);
  });
  afterAll(() => t.close());

  it('starts in the chosen open status, «En progreso» when none is given', async () => {
    const plain = await intake({});
    expect(plain.status).toBe(201);
    expect(plain.body.status).toBe('en_progreso');
    const parts = await intake({ status: 'pendiente_piezas' });
    expect(parts.body.status).toBe('pendiente_piezas');
    const done = await intake({ status: 'finalizado' });
    expect(done.status).toBe(400);
  });

  it('keeps the appointment of an order waiting on the client', async () => {
    const when = await at(0);
    const res = await intake({
      status: 'pendiente_cliente',
      appointmentAt: when,
      appointmentNote: '  Viene a las 10:30 con la factura  ',
    });
    expect(res.status).toBe(201);
    expect(new Date(res.body.appointmentAt).toISOString()).toBe(
      new Date(when).toISOString(),
    );
    expect(res.body.appointmentNote).toBe('Viene a las 10:30 con la factura');
  });

  it('refuses an appointment on an order that does not wait on the client', async () => {
    const res = await intake({
      status: 'en_progreso',
      appointmentAt: await at(1),
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Pendiente cliente/);
  });

  it('lists today, tomorrow and missed appointments on the Panel, in time order', async () => {
    await t.db.query(`UPDATE service_orders SET "appointmentAt" = NULL`);
    const make = async (days: number, time = '10:30') =>
      (
        await intake({
          status: 'pendiente_cliente',
          appointmentAt: await at(days, time),
        })
      ).body.id as string;
    const tomorrow = await make(1, '09:00');
    const today = await make(0, '17:00');
    const todayEarly = await make(0, '00:00');
    const missed = await make(-2);
    await make(2); // the day after tomorrow: not yet
    await make(-20); // missed too long ago
    const missedButStarted = await make(-1);
    await send('patch', `/api/service-orders/${missedButStarted}`, {
      status: 'en_progreso',
    });
    const cancelled = await make(0, '12:00');
    await send('patch', `/api/service-orders/${cancelled}`, {
      status: 'cancelado',
      cancelReason: 'No vendrá',
    });

    const list = await appointments();
    expect(list.rows.map((r) => [r.id, r.dayOffset])).toEqual([
      [missed, -2],
      [todayEarly, 0],
      [today, 0],
      [tomorrow, 1],
    ]);
    expect(list.total).toBe(4);
  });

  it('moves or clears the appointment later, and the history says so', async () => {
    const id = (
      await intake({ status: 'pendiente_cliente', appointmentAt: await at(1) })
    ).body.id as string;
    const moved = await send('patch', `/api/service-orders/${id}`, {
      appointmentAt: await at(3, '16:15'),
      appointmentNote: 'Trae el cargador',
    });
    expect(moved.status).toBe(200);
    const history = await t.db.query<{ description: string }[]>(
      `SELECT description FROM service_history WHERE "serviceOrderId" = $1 AND description LIKE 'Edición%'`,
      [id],
    );
    expect(history[0].description).toMatch(
      /Cita: \d\d\/\d\d 10:30 → \d\d\/\d\d 16:15 · Nota de la cita: vacío → Trae el cargador/,
    );
    const cleared = await send('patch', `/api/service-orders/${id}`, {
      appointmentAt: null,
      appointmentNote: null,
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body.appointmentAt).toBeNull();

    await send('patch', `/api/service-orders/${id}`, {
      status: 'cancelado',
      cancelReason: 'No vendrá',
    });
    const late = await send('patch', `/api/service-orders/${id}`, {
      appointmentAt: await at(1),
    });
    expect(late.status).toBe(400);
  });
});
