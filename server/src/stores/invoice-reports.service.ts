import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth.types';
import {
  InvoiceAdjustment,
  InvoiceExclusion,
  InvoiceReport,
  InvoiceReportLine,
  InvoiceReportStatus,
  StoredReportLine,
} from './entities/invoice-report.entity';
import { Store } from './entities/store.entity';
import { StoresService } from './stores.service';
import {
  PeriodKind,
  currentKey,
  covers,
  hasStarted,
  isClosed,
  isOrderKey,
  orderCodeOf,
  orderKey,
  overlaps,
  parsePeriod,
} from './billing-period';

const cents = (v: string) => Math.round(Number(v) * 100);
const euros = (c: number) => (c / 100).toFixed(2);

/** A frozen line in today's shape, whatever shape it was frozen in. */
const current = (l: StoredReportLine): InvoiceReportLine => ({
  orderId: l.orderId,
  orderCode: l.orderCode,
  finishedAt: l.finishedAt ?? l.deliveredAt ?? '',
  device: l.device,
  price: l.price ?? l.amountPaid ?? '0.00',
  commissionAmount: l.commissionAmount,
  pricingModel: l.pricingModel ?? 'commission',
  excluded: l.excluded ?? null,
  adjustment: l.adjustment ?? null,
});

export interface ReportLineView extends InvoiceReportLine {
  /** What Kemova invoices: the order's price minus the store's commission. */
  toKenova: string;
  excluded: { reason: string } | null;
}

/** An invoice as the store reads it: no internal fields. */
export interface StoreInvoiceView {
  id: string;
  /** AAAA-MM, AAAA-Www or O-código. */
  period: string;
  odooRef: string | null;
  registeredAt: Date | null;
  orders: number;
  /** Invoiced total, VAT included. */
  total: string;
  lines: {
    orderCode: string;
    finishedAt: string;
    device: string | null;
    price: string;
    commissionAmount: string;
    pricingModel: 'commission' | 'b2b';
    toKenova: string;
    adjustment: { description: string } | null;
  }[];
}

export interface InvoiceReportView {
  id: string | null;
  /** taxId: the store's NIF, which Odoo needs to find the customer. */
  store: { id: string; name: string; taxId: string | null };
  month: string;
  /** null: nobody has opened the month for review yet. */
  status: InvoiceReportStatus | null;
  lines: ReportLineView[];
  /** Totals of the lines that are invoiced (not left out). */
  orders: number;
  /** The price of the invoiced orders (the name the client already reads). */
  collected: string;
  commission: string;
  toKenova: string;
  odooRef: string | null;
  note: string | null;
  readyAt: Date | null;
  registeredAt: Date | null;
}

/**
 * Facturación (Daniel, 2026-12-06): before a partner store's month goes to
 * Odoo it is reviewed here; orders that do not apply are left out with a
 * reason. Owner only: the controller allows SUPER_ADMIN alone.
 */
@Injectable()
export class InvoiceReportsService {
  constructor(
    @InjectRepository(InvoiceReport)
    private readonly reports: Repository<InvoiceReport>,
    @InjectRepository(InvoiceExclusion)
    private readonly exclusions: Repository<InvoiceExclusion>,
    @InjectRepository(InvoiceAdjustment)
    private readonly adjustments: Repository<InvoiceAdjustment>,
    @InjectRepository(Store)
    private readonly stores: Repository<Store>,
    private readonly storesService: StoresService,
  ) {}

  /** A month (AAAA-MM) or an ISO week (AAAA-Www); this month if none. */
  private static month(period: string | undefined): string {
    const m = period ?? currentKey('month');
    if (!isOrderKey(m)) parsePeriod(m);
    return m;
  }

