import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { AuthUser } from '../auth/auth.types';
import { madridOfUtcNaive } from '../common/madrid-time';
import { scopedStoreId } from '../common/store-scope';
import { Store } from '../stores/entities/store.entity';
import { OrderPayment } from '../service-order/entities/order-payment.entity';
import { PaymentMethod } from '../service-order/entities/service-order.entity';
import { CorrectCashLineDto } from './dto/correct-cash-line.dto';
import {
  CreateCashMovementDto,
  UpdateCashMovementDto,
} from './dto/create-cash-movement.dto';
import { SaveCashCountDto } from './dto/save-cash-count.dto';
import {
  CashCorrection,
  CashCorrectionField,
} from './entities/cash-correction.entity';
import { CashCount } from './entities/cash-count.entity';
import { CashMovement as CashMovementEntity } from './entities/cash-movement.entity';

const TZ = 'Europe/Madrid';
export const CASH_METHODS = [
  'cash',
  'card',
  'bizum',
  'transfer',
  'other',
] as const;
export type CashMethod = (typeof CASH_METHODS)[number];

/**
 * The cash day a timestamp belongs to in store `s`: its local (Spain) date,
 * or the next one when it falls at or after the store's closing time.
 * Before opening it stays on the same date, the day about to open.
 */
export const cashDay = (ts: string) =>
  `(CASE WHEN (${ts} AT TIME ZONE '${TZ}')::time >= s."cashClosesAt"
         THEN (${ts} AT TIME ZONE '${TZ}')::date + 1
         ELSE (${ts} AT TIME ZONE '${TZ}')::date END)`;
const offHours = (ts: string) =>
  `((${ts} AT TIME ZONE '${TZ}')::time < s."cashOpensAt"
    OR (${ts} AT TIME ZONE '${TZ}')::time >= s."cashClosesAt")`;

/**
 * Payments that are real money in the till. Excluded: saldo a favor (no
 * money moves) and the "migrated" charges, which only carry the amount an
 * order had paid before payments existed, dated when it was migrated.
 */
const TILL = `p.method <> 'credit' AND p.origin <> 'migrated'`;
const signed = `CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END`;
const manualSigned = `CASE WHEN m.kind = 'out' THEN -m.amount ELSE m.amount END`;

const NOT_MAIN =
  'Solo el dinero del taller de Kemova cuenta en Finanzas: el de una tienda aliada es suyo';

/** One line of a cash day: a payment of an order, or cash put in or taken out by hand. */
export interface CashLine {
  id: string;
  kind: 'charge' | 'refund' | 'in' | 'out';
  at: string;
  offHours: boolean;
  method: CashMethod;
  /** Signed: refunds and exits are negative. */
  amount: string;
  /** A payment's note, or the reason for an entry or exit. */
  note: string | null;
  /** Null for an entry or exit. */
  orderId: string | null;
  orderCode: string | null;
  clientName: string | null;
  userName: string | null;
  /** An entry or exit that counts in Finanzas; always false for a payment. */
  inFinance: boolean;
  /** The last correction of a closed day's line, if any. */
  corrected: {
    by: string | null;
    at: string;
    /** A method, or an amount with two decimals. */
    before: string;
    reason: string;
  } | null;
}

export interface CashDay {
  store: {
    id: string;
    name: string;
    /** Kemova's own workshop: only its entries and exits can count in Finanzas. */
    isMain: boolean;
    opensAt: string;
    closesAt: string;
  };
  date: string;
  /** open: the current cash day; closed: an earlier one. */
  status: 'open' | 'closed';
  byMethod: Record<CashMethod, { amount: string; count: number }>;
  /** Payments only, net of refunds, every method; entries and exits are not takings. */
  total: string;
  cash: {
    /**
     * Cash when the day opened: the last counted cash before it (or the
     * store's float if never counted) plus every cash day since.
     */
    float: string;
    charges: string;
    refunds: string;
    /** Entries minus exits. */
    manual: string;
    expected: string;
  };
  /** The optional count; null when nobody counted. */
  count: {
    cash: string | null;
    terminal: string | null;
    note: string | null;
    countedBy: string | null;
    countedAt: string;
  } | null;
  movements: CashLine[];
}

