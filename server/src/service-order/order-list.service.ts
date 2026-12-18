import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Brackets, DataSource, In, SelectQueryBuilder } from 'typeorm';
import type { AuthUser } from '../auth/auth.types';
import { Brand } from '../brands/entities/brand.entity';
import { orderStoreIds } from '../common/store-scope';
import { Store } from '../stores/entities/store.entity';
import {
  digitsSql,
  everyWordSql,
  foldSql,
  likeTerms,
} from '../common/text-search';
import type { ListOrdersDto, OrderTab, OrderView } from './dto/list-orders.dto';
import { OrderLine, OrderLineKind } from './entities/order-line.entity';
import { ServiceOrder, ServiceStatus } from './entities/service-order.entity';

export const PAGE_SIZE = 50;

/** Orders still in the shop: everything not delivered or cancelled. */
const OPEN: ServiceStatus[] = [
  ServiceStatus.EN_PROGRESO,
  ServiceStatus.PENDIENTE_CLIENTE,
  ServiceStatus.PENDIENTE_PIEZAS,
  ServiceStatus.FINALIZADO,
];

const DAY_MS = 24 * 60 * 60 * 1000;
/** A finished order not collected after this many days needs a call. */
export const UNCOLLECTED_DAYS = 15;

/** The SQL condition of each quick view, over service_orders `o`. */
const VIEW_SQL: Record<OrderView, string> = {
  urgent: `o.priority IN ('urgent', 'high')`,
  // Finished and nobody told the client since.
  to_notify: `o.status = '${ServiceStatus.FINALIZADO}' AND NOT EXISTS (
    SELECT 1 FROM order_notices n
    WHERE n."serviceOrderId" = o.id
      AND n."sentAt" >= coalesce(o."finishedAt", o."createdAt" AT TIME ZONE 'UTC'))
    AND coalesce(o.location::text, 'ready_at_store') IN ('at_store', 'ready_at_store')`,
  uncollected: `o.status = '${ServiceStatus.FINALIZADO}'
    AND coalesce(o."finishedAt", o."createdAt" AT TIME ZONE 'UTC') < now() - interval '${UNCOLLECTED_DAYS} days'`,
  debt: 'coalesce(o.balance, 0) > 0',
  // The workshop's own work: its orders, and the partner stores' devices it
  // has until it sends them back.
  workshop: `(o.location IS NULL OR (o.location = 'at_workshop'
    AND coalesce(o."workshopStatus", '') <> 'returned'))`,
};

export interface OrderRow {
  id: string;
  code: string;
  status: ServiceStatus;
  priority: string;
  clientName: string;
  phoneNumber: string | null;
  device: string;
  faults: string[];
  services: string[];
  totalPrice: number;
  balance: number;
  paymentStatus: string | null;
  createdAt: string;
  /**
   * Days in the shop; for a finished order, days waiting to be collected
   * (`uncollected`). Null once delivered or cancelled.
   */
  days: number | null;
  uncollected: boolean;
  /** Code of the delivered order this one is a warranty claim of. */
  warrantyOf: string | null;
  /** Where a partner store's device is; null for the workshop's own orders. */
  location: string | null;
  /** The workshop's own status of a partner store's order, if it went there. */
  workshopStatus: string | null;
  /** The store the order belongs to. */
  storeId: string;
  storeName: string;
}

export interface OrderList {
  rows: OrderRow[];
  total: number;
  page: number;
  pageSize: number;
  /** Orders per tab, regardless of the search and filters. */
  counts: Record<OrderTab, number>;
  /** Open orders in each quick view, regardless of tab and search. */
  views: Record<OrderView, number>;
  /**
   * The stores the actor sees orders of, for the «Tienda» filter; empty when
   * it sees only one (a store without grants).
   */
  stores: { id: string; name: string }[];
}

interface RawRow {
  id: string;
  code: string;
  status: ServiceStatus;
  priority: string;
  firstName: string;
  lastName: string | null;
  phoneNumber: string | null;
  brand: string | null;
  model: string | null;
  faults: string[] | null;
  totalPrice: string | null;
  balance: string | null;
  paymentStatus: string | null;
  createdAt: Date;
  finishedAt: Date | null;
  warrantyOf: string | null;
  location: string | null;
  workshopStatus: string | null;
  storeId: string;
  storeName: string;
}

