import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { AuthUser } from '../auth/auth.types';
import { madridOfUtcNaive } from '../common/madrid-time';
import { scopedStoreId } from '../common/store-scope';
import { QUOTE_VALID_DAYS } from '../quotes/entities/quote.entity';
import { Store } from '../stores/entities/store.entity';
import { UserRole } from '../users/entities/user.entity';

/** Days in "Pendiente de piezas" after which a part counts as late. */
export const LATE_PART_DAYS = 7;
/** Days finished and not collected after which the device needs a call. */
export const UNCOLLECTED_DAYS = 30;
/**
 * Design 2.4: open quotes are flagged on the Panel from day 25 of their 30,
 * so the client can still be called before the price lapses.
 */
export const QUOTE_WARN_DAYS_LEFT = QUOTE_VALID_DAYS - 25;
/** Rows shown in each list; the total says how many there are. */
const LIST_LIMIT = 5;
/** Appointments are the day's plan: show more of them. */
const APPOINTMENT_LIMIT = 20;
/** An appointment the client missed stays on the Panel this many days. */
export const MISSED_APPOINTMENT_DAYS = 14;
const TZ = 'Europe/Madrid';

/** Local (Spain) calendar day of a timestamptz column, for "today". */
const day = (col: string) => `(${col} AT TIME ZONE '${TZ}')::date`;
/** The same for service_orders."createdAt", a timestamp without time zone. */
const createdDay = (col: string) => `${madridOfUtcNaive(col)}::date`;
const TODAY = `(now() AT TIME ZONE '${TZ}')::date`;

interface List<T> {
  total: number;
  rows: T[];
}

export interface TodaySummary {
  date: string;
  counts: {
    received: number;
    receivedLastWeek: number;
    inProgress: number;
    inProgressUrgent: number;
    waitingParts: number;
    waitingPartsLate: number;
    ready: number;
    readyNotNotified: number;
    collectedToday: string;
    pendingBalance: string;
  };
  toNotify: List<{
    id: string;
    code: string;
    clientName: string;
    model: string | null;
    days: number;
  }>;
  lateParts: List<{
    id: string;
    code: string;
    clientName: string;
    model: string | null;
    days: number;
  }>;
  uncollected: List<{
    id: string;
    code: string;
    clientName: string;
    phone: string | null;
    model: string | null;
    days: number;
    balance: string;
    notices: number;
  }>;
  /** Draft or sent quotes that lapse within QUOTE_WARN_DAYS_LEFT days. */
  expiringQuotes: List<{
    id: string;
    code: string;
    clientName: string;
    validUntil: string;
    daysLeft: number;
  }>;
  /** Partners only: stock is theirs (decision 5); null for a store. */
  lowStock: List<{
    id: string;
    sku: string;
    name: string;
    stock: number;
    minimalStock: number;
  }> | null;
  /**
   * Design R3: shipments on their way to whoever looks: to the workshop for
   * the partners (from the chosen store, if any), to its own store for a store.
   */
  incoming: List<{
    id: string;
    code: string;
    fromStore: string;
    devices: number;
    sentAt: string;
  }>;
  /**
   * Daniel, 2026-12-06: clients expected today or tomorrow on open orders,
   * and those expected earlier still «Pendiente cliente» (they did not come).
   */
  appointments: List<{
    id: string;
    code: string;
    clientName: string;
    phone: string | null;
    model: string | null;
    status: string;
    at: string;
    note: string | null;
    /** 0 today, 1 tomorrow, negative: overdue. */
    dayOffset: number;
  }>;
  /** Partners only: supplier orders still to check and receive. */
  supplierOrders: List<{
    id: string;
    reference: string;
    supplier: string;
    lines: number;
    /** The order's total; «total» is the count of orders. */
    amount: string | null;
    supplierStatus: string | null;
  }> | null;
  /** Partners only: important or urgent notes from a store, not read yet. */
  storeNotes: List<{
    id: number;
    orderId: string;
    code: string;
    store: string;
    author: string | null;
    type: 'important' | 'urgent';
    content: string;
    createdAt: string;
  }> | null;
}