  /** Every partner store's report for the month, opened or not. */
  async month(
    month: string | undefined,
    actor: AuthUser,
    kind: PeriodKind = 'month',
  ) {
    const asked = month ?? currentKey(kind);
    if (isOrderKey(asked)) {
      // One order, one invoice: the report of that order's store only.
      const [row] = (await this.stores.manager.query(
        `SELECT o."storeId" FROM service_orders o
           JOIN stores s ON s.id = o."storeId" AND NOT s."isMain"
          WHERE o.code = $1 AND o."deletedAt" IS NULL`,
        [orderCodeOf(asked)],
      )) as { storeId: string }[];
      if (!row) throw new NotFoundException('Orden no encontrada');
      return [await this.view(row.storeId, asked, actor)];
    }
    parsePeriod(asked);
    const stores = await this.stores.find({
      where: { isMain: false },
      order: { name: 'ASC' },
    });
    return Promise.all(stores.map((s) => this.view(s.id, asked, actor)));
  }

  /** Every report opened so far, newest month first, without its lines. */
  async history() {
    const found = await this.reports.find({
      relations: { store: true },
      order: { createdAt: 'DESC' },
    });
    // Months and weeks mix: newest period first by the day it starts.
    const day = (r: InvoiceReport) =>
      isOrderKey(r.month)
        ? r.createdAt.toISOString().slice(0, 10)
        : parsePeriod(r.month).from;
    const rows = [...found].sort((a, b) => day(b).localeCompare(day(a)));
    return rows.map((r) => ({
      id: r.id,
      store: { id: r.storeId, name: r.store?.name ?? '' },
      month: r.month,
      status: r.status,
      odooRef: r.odooRef,
      readyAt: r.readyAt,
      registeredAt: r.registeredAt,
      orders: r.lines
        ? r.lines.filter((l) => !l.excluded && !l.adjustment).length
        : null,
      toKenova: r.lines ? euros(InvoiceReportsService.sum(r.lines)) : null,
    }));
  }

  /**
   * What the store itself may read of Kemova's invoices to it (Daniel,
   * 2026-12-28): only the ones already invoiced in Odoo, with the lines that
   * were billed. Left-out orders and their reasons, the internal note and who
   * prepared it stay with the owner. Isolation: `findOne` answers 404 for
   * another store's id.
   */
  async forStore(
    storeId: string,
    actor: AuthUser,
  ): Promise<StoreInvoiceView[]> {
    const store = await this.storesService.findOne(storeId, actor);
    if (store.isMain) {
      throw new BadRequestException('La tienda principal no se factura');
    }
    const found = await this.reports.find({
      where: { storeId, status: InvoiceReportStatus.REGISTERED },
    });
    const day = (r: InvoiceReport) =>
      isOrderKey(r.month)
        ? (r.registeredAt ?? r.createdAt).toISOString().slice(0, 10)
        : parsePeriod(r.month).from;
    return [...found]
      .sort((a, b) => day(b).localeCompare(day(a)))
      .map((r) => {
        const lines = (r.lines ?? [])
          .map(current)
          .filter((l) => !l.excluded)
          .map((l) => ({
            orderCode: l.orderCode,
            finishedAt: l.finishedAt,
            device: l.device,
            price: l.price,
            commissionAmount: l.commissionAmount,
            pricingModel: l.pricingModel ?? 'commission',
            toKenova: euros(cents(l.price) - cents(l.commissionAmount)),
            adjustment: l.adjustment
              ? { description: l.adjustment.description }
              : null,
          }));
        return {
          id: r.id,
          period: r.month,
          odooRef: r.odooRef,
          registeredAt: r.registeredAt,
          orders: lines.filter((l) => !l.adjustment).length,
          total: euros(lines.reduce((n, l) => n + cents(l.toKenova), 0)),
          lines,
        };
      });
  }

  private static sum(lines: StoredReportLine[]) {
    return lines
      .map(current)
      .filter((l) => !l.excluded)
      .reduce((n, l) => n + cents(l.price) - cents(l.commissionAmount), 0);
  }

