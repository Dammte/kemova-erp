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
  InvoiceExclusion,
  InvoiceReport,
  InvoiceReportLine,
  InvoiceReportStatus,
  StoredReportLine,
} from './entities/invoice-report.entity';
import { Store } from './entities/store.entity';
import { StoresService } from './stores.service';

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const thisMonth = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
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
  excluded: l.excluded ?? null,
});

export interface ReportLineView extends InvoiceReportLine {
  /** What Kemova invoices: the order's price minus the store's commission. */
  toKenova: string;
  excluded: { reason: string } | null;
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
    @InjectRepository(Store)
    private readonly stores: Repository<Store>,
    private readonly storesService: StoresService,
  ) {}

  private static month(month: string | undefined): string {
    const m = month ?? thisMonth();
    if (!MONTH.test(m)) {
      throw new BadRequestException('El mes debe tener la forma AAAA-MM');
    }
    return m;
  }

  /** Every partner store's report for the month, opened or not. */
  async month(month: string | undefined, actor: AuthUser) {
    const asked = InvoiceReportsService.month(month);
    const stores = await this.stores.find({
      where: { isMain: false },
      order: { name: 'ASC' },
    });
    return Promise.all(stores.map((s) => this.view(s.id, asked, actor)));
  }

  /** Every report opened so far, newest month first, without its lines. */
  async history() {
    const rows = await this.reports.find({
      relations: { store: true },
      order: { month: 'DESC', createdAt: 'DESC' },
    });
    return rows.map((r) => ({
      id: r.id,
      store: { id: r.storeId, name: r.store?.name ?? '' },
      month: r.month,
      status: r.status,
      odooRef: r.odooRef,
      readyAt: r.readyAt,
      registeredAt: r.registeredAt,
      orders: r.lines ? r.lines.filter((l) => !l.excluded).length : null,
      toKenova: r.lines ? euros(InvoiceReportsService.sum(r.lines)) : null,
    }));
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
      : await this.storesService.commissionMonth(storeId, asked, actor);
    const row = await this.stores.findOneByOrFail({ id: storeId });
    const store = { id: storeId, name: row.name, taxId: row.taxId };
    const source: InvoiceReportLine[] =
      report?.lines?.map(current) ??
      live!.lines.map((l) => ({
        orderId: l.orderId,
        orderCode: l.orderCode,
        finishedAt: new Date(l.finishedAt).toISOString(),
        device: l.device,
        price: l.price,
        commissionAmount: l.commissionAmount,
      }));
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
      orders: billed.length,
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
    if (asked > thisMonth()) {
      throw new BadRequestException('Ese mes aún no ha empezado');
    }
    const existing = await this.reports.findOneBy({ storeId, month: asked });
    if (!existing) {
      await this.reports.save(
        this.reports.create({ storeId, month: asked, createdById: actor.id }),
      );
    }
    return this.view(storeId, asked, actor);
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

  /** Leaves an order of the month out of the report, with why. */
  async exclude(id: string, orderId: string, reason: string, actor: AuthUser) {
    if (!reason.trim()) {
      throw new BadRequestException('Escribe por qué no se factura');
    }
    const report = await this.inReview(id);
    const view = await this.view(report.storeId, report.month, actor);
    if (!view.lines.some((l) => l.orderId === orderId)) {
      throw new NotFoundException('Esa orden no está en el informe');
    }
    await this.exclusions.upsert(
      { reportId: id, orderId, reason: reason.trim(), createdById: actor.id },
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

  /** Reviewed: the lines are frozen, ready to be typed into Odoo. */
  async markReady(id: string, note: string | undefined, actor: AuthUser) {
    const report = await this.inReview(id);
    if (report.month >= thisMonth()) {
      throw new BadRequestException(
        'El mes aún no ha terminado: se cierra a partir del día 1 del siguiente',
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
      excluded: l.excluded,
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