/** One cash day in the week summary. */
export interface CashWeekDay {
  date: string;
  status: 'open' | 'closed';
  /** Payments by method, net of refunds. */
  byMethod: Record<CashMethod, string>;
  total: string;
  /** Entries minus exits. */
  manual: string;
  /** Payments plus entries and exits. */
  movements: number;
  counted: boolean;
  /** Devices taken in and handed back that (Spain) calendar day. */
  received: number;
  delivered: number;
}

/** Design 3.2 «Semana»: Monday to Sunday, one row per cash day up to today's. */
export interface CashWeek {
  store: CashDay['store'];
  from: string;
  to: string;
  days: CashWeekDay[];
  byMethod: Record<CashMethod, string>;
  total: string;
  manual: string;
  received: number;
  delivered: number;
}

/**
 * Design 3.2 «Movimientos de dinero»: a record of the money that came in and
 * went out of a store's till, per cash day. Nobody opens or closes the day:
 * the store's cash hours do. A partner may correct a closed day's line.
 */
@Injectable()
export class CashService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  /** The store to look at: a store account's own; a partner's choice or the main store. */
  private async storeFor(actor: AuthUser, storeId?: string): Promise<Store> {
    const own = scopedStoreId(actor);
    if (own && storeId && storeId !== own) {
      throw new NotFoundException('Tienda no encontrada');
    }
    const repo = this.db.getRepository(Store);
    const id = own ?? storeId;
    const store = id
      ? await repo.findOne({ where: { id } })
      : await repo.findOne({ where: { isMain: true } });
    if (!store) throw new NotFoundException('Tienda no encontrada');
    return store;
  }

  async day(
    actor: AuthUser,
    storeId?: string,
    date?: string,
  ): Promise<CashDay> {
    const store = await this.storeFor(actor, storeId);
    const [{ current }] = await this.db.query<{ current: string }[]>(
      `SELECT ${cashDay('now()')}::text AS current FROM stores s WHERE s.id = $1`,
      [store.id],
    );
    const day = date ?? current;
    if (
      Number.isNaN(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day
    ) {
      throw new BadRequestException('Fecha no válida');
    }
    if (day > current) {
      throw new BadRequestException('Ese día de caja todavía no ha empezado');
    }

    const movements = await this.db.query<CashLine[]>(
      `SELECT * FROM (
         SELECT p.id, p.kind, p."createdAt" AS at, ${offHours('p."createdAt"')} AS "offHours",
                p.method, (${signed})::numeric(12,2)::text AS amount, p.note,
                o.id AS "orderId", o.code AS "orderCode",
                trim(c."firstName" || ' ' || coalesce(c."lastName", '')) AS "clientName",
                u."fullName" AS "userName", false AS "inFinance",
                (SELECT json_build_object('by', cu."fullName", 'at', k."createdAt", 'before', k.before, 'reason', k.reason)
                   FROM cash_corrections k LEFT JOIN users cu ON cu.id = k."createdById"
                  WHERE k."paymentId" = p.id ORDER BY k."createdAt" DESC LIMIT 1) AS corrected
           FROM order_payments p
           JOIN stores s ON s.id = p."storeId"
           JOIN service_orders o ON o.id = p."orderId"
           JOIN client c ON c.id = o."clientId"
           LEFT JOIN users u ON u.id = p."createdById"
          WHERE p."storeId" = $1 AND ${TILL} AND ${cashDay('p."createdAt"')} = $2::date
         UNION ALL
         SELECT m.id, m.kind, m."createdAt", ${offHours('m."createdAt"')},
                'cash', (${manualSigned})::numeric(12,2)::text, m.reason,
                NULL, NULL, NULL, u."fullName", m."inFinance",
                (SELECT json_build_object('by', cu."fullName", 'at', k."createdAt", 'before', k.before, 'reason', k.reason)
                   FROM cash_corrections k LEFT JOIN users cu ON cu.id = k."createdById"
                  WHERE k."movementId" = m.id ORDER BY k."createdAt" DESC LIMIT 1) AS corrected
           FROM cash_movements m
           JOIN stores s ON s.id = m."storeId"
           LEFT JOIN users u ON u.id = m."createdById"
          WHERE m."storeId" = $1 AND ${cashDay('m."createdAt"')} = $2::date
       ) t ORDER BY t.at, t.id`,
      [store.id, day],
    );
    // The day starts from the last count of cash before it, or the store's
    // float, plus the cash of every day in between.
    const [last] = await this.db.query<{ date: string; cash: string }[]>(
      `SELECT k.date::text AS date, k.cash::text AS cash FROM cash_counts k
        WHERE k."storeId" = $1 AND k.cash IS NOT NULL AND k.date < $2::date
        ORDER BY k.date DESC LIMIT 1`,
      [store.id, day],
    );
    const since = last?.date ?? null;
    const [before] = await this.db.query<{ cash: string }[]>(
      `SELECT (
         (SELECT coalesce(sum(${signed}), 0)
            FROM order_payments p JOIN stores s ON s.id = p."storeId"
           WHERE p."storeId" = $1 AND ${TILL} AND p.method = 'cash'
             AND ${cashDay('p."createdAt"')} < $2::date
             AND ($3::date IS NULL OR ${cashDay('p."createdAt"')} > $3::date))
         + (SELECT coalesce(sum(${manualSigned}), 0)
              FROM cash_movements m JOIN stores s ON s.id = m."storeId"
             WHERE m."storeId" = $1 AND ${cashDay('m."createdAt"')} < $2::date
               AND ($3::date IS NULL OR ${cashDay('m."createdAt"')} > $3::date))
       )::numeric(12,2)::text AS cash`,
      [store.id, day, since],
    );
    const [count] = await this.db.query<NonNullable<CashDay['count']>[]>(
      `SELECT k.cash::text AS cash, k.terminal::text AS terminal, k.note,
              u."fullName" AS "countedBy", k."countedAt"
         FROM cash_counts k LEFT JOIN users u ON u.id = k."countedById"
        WHERE k."storeId" = $1 AND k.date = $2::date`,
      [store.id, day],
    );

    const cents = (v: string | number) => Math.round(Number(v) * 100);
    const eur = (c: number) => (c / 100).toFixed(2);
    const byMethod = Object.fromEntries(
      CASH_METHODS.map((m) => [m, { amount: 0, count: 0 }]),
    ) as Record<CashMethod, { amount: number; count: number }>;
    let charges = 0;
    let refunds = 0;
    let manual = 0;
    for (const m of movements) {
      const amount = cents(m.amount);
      if (m.kind === 'in' || m.kind === 'out') {
        manual += amount;
        continue;
      }
      byMethod[m.method].amount += amount;
      byMethod[m.method].count += 1;
      if (m.method === 'cash') {
        if (amount < 0) refunds += amount;
        else charges += amount;
      }
    }
    const float = cents(last?.cash ?? store.cashFloat) + cents(before.cash);
    return {
      store: {
        id: store.id,
        name: store.name,
        isMain: store.isMain,
        opensAt: store.cashOpensAt.slice(0, 5),
        closesAt: store.cashClosesAt.slice(0, 5),
      },
      date: day,
      status: day === current ? 'open' : 'closed',
      byMethod: Object.fromEntries(
        CASH_METHODS.map((m) => [
          m,
          { amount: eur(byMethod[m].amount), count: byMethod[m].count },
        ]),
      ) as CashDay['byMethod'],
      total: eur(CASH_METHODS.reduce((sum, m) => sum + byMethod[m].amount, 0)),
      cash: {
        float: eur(float),
        charges: eur(charges),
        refunds: eur(refunds),
        manual: eur(manual),
        expected: eur(float + charges + refunds + manual),
      },
      count: count ?? null,
      movements,
    };
  }

  /**
   * Design 3.2 «Semana»: the Monday-to-Sunday week holding `date` (default
   * the current cash day), summed per cash day like the day view. Days that
   * have not started yet are left out.
   */
  async week(
    actor: AuthUser,
    storeId?: string,
    date?: string,
  ): Promise<CashWeek> {
    const store = await this.storeFor(actor, storeId);
    const [{ current }] = await this.db.query<{ current: string }[]>(
      `SELECT ${cashDay('now()')}::text AS current FROM stores s WHERE s.id = $1`,
      [store.id],
    );
    const day = date ?? current;
    if (
      Number.isNaN(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day
    ) {
      throw new BadRequestException('Fecha no válida');
    }
    if (day > current) {
      throw new BadRequestException('Ese día de caja todavía no ha empezado');
    }
    const rows = await this.db.query<
      {
        date: string;
        method: CashMethod | null;
        payments: string;
        manual: string;
        movements: number;
        counted: boolean;
        received: number;
        delivered: number;
      }[]
    >(
      `WITH bounds AS (
         SELECT date_trunc('week', $2::date)::date AS since,
                least(date_trunc('week', $2::date)::date + 6, $3::date) AS until
       ), days AS (
         SELECT g::date AS d FROM bounds, generate_series(since, until, interval '1 day') g
       ), pay AS (
         SELECT ${cashDay('p."createdAt"')} AS d, p.method, ${signed} AS amount
           FROM order_payments p JOIN stores s ON s.id = p."storeId"
          WHERE p."storeId" = $1 AND ${TILL}
       ), man AS (
         SELECT ${cashDay('m."createdAt"')} AS d, ${manualSigned} AS amount
           FROM cash_movements m JOIN stores s ON s.id = m."storeId"
          WHERE m."storeId" = $1
       )
       SELECT days.d::text AS date, x.method,
              coalesce(x.amount, 0)::numeric(12,2)::text AS payments,
              (SELECT coalesce(sum(amount), 0) FROM man WHERE man.d = days.d)::numeric(12,2)::text AS manual,
              ((SELECT count(*) FROM pay WHERE pay.d = days.d)
                + (SELECT count(*) FROM man WHERE man.d = days.d))::int AS movements,
              EXISTS (SELECT 1 FROM cash_counts k WHERE k."storeId" = $1 AND k.date = days.d) AS counted,
              (SELECT count(*)::int FROM service_orders o
                WHERE o."storeId" = $1 AND o."deletedAt" IS NULL
                  AND ${madridOfUtcNaive('o."createdAt"')}::date = days.d) AS received,
              (SELECT count(*)::int FROM service_orders o
                WHERE o."storeId" = $1 AND o."deletedAt" IS NULL AND o.status = 'entregado'
                  AND (o."deliveredAt" AT TIME ZONE 'Europe/Madrid')::date = days.d) AS delivered
         FROM days
         LEFT JOIN LATERAL (
           SELECT pay.method, sum(pay.amount) AS amount FROM pay
            WHERE pay.d = days.d GROUP BY pay.method
         ) x ON true
        ORDER BY days.d`,
      [store.id, day, current],
    );

    const cents = (v: string) => Math.round(Number(v) * 100);
    const eur = (c: number) => (c / 100).toFixed(2);
    const zero = () =>
      Object.fromEntries(CASH_METHODS.map((m) => [m, 0])) as Record<
        CashMethod,
        number
      >;
    const byDay = new Map<
      string,
      { methods: Record<CashMethod, number>; row: (typeof rows)[number] }
    >();
    for (const r of rows) {
      const entry = byDay.get(r.date) ?? { methods: zero(), row: r };
      if (r.method) entry.methods[r.method] += cents(r.payments);
      byDay.set(r.date, entry);
    }
    const week = zero();
    let manual = 0;
    const days: CashWeekDay[] = [...byDay.entries()].map(([d, e]) => {
      for (const m of CASH_METHODS) week[m] += e.methods[m];
      manual += cents(e.row.manual);
      return {
        date: d,
        status: d === current ? 'open' : 'closed',
        byMethod: Object.fromEntries(
          CASH_METHODS.map((m) => [m, eur(e.methods[m])]),
        ) as Record<CashMethod, string>,
        total: eur(CASH_METHODS.reduce((t, m) => t + e.methods[m], 0)),
        manual: e.row.manual,
        movements: e.row.movements,
        counted: e.row.counted,
        received: e.row.received,
        delivered: e.row.delivered,
      };
    });
    const [{ from }] = await this.db.query<{ from: string }[]>(
      `SELECT date_trunc('week', $1::date)::date::text AS from`,
      [day],
    );
    return {
      store: {
        id: store.id,
        name: store.name,
        isMain: store.isMain,
        opensAt: store.cashOpensAt.slice(0, 5),
        closesAt: store.cashClosesAt.slice(0, 5),
      },
      from,
      to: days.at(-1)?.date ?? from,
      days,
      byMethod: Object.fromEntries(
        CASH_METHODS.map((m) => [m, eur(week[m])]),
      ) as Record<CashMethod, string>,
      total: eur(CASH_METHODS.reduce((t, m) => t + week[m], 0)),
      manual: eur(manual),
      received: days.reduce((n, d) => n + d.received, 0),
      delivered: days.reduce((n, d) => n + d.delivered, 0),
    };
  }

  /**
   * Cash put in or taken out by hand. It goes to the cash day running now
   * (after closing, the next one), like a payment taken at the same time.
   */
  async addMovement(
    actor: AuthUser,
    dto: CreateCashMovementDto,
  ): Promise<{ id: string; date: string }> {
    const store = await this.storeFor(actor, dto.storeId);
    if (dto.inFinance && !store.isMain) {
      throw new BadRequestException(NOT_MAIN);
    }
    const saved = await this.db.getRepository(CashMovementEntity).save({
      storeId: store.id,
      kind: dto.kind,
      amount: dto.amount.toFixed(2),
      reason: dto.reason,
      inFinance: dto.inFinance ?? false,
      createdById: actor.id,
    });
    const [{ date }] = await this.db.query<{ date: string }[]>(
      `SELECT ${cashDay('$2::timestamptz')}::text AS date FROM stores s WHERE s.id = $1`,
      [store.id, saved.createdAt],
    );
    return { id: saved.id, date };
  }

  /**
   * Marks or unmarks an entry or exit as counting in Finanzas. It changes
   * no amount, so closed days can be marked too.
   */
  async setInFinance(
    id: string,
    dto: UpdateCashMovementDto,
  ): Promise<{ id: string; inFinance: boolean }> {
    const repo = this.db.getRepository(CashMovementEntity);
    const movement = await repo.findOne({
      where: { id },
      relations: { store: true },
    });
    if (!movement) throw new NotFoundException('Movimiento no encontrado');
    if (dto.inFinance && !movement.store?.isMain) {
      throw new BadRequestException(NOT_MAIN);
    }
    await repo.update(id, { inFinance: dto.inFinance });
    return { id, inFinance: dto.inFinance };
  }

  /**
   * Design 3.2 «Corregir un día cerrado» (partners only): the method of a
   * charge or refund, or the amount of an entry or exit, of a closed cash
   * day. A payment's amount is not corrected here: that is a refund, so the
   * order's payments keep adding up to what it has paid.
   */
  async correct(actor: AuthUser, dto: CorrectCashLineDto): Promise<CashDay> {
    const store = await this.storeFor(actor, dto.storeId);
    const [line] = await this.db.query<
      {
        source: 'payment' | 'movement';
        method: string;
        amount: string;
        date: string;
        current: string;
      }[]
    >(
      `SELECT 'payment' AS source, p.method, p.amount::text AS amount,
              ${cashDay('p."createdAt"')}::text AS date, ${cashDay('now()')}::text AS current
         FROM order_payments p JOIN stores s ON s.id = p."storeId"
        WHERE p.id = $2 AND p."storeId" = $1 AND ${TILL}
       UNION ALL
       SELECT 'movement', 'cash', m.amount::text,
              ${cashDay('m."createdAt"')}::text, ${cashDay('now()')}::text
         FROM cash_movements m JOIN stores s ON s.id = m."storeId"
        WHERE m.id = $2 AND m."storeId" = $1`,
      [store.id, dto.lineId],
    );
    if (!line) throw new NotFoundException('Movimiento no encontrado');
    if (line.date >= line.current) {
      throw new BadRequestException(
        'El día de caja sigue abierto: se corrige desde la orden',
      );
    }

    let field: CashCorrectionField;
    let before: string;
    let after: string;
    if (line.source === 'payment') {
      if (dto.amount !== undefined) {
        throw new BadRequestException(
          'El importe de un cobro se corrige con una devolución',
        );
      }
      if (!dto.method) throw new BadRequestException('Elige la forma de pago');
      field = CashCorrectionField.METHOD;
      before = line.method;
      after = dto.method;
    } else {
      if (dto.method !== undefined) {
        throw new BadRequestException(
          'Las entradas y salidas son siempre en efectivo',
        );
      }
      if (dto.amount === undefined) {
        throw new BadRequestException('Escribe el importe');
      }
      field = CashCorrectionField.AMOUNT;
      before = line.amount;
      after = dto.amount.toFixed(2);
    }
    if (before === after) {
      throw new BadRequestException('No hay nada que corregir');
    }

    await this.db.transaction(async (tx) => {
      if (line.source === 'payment') {
        await tx
          .getRepository(OrderPayment)
          .update({ id: dto.lineId }, { method: after as PaymentMethod });
      } else {
        await tx
          .getRepository(CashMovementEntity)
          .update({ id: dto.lineId }, { amount: after });
      }
      await tx.getRepository(CashCorrection).insert({
        storeId: store.id,
        paymentId: line.source === 'payment' ? dto.lineId : null,
        movementId: line.source === 'movement' ? dto.lineId : null,
        field,
        before,
        after,
        reason: dto.reason,
        createdById: actor.id,
      });
    });
    return this.day(actor, store.id, line.date);
  }

  /**
   * Saves the optional count of the cash day running now. It can be saved
   * again until the day closes; a closed day's count is not changed here.
   */
  async saveCount(actor: AuthUser, dto: SaveCashCountDto): Promise<CashDay> {
    const store = await this.storeFor(actor, dto.storeId);
    const cash = dto.cash ?? null;
    const terminal = dto.terminal ?? null;
    if (cash === null && terminal === null) {
      throw new BadRequestException(
        'Escribe el efectivo contado o el total del datáfono',
      );
    }
    const [{ current }] = await this.db.query<{ current: string }[]>(
      `SELECT ${cashDay('now()')}::text AS current FROM stores s WHERE s.id = $1`,
      [store.id],
    );
    await this.db.getRepository(CashCount).upsert(
      {
        storeId: store.id,
        date: current,
        cash: cash === null ? null : cash.toFixed(2),
        terminal: terminal === null ? null : terminal.toFixed(2),
        note: dto.note ?? null,
        countedById: actor.id,
      },
      ['storeId', 'date'],
    );
    return this.day(actor, store.id, current);
  }
}