  /** The store's month: frozen lines once ready, the live ones while in review. */
  async view(
    storeId: string,
    month: string,
    actor: AuthUser,
  ): Promise<InvoiceReportView> {
    const asked = InvoiceReportsService.month(month);
    const report = await this.reports.findOne({
      where: { storeId, month: asked },
      relations: { exclusions: true },
    });
    const live = report?.lines
      ? null
      : {
          lines: await this.storesService.periodLines(storeId, asked, actor),
        };
    const row = await this.stores.findOneByOrFail({ id: storeId });
    const store = { id: storeId, name: row.name, taxId: row.taxId };
    // The corrections of a report in review live in their own table; once
    // ready they are frozen with the lines.
    const corrections =
      report && !report.lines
        ? (
            await this.adjustments.find({
              where: { reportId: report.id },
              order: { createdAt: 'ASC' },
            })
          ).map(
            (a): InvoiceReportLine => ({
              orderId: a.id,
              orderCode: a.orderCode ?? 'AJUSTE',
              finishedAt: a.createdAt.toISOString(),
              device: null,
              price: a.amount,
              commissionAmount: '0.00',
              excluded: null,
              adjustment: { description: a.description, orderId: a.orderId },
            }),
          )
        : [];
    const source: InvoiceReportLine[] = report?.lines?.map(current) ?? [
      ...live!.lines.map((l) => ({
        orderId: l.orderId,
        orderCode: l.orderCode,
        finishedAt: new Date(l.finishedAt).toISOString(),
        device: l.device,
        price: l.price,
        commissionAmount: l.commissionAmount,
        pricingModel: l.pricingModel,
      })),
      ...corrections,
    ];
    const out = new Map(
      (report?.exclusions ?? []).map((e) => [e.orderId, e.reason]),
    );
    // Frozen lines carry their own «left out»; live ones take it from the table.
    const lines: ReportLineView[] = source.map((l) => ({
      ...l,
      toKenova: euros(cents(l.price) - cents(l.commissionAmount)),
      excluded: report?.lines
        ? (l.excluded ?? null)
        : out.has(l.orderId)
          ? { reason: out.get(l.orderId)! }
          : null,
    }));
    const billed = lines.filter((l) => !l.excluded);
    return {
      id: report?.id ?? null,
      store,
      month: asked,
      status: report?.status ?? null,
      lines,
      orders: billed.filter((l) => !l.adjustment).length,
      collected: euros(billed.reduce((n, l) => n + cents(l.price), 0)),
      commission: euros(
        billed.reduce((n, l) => n + cents(l.commissionAmount), 0),
      ),
      toKenova: euros(billed.reduce((n, l) => n + cents(l.toKenova), 0)),
      odooRef: report?.odooRef ?? null,
      note: report?.note ?? null,
      readyAt: report?.readyAt ?? null,
      registeredAt: report?.registeredAt ?? null,
    };
  }

  /** Opens the store's month for review (once per store and month). */
  async open(storeId: string, month: string, actor: AuthUser) {
    const asked = InvoiceReportsService.month(month);
    const store = await this.stores.findOneBy({ id: storeId });
    if (!store) throw new NotFoundException('Tienda no encontrada');
    if (store.isMain) {
      throw new BadRequestException('La tienda principal no se factura');
    }
    if (!hasStarted(asked)) {
      throw new BadRequestException('Ese periodo aún no ha empezado');
    }
    const existing = await this.reports.findOneBy({ storeId, month: asked });
    if (!existing) {
      // An order goes in one invoice only: a month, a week and an order of
      // the same store cannot share an order.
      const others = await this.reports.find({ where: { storeId } });
      const days = await this.finishDays(
        storeId,
        [asked, ...others.map((r) => r.month)].filter(isOrderKey),
      );
      const clash = others.find((r) =>
        isOrderKey(asked)
          ? !isOrderKey(r.month) && covers(r.month, days.get(asked)!)
          : isOrderKey(r.month)
            ? days.has(r.month) && covers(asked, days.get(r.month)!)
            : overlaps(r.month, asked),
      );
      if (isOrderKey(asked) && !days.has(asked)) {
        throw new BadRequestException(
          'Esa orden no está finalizada, no tiene importe o es de uso interno',
        );
      }
      if (clash) {
        throw new ConflictException(
          `Ya hay un informe abierto de ${clash.month} que incluye esas órdenes: factúralas en uno solo`,
        );
      }
      await this.reports.save(
        this.reports.create({ storeId, month: asked, createdById: actor.id }),
      );
    }
    return this.view(storeId, asked, actor);
  }