/** Design 1.4: the order list with its tabs, search, filters and pages. */
@Injectable()
export class OrderListService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(query: ListOrdersDto, actor: AuthUser): Promise<OrderList> {
    const page = query.page ?? 1;
    const storeIds = orderStoreIds(actor, 'read');
    const base = () => {
      // withDeleted keeps orders of archived clients; deleted orders are
      // filtered explicitly.
      const qb = this.dataSource
        .getRepository(ServiceOrder)
        .createQueryBuilder('o')
        .withDeleted()
        .where('o.deletedAt IS NULL');
      // A store account also sees the orders of the stores granted to it.
      if (storeIds) qb.andWhere('o.storeId IN (:...storeIds)', { storeIds });
      if (query.store)
        qb.andWhere('o.storeId = :store', { store: query.store });
      return qb;
    };

    const qb = base()
      .innerJoin('o.client', 'c')
      .leftJoin('o.device', 'd')
      // Older devices keep the brand's id instead of its name.
      .leftJoin(Brand, 'b', 'b.id::text = d.brand')
      // The original may be in the trash: its code still marks the claim.
      .leftJoin('service_orders', 'w', 'w.id = o."warrantyOfId"')
      .innerJoin('o.store', 's');
    const tab = query.tab ?? 'open';
    if (tab === 'open') qb.andWhere('o.status IN (:...open)', { open: OPEN });
    else if (tab !== 'all') qb.andWhere('o.status = :tab', { tab });
    if (query.hide?.length)
      qb.andWhere('o.status NOT IN (:...hidden)', {
        hidden: [...new Set(query.hide)],
      });
    const picked = query.view ?? (query.debt ? ['debt' as const] : []);
    for (const view of new Set(picked)) qb.andWhere(VIEW_SQL[view]);

    const terms = likeTerms(query.q ?? '');
    if (terms) {
      const each = everyWordSql(
        [
          foldSql('o.code'),
          `${foldSql('c."firstName"')} || ' ' || ${foldSql('c."lastName"')}`,
          `${foldSql('coalesce(b.name, d.brand)')} || ' ' || ${foldSql('d.model')}`,
        ],
        terms.words,
      );
      qb.andWhere(
        new Brackets((w) => {
          w.where(each.sql);
          if (terms.numeric) {
            w.orWhere(`${digitsSql('c."phoneNumber"')} LIKE :numeric`).orWhere(
              `${digitsSql('d.imei')} LIKE :numeric`,
            );
          }
        }),
        { ...each.params, numeric: terms.numeric },
      );
    }

    const sort = query.sort ?? 'newest';
    const desc = sort === 'newest' || sort.endsWith('_desc');
    const dir = desc ? 'DESC' : 'ASC';
    if (sort === 'priority') {
      // Most urgent first, then the oldest.
      qb.orderBy(
        `CASE o.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END`,
      ).addOrderBy('o.createdAt', 'ASC');
    } else if (sort.startsWith('code')) {
      qb.orderBy('o.code', dir);
    } else if (sort.startsWith('client')) {
      qb.orderBy('lower(c."firstName")', dir).addOrderBy(
        'lower(c."lastName")',
        dir,
      );
    } else if (sort.startsWith('device')) {
      qb.orderBy('lower(coalesce(b.name, d.brand))', dir).addOrderBy(
        'lower(d.model)',
        dir,
      );
    } else if (sort.startsWith('status')) {
      qb.orderBy(
        `CASE o.status WHEN 'en_progreso' THEN 0 WHEN 'pendiente_cliente' THEN 1 WHEN 'pendiente_piezas' THEN 2 WHEN 'finalizado' THEN 3 WHEN 'entregado' THEN 4 ELSE 5 END`,
        dir,
      ).addOrderBy('o.createdAt', 'DESC');
    } else if (sort.startsWith('total')) {
      qb.orderBy('o."totalPrice"', dir).addOrderBy('o.createdAt', 'DESC');
    } else {
      qb.orderBy('o.createdAt', sort === 'oldest' ? 'ASC' : 'DESC');
    }
    // Ties are broken by id, so pages never repeat or skip an order.
    qb.addOrderBy('o.id', desc ? 'DESC' : 'ASC');