/**
 * Design 3.1 «Hoy»: what needs doing today, in one read. Counts and short
 * lists for one store, or every store for the partners. No VAT or invoicing
 * figures: only operations and internal takings.
 */
@Injectable()
export class TodayService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  /** The store to look at: a store account's own; a partner's choice or all. */
  private async storeFor(
    actor: AuthUser,
    storeId?: string,
  ): Promise<string | null> {
    const own = scopedStoreId(actor);
    if (own) {
      if (storeId && storeId !== own) {
        throw new NotFoundException('Tienda no encontrada');
      }
      return own;
    }
    if (!storeId) return null;
    const exists = await this.db
      .getRepository(Store)
      .exists({ where: { id: storeId } });
    if (!exists) throw new NotFoundException('Tienda no encontrada');
    return storeId;
  }

  async summary(actor: AuthUser, storeId?: string): Promise<TodaySummary> {
    const store = await this.storeFor(actor, storeId);
    // $1 is the store or null for all; every query filters orders the same way.
    const orders = `o."deletedAt" IS NULL AND ($1::uuid IS NULL OR o."storeId" = $1)`;
    const p = [store];
    const name = `trim(c."firstName" || ' ' || coalesce(c."lastName", ''))`;
    const from = `FROM service_orders o
      JOIN client c ON c.id = o."clientId"
      LEFT JOIN devices d ON d.id = o."deviceId"`;
    // When the order last went into "Pendiente de piezas" (from its history).
    const partsSince = `coalesce((SELECT max(h."performedAt") FROM service_history h
        WHERE h."serviceOrderId" = o.id AND h.action = 'cambio_estado'
          AND h.description LIKE '%a "Pendiente Piezas"'), o."createdAt")`;
    // A partner store's device is only ready for its client back at the store.
    const notifiedOrAway = `(EXISTS (SELECT 1 FROM order_notices n
        WHERE n."serviceOrderId" = o.id AND n.trigger = 'ready'
          AND n."sentAt" >= o."finishedAt")
        OR coalesce(o.location::text, 'ready_at_store') NOT IN ('at_store', 'ready_at_store'))`;

    const [counts] = await this.db.query<Record<string, string>[]>(
      `SELECT
         count(*) FILTER (WHERE ${createdDay('o."createdAt"')} = ${TODAY}) AS received,
         count(*) FILTER (WHERE ${createdDay('o."createdAt"')} = ${TODAY} - 7) AS "receivedLastWeek",
         count(*) FILTER (WHERE o.status = 'en_progreso') AS "inProgress",
         count(*) FILTER (WHERE o.status = 'en_progreso' AND o.priority IN ('high', 'urgent')) AS "inProgressUrgent",
         count(*) FILTER (WHERE o.status = 'pendiente_piezas') AS "waitingParts",
         count(*) FILTER (WHERE o.status = 'pendiente_piezas'
                            AND ${partsSince} <= now() - make_interval(days => ${LATE_PART_DAYS})) AS "waitingPartsLate",
         count(*) FILTER (WHERE o.status = 'finalizado') AS ready,
         count(*) FILTER (WHERE o.status = 'finalizado' AND NOT ${notifiedOrAway}) AS "readyNotNotified",
         coalesce(sum(o.balance) FILTER (WHERE o.status <> 'cancelado' AND o.balance > 0), 0)::numeric(12,2)::text AS "pendingBalance"
       FROM service_orders o WHERE ${orders}`,
      p,
    );
    const [money] = await this.db.query<{ collected: string }[]>(
      `SELECT coalesce(sum(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0)::numeric(12,2)::text AS collected
         FROM order_payments p
        WHERE p.method <> 'credit'
          AND ${day('p."createdAt"')} = ${TODAY}
          AND ($1::uuid IS NULL OR p."storeId" = $1)`,
      p,
    );

    const list = async <T>(
      sql: string,
      params: unknown[] = p,
    ): Promise<List<T>> => {
      const rows = await this.db.query<(T & { total: string })[]>(sql, params);
      return {
        total: Number(rows[0]?.total ?? 0),
        rows: rows.map((r) => {
          const row: Partial<typeof r> = { ...r };
          delete row.total;
          return row as T;
        }),
      };
    };

    const toNotify = await list<TodaySummary['toNotify']['rows'][number]>(
      `SELECT o.id, o.code, ${name} AS "clientName", d.model,
              floor(extract(epoch FROM now() - o."finishedAt") / 86400)::int AS days,
              count(*) OVER () AS total
         ${from}
        WHERE ${orders} AND o.status = 'finalizado' AND NOT ${notifiedOrAway}
        ORDER BY o."finishedAt" ASC LIMIT ${LIST_LIMIT}`,
    );
    const lateParts = await list<TodaySummary['lateParts']['rows'][number]>(
      `SELECT t.*, count(*) OVER () AS total FROM (
         SELECT o.id, o.code, ${name} AS "clientName", d.model,
                floor(extract(epoch FROM now() - ${partsSince}) / 86400)::int AS days
           ${from}
          WHERE ${orders} AND o.status = 'pendiente_piezas') t
        WHERE t.days >= ${LATE_PART_DAYS}
        ORDER BY t.days DESC LIMIT ${LIST_LIMIT}`,
    );
    const uncollected = await list<TodaySummary['uncollected']['rows'][number]>(
      `SELECT o.id, o.code, ${name} AS "clientName", c."phoneNumber" AS phone, d.model,
              floor(extract(epoch FROM now() - o."finishedAt") / 86400)::int AS days,
              coalesce(o.balance, 0)::text AS balance,
              (SELECT count(*)::int FROM order_notices n
                WHERE n."serviceOrderId" = o.id AND n."sentAt" >= o."finishedAt") AS notices,
              count(*) OVER () AS total
         ${from}
        WHERE ${orders} AND o.status = 'finalizado'
          AND o."finishedAt" <= now() - make_interval(days => ${UNCOLLECTED_DAYS})
        ORDER BY o."finishedAt" ASC LIMIT ${LIST_LIMIT}`,
    );
    const expiringQuotes = await list<
      TodaySummary['expiringQuotes']['rows'][number]
    >(
      `SELECT q.id, q.code, q."clientName",
              to_char(q."validUntil", 'YYYY-MM-DD') AS "validUntil",
              (q."validUntil" - ${TODAY})::int AS "daysLeft",
              count(*) OVER () AS total
         FROM quotes q
        WHERE ($1::uuid IS NULL OR q."storeId" = $1)
          AND q.status IN ('draft', 'sent')
          AND q."validUntil" BETWEEN ${TODAY} AND ${TODAY} + ${QUOTE_WARN_DAYS_LEFT}
        ORDER BY q."validUntil" ASC, q.code LIMIT ${LIST_LIMIT}`,
    );
    const lowStock =
      actor.role === UserRole.SUPER_ADMIN
        ? await list<NonNullable<TodaySummary['lowStock']>['rows'][number]>(
            `SELECT i.id, i.sku, i.name, coalesce(i.stock, 0) AS stock, i."minimalStock",
                    count(*) OVER () AS total
               FROM inventory i
              WHERE i."deletedAt" IS NULL AND i."minimalStock" IS NOT NULL
                AND coalesce(i.stock, 0) < i."minimalStock"
              ORDER BY coalesce(i.stock, 0) ASC, i.name LIMIT ${LIST_LIMIT}`,
            [],
          )
        : null;
    const apptDay = day('o."appointmentAt"');
    const appointments = await list<
      TodaySummary['appointments']['rows'][number]
    >(
      `SELECT o.id, o.code, ${name} AS "clientName", c."phoneNumber" AS phone, d.model,
              o.status, o."appointmentAt" AS at, o."appointmentNote" AS note,
              (${apptDay} - ${TODAY})::int AS "dayOffset",
              count(*) OVER () AS total
         ${from}
        WHERE ${orders} AND o."appointmentAt" IS NOT NULL
          AND o.status IN ('en_progreso', 'pendiente_cliente', 'pendiente_piezas')
          AND (${apptDay} BETWEEN ${TODAY} AND ${TODAY} + 1
               OR (o.status = 'pendiente_cliente' AND ${apptDay} >= ${TODAY} - ${MISSED_APPOINTMENT_DAYS}
                   AND ${apptDay} < ${TODAY}))
        ORDER BY o."appointmentAt" ASC LIMIT ${APPOINTMENT_LIMIT}`,
    );
    const own = scopedStoreId(actor);
    const incoming = await list<TodaySummary['incoming']['rows'][number]>(
      `SELECT s.id, 'ENV-' || lpad(s.number::text, 4, '0') AS code, f.name AS "fromStore",
              (SELECT count(*)::int FROM shipment_lines l WHERE l."shipmentId" = s.id) AS devices,
              s."createdAt" AS "sentAt",
              count(*) OVER () AS total
         FROM shipments s
         JOIN stores f ON f.id = s."fromStoreId"
        WHERE s.status = 'sent'
          AND CASE WHEN $2::uuid IS NOT NULL THEN s."toStoreId" = $2
                   ELSE s."toStoreId" IN (SELECT id FROM stores WHERE "isMain")
                        AND ($1::uuid IS NULL OR s."fromStoreId" = $1) END
        ORDER BY s."createdAt" ASC LIMIT ${LIST_LIMIT}`,
      [store, own],
    );
    const supplierOrders =
      actor.role === UserRole.SUPER_ADMIN
        ? await list<
            NonNullable<TodaySummary['supplierOrders']>['rows'][number]
          >(
            `SELECT o.id, o.reference, sp.name AS supplier,
                    (SELECT count(*)::int FROM supplier_order_lines l WHERE l."orderId" = o.id) AS lines,
                    o.total::numeric(12,2)::text AS amount, o."supplierStatus",
                    count(*) OVER () AS total
               FROM supplier_orders o
               JOIN suppliers sp ON sp.id = o."supplierId"
              WHERE o.state = 'PENDIENTE'
              ORDER BY o."orderDate" ASC NULLS LAST, o.reference LIMIT ${LIST_LIMIT}`,
            [],
          )
        : null;
    const storeNotes =
      actor.role === UserRole.SUPER_ADMIN
        ? await list<NonNullable<TodaySummary['storeNotes']>['rows'][number]>(
            `SELECT n.id, o.id AS "orderId", o.code, s.name AS store,
                    u."fullName" AS author, n.type, n.content, n."createdAt",
                    count(*) OVER () AS total
               FROM sticky_notes n
               JOIN service_orders o ON o.id = n."orderServiceId"
               JOIN stores s ON s.id = o."storeId"
               LEFT JOIN users u ON u.id = n."createdById"
              WHERE n."reviewedAt" IS NULL AND n.type <> 'normal' AND ${orders}
              ORDER BY (n.type = 'urgent') DESC, n."createdAt" ASC LIMIT ${LIST_LIMIT}`,
          )
        : null;
    const [{ date }] = await this.db.query<{ date: string }[]>(
      `SELECT to_char(${TODAY}, 'YYYY-MM-DD') AS date`,
    );

    const n = (k: string) => Number(counts[k] ?? 0);
    return {
      date,
      counts: {
        received: n('received'),
        receivedLastWeek: n('receivedLastWeek'),
        inProgress: n('inProgress'),
        inProgressUrgent: n('inProgressUrgent'),
        waitingParts: n('waitingParts'),
        waitingPartsLate: n('waitingPartsLate'),
        ready: n('ready'),
        readyNotNotified: n('readyNotNotified'),
        collectedToday: money.collected,
        pendingBalance: counts.pendingBalance,
      },
      toNotify,
      lateParts,
      uncollected,
      expiringQuotes,
      lowStock,
      incoming,
      supplierOrders,
      storeNotes,
      appointments,
    };
  }
}