  /** The day (Madrid) each order key's order was finished, if it counts. */
  private async finishDays(
    storeId: string,
    keys: string[],
  ): Promise<Map<string, string>> {
    if (keys.length === 0) return new Map();
    const rows = (await this.stores.manager.query(
      `SELECT o.code,
              to_char(o."finishedAt" AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD') AS day
         FROM service_orders o
        WHERE o."storeId" = $1 AND o.code = ANY($2::text[])
          AND o."deletedAt" IS NULL AND NOT o."internalUse"
          AND o."totalPrice" > 0 AND o."finishedAt" IS NOT NULL`,
      [storeId, keys.map(orderCodeOf)],
    )) as { code: string; day: string }[];
    return new Map(rows.map((r) => [orderKey(r.code), r.day]));
  }

  /**
   * Finished orders of the partner stores that no report includes yet, newest
   * first: the ones that can be invoiced one by one.
   */
  async pendingOrders() {
    const rows = (await this.stores.manager.query(
      `SELECT o.id AS "orderId", o.code AS "orderCode", o."storeId",
              s.name AS "storeName", o."totalPrice" AS price, o."finishedAt",
              to_char(o."finishedAt" AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD') AS day
         FROM service_orders o
         JOIN stores s ON s.id = o."storeId" AND NOT s."isMain"
        WHERE o."deletedAt" IS NULL AND NOT o."internalUse"
          AND o."totalPrice" > 0 AND o."finishedAt" IS NOT NULL
        ORDER BY o."finishedAt" DESC
        LIMIT 500`,
    )) as {
      orderId: string;
      orderCode: string;
      storeId: string;
      storeName: string;
      price: string;
      finishedAt: Date;
      day: string;
    }[];
    const reports = await this.reports.find({ select: ['storeId', 'month'] });
    const taken = new Set(reports.map((r) => `${r.storeId}|${r.month}`));
    return rows
      .filter(
        (o) =>
          !taken.has(`${o.storeId}|${orderKey(o.orderCode)}`) &&
          !reports.some(
            (r) =>
              r.storeId === o.storeId &&
              !isOrderKey(r.month) &&
              covers(r.month, o.day),
          ),
      )
      .map(({ day: _day, ...o }) => o);
  }

  private async inReview(id: string): Promise<InvoiceReport> {
    const report = await this.reports.findOneBy({ id });
    if (!report) throw new NotFoundException('Informe no encontrado');
    if (report.status !== InvoiceReportStatus.REVIEW) {
      throw new ConflictException(
        'El informe ya no está en revisión: vuelve a ponerlo en revisión para cambiarlo',
      );
    }
    return report;
  }

  /** Leaves an order of the month out of the report, with why if given. */
  async exclude(
    id: string,
    orderId: string,
    reason: string | undefined,
    actor: AuthUser,
  ) {
    const report = await this.inReview(id);
    const view = await this.view(report.storeId, report.month, actor);
    if (!view.lines.some((l) => l.orderId === orderId && !l.adjustment)) {
      throw new NotFoundException('Esa orden no está en el informe');
    }
    await this.exclusions.upsert(
      {
        reportId: id,
        orderId,
        reason: reason?.trim() ?? '',
        createdById: actor.id,
      },
      ['reportId', 'orderId'],
    );
    return this.view(report.storeId, report.month, actor);
  }

  /** Puts a left-out order back in. */
  async include(id: string, orderId: string, actor: AuthUser) {
    const report = await this.inReview(id);
    await this.exclusions.delete({ reportId: id, orderId });
    return this.view(report.storeId, report.month, actor);
  }

  /**
   * Adds a correction line to a report in review (Daniel, 2026-12-12): what an
   * already invoiced order got wrong is repaired here, with a signed amount
   * (VAT included, like the prices), instead of changing the order.
   */
  async addAdjustment(
    id: string,
    dto: { description: string; amount: number; orderId?: string },
    actor: AuthUser,
  ) {
    if (!dto.amount) {
      throw new BadRequestException(
        'El importe de la corrección no puede ser 0',
      );
    }
    const report = await this.inReview(id);
    let orderCode: string | null = null;
    if (dto.orderId) {
      const [order] = await this.adjustments.manager.query<{ code: string }[]>(
        `SELECT code FROM service_orders WHERE id = $1 AND "storeId" = $2`,
        [dto.orderId, report.storeId],
      );
      if (!order) {
        throw new NotFoundException('Esa orden no es de la tienda del informe');
      }
      orderCode = order.code;
    }
    await this.adjustments.save(
      this.adjustments.create({
        reportId: id,
        orderId: dto.orderId ?? null,
        orderCode,
        description: dto.description.trim(),
        amount: dto.amount.toFixed(2),
        createdById: actor.id,
      }),
    );
    return this.view(report.storeId, report.month, actor);
  }