    const total = await qb.clone().getCount();
    const raw = await qb
      .select([
        'o.id AS id',
        'o.code AS code',
        'o.status AS status',
        'o.priority AS priority',
        'c."firstName" AS "firstName"',
        'c."lastName" AS "lastName"',
        'c."phoneNumber" AS "phoneNumber"',
        'coalesce(b.name, d.brand) AS brand',
        'd.model AS model',
        'o."reportedFaults" AS faults',
        'o."totalPrice" AS "totalPrice"',
        'o.balance AS balance',
        'o."paymentStatus" AS "paymentStatus"',
        'o."createdAt" AS "createdAt"',
        'o."finishedAt" AS "finishedAt"',
        'w.code AS "warrantyOf"',
        'o.location AS location',
        'o."workshopStatus" AS "workshopStatus"',
        'o."storeId" AS "storeId"',
        's.name AS "storeName"',
      ])
      .offset((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .getRawMany<RawRow>();

    const services = await this.servicesOf(raw.map((r) => r.id));
    const counts = await this.counts(base());
    const views = await this.viewCounts(base());
    const now = Date.now();
    return {
      rows: raw.map((r) => toRow(r, services.get(r.id) ?? [], now)),
      total,
      page,
      pageSize: PAGE_SIZE,
      counts,
      views,
      stores: await this.storesOf(storeIds),
    };
  }

  /** The stores for the «Tienda» filter, when there is more than one. */
  private async storesOf(
    ids: string[] | null,
  ): Promise<{ id: string; name: string }[]> {
    if (ids && ids.length < 2) return [];
    const stores = await this.dataSource.getRepository(Store).find({
      where: ids ? { id: In(ids) } : {},
      select: { id: true, name: true },
      order: { isMain: 'DESC', name: 'ASC' },
    });
    return stores.length > 1 ? stores : [];
  }

  /** How many open orders each quick view holds. */
  private async viewCounts(
    qb: SelectQueryBuilder<ServiceOrder>,
  ): Promise<Record<OrderView, number>> {
    const views = Object.keys(VIEW_SQL) as OrderView[];
    qb.select([]);
    for (const v of views) {
      qb.addSelect(`count(*) FILTER (WHERE ${VIEW_SQL[v]})::int`, v);
    }
    const row = await qb
      .andWhere('o.status IN (:...open)', { open: OPEN })
      .getRawOne<Record<OrderView, number>>();
    return Object.fromEntries(
      views.map((v) => [v, Number(row?.[v] ?? 0)]),
    ) as Record<OrderView, number>;
  }

  /** The service lines of each order, in their order on the ticket. */
  private async servicesOf(ids: string[]): Promise<Map<string, string[]>> {
    const byOrder = new Map<string, string[]>();
    if (ids.length === 0) return byOrder;
    const lines = await this.dataSource.getRepository(OrderLine).find({
      where: { orderId: In(ids), kind: OrderLineKind.SERVICE },
      select: { orderId: true, description: true, position: true },
      order: { position: 'ASC' },
    });
    for (const l of lines) {
      byOrder.set(l.orderId, [
        ...(byOrder.get(l.orderId) ?? []),
        l.description,
      ]);
    }
    return byOrder;
  }

  private async counts(
    qb: SelectQueryBuilder<ServiceOrder>,
  ): Promise<Record<OrderTab, number>> {
    const rows = await qb
      .select('o.status', 'status')
      .addSelect('count(*)::int', 'n')
      .groupBy('o.status')
      .getRawMany<{ status: ServiceStatus; n: number }>();
    const counts = Object.fromEntries(
      ['open', 'all', ...Object.values(ServiceStatus)].map((t) => [t, 0]),
    ) as Record<OrderTab, number>;
    for (const { status, n } of rows) {
      counts[status] = n;
      counts.all += n;
      if (OPEN.includes(status)) counts.open += n;
    }
    return counts;
  }
}

function toRow(r: RawRow, services: string[], now: number): OrderRow {
  const finished = r.status === ServiceStatus.FINALIZADO;
  const since = finished ? (r.finishedAt ?? r.createdAt) : r.createdAt;
  const days = OPEN.includes(r.status)
    ? Math.max(0, Math.floor((now - new Date(since).getTime()) / DAY_MS))
    : null;
  return {
    id: r.id,
    code: r.code,
    status: r.status,
    priority: r.priority,
    clientName: [r.firstName, r.lastName].filter(Boolean).join(' '),
    phoneNumber: r.phoneNumber,
    device: [r.brand, r.model].filter(Boolean).join(' '),
    faults: r.faults ?? [],
    services,
    totalPrice: Number(r.totalPrice ?? 0),
    balance: Number(r.balance ?? 0),
    paymentStatus: r.paymentStatus,
    createdAt: new Date(r.createdAt).toISOString(),
    days,
    uncollected: finished,
    warrantyOf: r.warrantyOf ?? null,
    location: r.location ?? null,
    workshopStatus: r.workshopStatus ?? null,
    storeId: r.storeId,
    storeName: r.storeName,
  };
}