  /** Deletes a correction of a report still in review. */
  async removeAdjustment(id: string, adjustmentId: string, actor: AuthUser) {
    const report = await this.inReview(id);
    const gone = await this.adjustments.delete({
      id: adjustmentId,
      reportId: id,
    });
    if (!gone.affected) throw new NotFoundException('Corrección no encontrada');
    return this.view(report.storeId, report.month, actor);
  }

  /** Reviewed: the lines are frozen, ready to be typed into Odoo. */
  async markReady(id: string, note: string | undefined, actor: AuthUser) {
    const report = await this.inReview(id);
    if (!isClosed(report.month)) {
      throw new BadRequestException(
        'El periodo aún no ha terminado: se cierra al acabar su último día',
      );
    }
    const view = await this.view(report.storeId, report.month, actor);
    report.lines = view.lines.map((l) => ({
      orderId: l.orderId,
      orderCode: l.orderCode,
      finishedAt: l.finishedAt,
      device: l.device,
      price: l.price,
      commissionAmount: l.commissionAmount,
      pricingModel: l.pricingModel ?? 'commission',
      excluded: l.excluded,
      adjustment: l.adjustment ?? null,
    }));
    report.status = InvoiceReportStatus.READY;
    report.readyAt = new Date();
    if (note !== undefined) report.note = note.trim() || null;
    await this.reports.save(report);
    return this.view(report.storeId, report.month, actor);
  }

  /** Back to review: the lines are read again from the orders. */
  async reopen(id: string, actor: AuthUser) {
    const report = await this.reports.findOneBy({ id });
    if (!report) throw new NotFoundException('Informe no encontrado');
    if (report.status !== InvoiceReportStatus.READY) {
      throw new ConflictException(
        report.status === InvoiceReportStatus.REGISTERED
          ? 'Ya está facturado en Odoo: corrígelo allí con una factura rectificativa'
          : 'El informe ya está en revisión',
      );
    }
    report.status = InvoiceReportStatus.REVIEW;
    report.lines = null;
    report.readyAt = null;
    await this.reports.save(report);
    return this.view(report.storeId, report.month, actor);
  }

  /**
   * Cancels a report (Daniel, 2026-12-18) so the store can be invoiced another
   * way (week, order). Its left-out orders and corrections go with it; one
   * already invoiced in Odoo stays, to be fixed there.
   */
  async cancel(id: string, actor: AuthUser) {
    const report = await this.reports.findOneBy({ id });
    if (!report) throw new NotFoundException('Informe no encontrado');
    if (report.status === InvoiceReportStatus.REGISTERED) {
      throw new ConflictException(
        'Ya está facturado en Odoo: corrígelo allí con una factura rectificativa',
      );
    }
    await this.reports.delete({ id });
    return this.view(report.storeId, report.month, actor);
  }

  /** Invoiced in Odoo: keeps the number Odoo gave it. */
  async register(id: string, odooRef: string, actor: AuthUser) {
    if (!odooRef.trim()) {
      throw new BadRequestException('Escribe el número de factura de Odoo');
    }
    const report = await this.reports.findOneBy({ id });
    if (!report) throw new NotFoundException('Informe no encontrado');
    if (report.status !== InvoiceReportStatus.READY) {
      throw new ConflictException(
        'Solo se apunta en Odoo un informe revisado («Listo para Odoo»)',
      );
    }
    report.status = InvoiceReportStatus.REGISTERED;
    report.odooRef = odooRef.trim();
    report.registeredAt = new Date();
    await this.reports.save(report);
    return this.view(report.storeId, report.month, actor);
  }
}
