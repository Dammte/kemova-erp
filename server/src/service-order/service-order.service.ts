import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  Not,
  Repository,
} from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Inventory } from '../inventory/entities/inventory.entity';
import { StockMovementKind } from '../inventory/entities/stock-movement.entity';
import { recordStock } from '../inventory/inventory.service';
import { ConsumePartsDto, ConsumedPartDto } from './dto/consume-parts.dto';
import {
  ORDER_FAULTS,
  OrderFault,
  LOCATION_LABEL,
  OrderLocation,
  OrderResult,
  ServiceOrder,
  ServiceStatus,
  WORKSHOP_STATUS_LABEL,
  WorkshopStatus,
} from './entities/service-order.entity';
import { Service } from '../services/entities/service.entity';
import { CreateServiceOrderDto } from './dto/create-service-order.dto';
import {
  EditedDeviceDto,
  OrderLineEditDto,
  UpdateServiceOrderDto,
} from './dto/update-service-order.dto';
import { ANONYMIZED_CLIENT, Client } from '../clients/entities/client.entity';
import { Device } from '../devices/entities/device.entity';
import { Brand } from '../brands/entities/brand.entity';
import { ServiceHistory } from '../service-history/entities/service-history.entity';
import { historyFor } from '../service-history/part-labels';
import {
  InvoiceReport,
  InvoiceReportStatus,
} from '../stores/entities/invoice-report.entity';
import {
  CommissionType,
  PricingModel,
  Store,
} from '../stores/entities/store.entity';
import { OrderLine, OrderLineKind } from './entities/order-line.entity';
import type { AuthUser } from '../auth/auth.types';
import { assertB2bRatesVisible } from '../services/b2b-visibility';
import {
  assertOrderWritable,
  orderScope,
  scopedStoreId,
} from '../common/store-scope';
import { CREDIT, OrderPayment } from './entities/order-payment.entity';
import { OrderPaymentsService } from './order-payments.service';
import {
  commissionFor,
  commissionRule,
  NO_COMMISSION,
  recountedCommission,
  ruleText,
  type OrderCommissionView,
} from './commission';
import { OrderCommissionDto } from './dto/order-commission.dto';
import { OrderLineB2bDto } from './dto/order-line-b2b.dto';
import { b2bAmounts, isB2b } from './b2b';
import { derivePayment } from './payment-status';
import {
  bulkProblem,
  storeStatusProblem,
  finishProblem,
  transitionProblem,
} from './status-transitions';
import {
  handoverMove,
  workshopOnStatus,
  workshopStatusProblem,
  type Handover,
} from './workshop-status';
import {
  madridDateTime,
  receivedAtProblem,
  workDatesProblem,
} from './received-at';
import { WorkDatesDto } from './dto/work-dates.dto';
import { covers } from '../stores/billing-period';
import type { BulkStatusDto } from './dto/bulk-status.dto';
import {
  describeDeviceEdits,
  describeEdits,
  describeLineEdits,
  eur,
  type DeviceField,
  type SecretEdit,
} from './order-edits';
import { DeviceSecretService } from '../devices/device-secret.service';
import { User, UserRole } from '../users/entities/user.entity';

/** The states a new order may start in. */
const OPEN_STATUSES: readonly ServiceStatus[] = [
  ServiceStatus.EN_PROGRESO,
  ServiceStatus.PENDIENTE_CLIENTE,
  ServiceStatus.PENDIENTE_PIEZAS,
];

/** IMEI or serial as typed or scanned: no spaces or dashes, upper case. */
export function normalizeImei(value: string): string {
  return value.replace(/[\s-]/g, '').toUpperCase();
}

/** Whole days since `date`. */
function daysSince(date: Date): number {
  return Math.floor((Date.now() - date.getTime()) / 86_400_000);
}

/** What a batch did, order by order (design R3 B4). */
export interface BulkStatusResult {
  changed: { id: string; code: string }[];
  unchanged: { id: string; code: string }[];
  /** code is null when the order was not found (or is another store's). */
  failed: { id: string; code: string | null; reason: string }[];
}

export interface ImeiLookup {
  imei: string;
  openOrders: {
    id: string;
    code: string;
    status: ServiceStatus;
    createdAt: Date;
  }[];
  deliveries: {
    id: string;
    code: string;
    deliveredAt: Date;
    daysAgo: number;
    withinWarranty: boolean;
    /** The order is in the trash: restore it to open a warranty claim. */
    inTrash: boolean;
    /** "Batería · 59,00 €" */
    summary: string;
  }[];
}

/** A part taken out of stock for an order, with the stock left. */
export interface UsedPart {
  inventoryId: string;
  name: string;
  quantity: number;
  stock: number;
}

/** The quote linked to an order, as stored (expiry is the quote's to show). */
export interface OrderQuote {
  id: string;
  code: string;
  status: string;
}

@Injectable()
export class ServiceOrderService {
  private readonly UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  constructor(
    @InjectRepository(ServiceOrder)
    private readonly serviceOrderRepository: Repository<ServiceOrder>,

    @InjectRepository(Service)
    private readonly serviceRepository: Repository<Service>,

    @InjectRepository(Client)
    private readonly clientRepository: Repository<Client>,

    @InjectRepository(Device)
    private readonly deviceRepository: Repository<Device>,

    @InjectRepository(Brand)
    private readonly brandRepository: Repository<Brand>,

    @InjectRepository(ServiceHistory)
    private readonly serviceHistoryRepository: Repository<ServiceHistory>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly payments: OrderPaymentsService,
    private readonly secrets: DeviceSecretService,
  ) {}

  /**
   * Keeps the lifecycle dates in step with the status: the first time an order
   * is finished or delivered is recorded, and reopening it clears them so the
   * days in the workshop count again.
   */
  private static applyLifecycle(
    order: ServiceOrder,
    previous: ServiceStatus | null,
    now = new Date(),
  ): void {
    const status = order.status;
    const finished =
      status === ServiceStatus.FINALIZADO || status === ServiceStatus.ENTREGADO;
    // Daniel, 2026-12-13: finishing means repaired; what is not repaired is
    // cancelled. Only a rejected quote finishes as «not repaired».
    if (!finished) order.result = null;
    else order.result ??= OrderResult.REPAIRED;
    if (order.result !== OrderResult.NOT_REPAIRED) {
      order.notRepairedReason = null;
    }
    if (status === previous) {
      if (status !== ServiceStatus.CANCELADO) order.cancelReason = null;
      return;
    }
    if (status === ServiceStatus.FINALIZADO) {
      order.finishedAt ??= now;
      order.deliveredAt = null;
    } else if (status === ServiceStatus.ENTREGADO) {
      order.finishedAt ??= now;
      order.deliveredAt ??= now;
    } else if (status !== ServiceStatus.CANCELADO) {
      order.finishedAt = null;
      order.deliveredAt = null;
    }
    if (status !== ServiceStatus.CANCELADO) order.cancelReason = null;
  }

  /** Rejects an outcome that the order's state cannot hold. */
  private static checkOutcome(
    order: ServiceOrder,
    dto: UpdateServiceOrderDto,
  ): void {
    if (dto.result && order.result !== dto.result) {
      throw new BadRequestException(
        'Solo una orden finalizada o entregada tiene resultado',
      );
    }
    if (order.result === OrderResult.NOT_REPAIRED && !order.notRepairedReason) {
      throw new BadRequestException('Indica por qué no se repara');
    }
    if (order.warrantyRejectedReason && !order.warrantyOfId) {
      throw new BadRequestException(
        'Solo una orden de garantía puede marcarse como «garantía no procede»',
      );
    }
  }

  /**
   * Checks the device edited on the order page. Returns what to write to the
   * device row, the unlock secret change and the history line; nothing is
   * written here.
   */
  private async planDeviceEdit(
    order: ServiceOrder,
    dto: EditedDeviceDto,
    deviceId: string | null | undefined,
  ) {
    if (deviceId !== undefined) {
      throw new BadRequestException(
        'El equipo se edita o se cambia, no las dos cosas a la vez',
      );
    }
    const device = order.device;
    if (!device) throw new BadRequestException('La orden no tiene equipo');
    const { code, pattern, clearSecret, ...fields } = dto;
    const secret = DeviceSecretService.pick({ code, pattern });
    if (secret && clearSecret) {
      throw new BadRequestException(
        'Indica un código nuevo o quita el que hay, no las dos cosas',
      );
    }
    const changes: Partial<Record<DeviceField, string | null>> = {};
    for (const f of ['type', 'brand', 'model'] as const) {
      if (fields[f] !== undefined) changes[f] = fields[f];
    }
    if (fields.imei !== undefined) {
      changes.imei = fields.imei ? normalizeImei(fields.imei) : null;
      // One device per IMEI (unique index): say so instead of a bare 409,
      // which the page reads as someone else's change.
      if (
        changes.imei &&
        changes.imei !== device.imei &&
        (await this.deviceRepository.exists({
          where: { imei: changes.imei, id: Not(device.id) },
        }))
      ) {
        throw new BadRequestException(
          'Ese IMEI ya es de otro equipo registrado. Búscalo con el buscador antes de cambiarlo.',
        );
      }
    }
    const secretEdit: SecretEdit = secret
      ? secret.type
      : clearSecret && device.unlockSecretType
        ? 'cleared'
        : null;
    const description = describeDeviceEdits(
      {
        type: device.type,
        brand: device.brand,
        model: device.model,
        imei: device.imei ?? null,
      },
      changes,
      secretEdit,
    );
    return { deviceId: device.id, changes, secret, secretEdit, description };
  }

  /**
   * Checks the lines edited on the order page and applies them to the order
   * (its services and total). Returns the history line, or null if nothing
   * changed. The lines themselves are written by replaceLines.
   */
  private async applyEditedLines(
    order: ServiceOrder,
    lines: OrderLineEditDto[],
    also: { serviceIds?: string[]; totalPrice?: number },
  ): Promise<string | null> {
    if (also.serviceIds !== undefined || also.totalPrice !== undefined) {
      throw new BadRequestException(
        'Las líneas se envían solas, sin serviceIds ni totalPrice',
      );
    }
    if (
      order.status === ServiceStatus.ENTREGADO ||
      order.status === ServiceStatus.CANCELADO
    ) {
      throw new BadRequestException(
        'La orden está cerrada: sus servicios ya no se cambian',
      );
    }
    const ids = lines.flatMap((l) => l.serviceId ?? []);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException(
        'Un servicio aparece dos veces: usa la cantidad',
      );
    }
    const services = ids.length
      ? await this.serviceRepository.find({ where: { id: In(ids) } })
      : [];
    if (services.length !== ids.length) {
      throw new NotFoundException('Alguno de los servicios ya no existe');
    }
    // A service already on the order may stay even if it is no longer offered.
    const had = new Set((order.services ?? []).map((s) => s.id));
    const unavailable = services.filter((s) => !s.available && !had.has(s.id));
    if (unavailable.length) {
      throw new BadRequestException(
        `Servicios no disponibles: ${unavailable.map((s) => s.name).join(', ')}`,
      );
    }

    const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
    const total = lines.reduce(
      (sum, l) => sum + cents(l.unitPrice) * l.quantity,
      0,
    );
    const paid = cents(order.amountPaid);
    if (total < paid) {
      throw new BadRequestException(
        `Ya se han cobrado ${eur(paid)}; el total no puede ser menor. Devuelve primero la diferencia.`,
      );
    }

    const before = order.lines ?? [];
    const previousTotal = cents(order.totalPrice);
    order.services = services;
    order.totalPrice = total / 100;
    Object.assign(
      order,
      derivePayment(order.totalPrice, Number(order.amountPaid ?? 0)),
    );
    return describeLineEdits(
      before.map((l) => ({
        description: l.description,
        cents: cents(l.unitPrice),
        quantity: l.quantity,
      })),
      lines.map((l) => ({
        description: l.description,
        cents: cents(l.unitPrice),
        quantity: l.quantity,
      })),
      previousTotal,
      total,
    );
  }

  /**
   * The B2B price (before VAT) each rate has now, by rate id. Private column:
   * read with its own query, only for B2B orders.
   */
  private async b2bPricesOf(
    m: EntityManager,
    serviceIds: string[],
  ): Promise<Map<string, string>> {
    if (!serviceIds.length) return new Map();
    const rows = await m.query<{ id: string; b2bPrice: string | null }[]>(
      `SELECT id, "b2bPrice" FROM services WHERE id = ANY($1::uuid[]) AND "b2bPrice" IS NOT NULL`,
      [serviceIds],
    );
    return new Map(rows.map((r) => [r.id, r.b2bPrice!]));
  }

  /**
   * Freezes what Kemova invoices a finished B2B order and what its store
   * keeps (Daniel, 2026-12-29). Only for orders created under the B2B model.
   */
  private async freezeB2b(m: EntityManager, order: ServiceOrder) {
    const store = await m
      .getRepository(Store)
      .findOneOrFail({ where: { id: order.storeId } });
    const lines = await m.getRepository(OrderLine).find({
      where: { orderId: order.id },
    });
    const amounts = b2bAmounts(order, lines, (price) =>
      commissionRule(store, { totalPrice: price }),
    );
    Object.assign(order, amounts, {
      commissionType: null,
      commissionValue: null,
    });
    await m.getRepository(ServiceOrder).update(order.id, {
      ...amounts,
      commissionType: null,
      commissionValue: null,
    });
  }

  /** Writes the lines exactly as the order page sent them. */
  private async replaceLines(
    m: EntityManager,
    orderId: string,
    lines: OrderLineEditDto[],
  ) {
    const repo = m.getRepository(OrderLine);
    // A B2B order keeps the B2B price a line had; a new rate line takes the
    // rate's price of today (Daniel, 2026-12-29).
    const order = await m.getRepository(ServiceOrder).findOneOrFail({
      where: { id: orderId },
      select: { pricingModel: true },
    });
    const kept = new Map<string, string>();
    // A line written by hand has no rate: the B2B price the owner gave it
    // stays with the line of the same description.
    const keptFree = new Map<string, string[]>();
    let fresh = new Map<string, string>();
    if (isB2b(order)) {
      const previous = await repo.find({ where: { orderId } });
      for (const l of previous) {
        if (l.b2bUnitPrice === null) continue;
        if (l.serviceId) kept.set(l.serviceId, l.b2bUnitPrice);
        else
          keptFree.set(l.description, [
            ...(keptFree.get(l.description) ?? []),
            l.b2bUnitPrice,
          ]);
      }
      fresh = await this.b2bPricesOf(
        m,
        lines.flatMap((l) =>
          l.serviceId && !kept.has(l.serviceId) ? [l.serviceId] : [],
        ),
      );
    }
    await repo.delete({ orderId });
    await repo.save(
      lines.map((l, i) =>
        repo.create({
          orderId,
          position: i + 1,
          kind: OrderLineKind.SERVICE,
          serviceId: l.serviceId ?? null,
          description: l.description.slice(0, 150),
          unitPrice: l.unitPrice.toFixed(2),
          quantity: l.quantity,
          b2bUnitPrice: l.serviceId
            ? (kept.get(l.serviceId) ?? fresh.get(l.serviceId) ?? null)
            : (keptFree.get(l.description.slice(0, 150))?.shift() ?? null),
        }),
      ),
    );
  }

  /**
   * Rebuilds the order's lines: the lines written by hand (kept as they were,
   * or replaced by `typed`), one line per service (keeping the price it
   * already had on this order) and an "Ajuste" line for any difference, so
   * the lines always add up to the total.
   */
  private async syncLines(
    m: EntityManager,
    order: ServiceOrder,
    typed?: { description: string; unitPrice: number }[],
  ) {
    const repo = m.getRepository(OrderLine);
    const previous = await repo.find({
      where: { orderId: order.id },
      order: { position: 'ASC' },
    });
    const priceOf = new Map(
      previous
        .filter((l) => l.kind === OrderLineKind.SERVICE && l.serviceId)
        .map((l) => [l.serviceId, l.unitPrice]),
    );
    // A quantity set on the order page survives a later change elsewhere.
    const quantityOf = new Map(
      previous
        .filter((l) => l.kind === OrderLineKind.SERVICE && l.serviceId)
        .map((l) => [l.serviceId, l.quantity]),
    );
    // B2B orders: the price a rate line had is kept; a new one takes the
    // rate's B2B price of today (Daniel, 2026-12-29).
    const b2bOf = new Map(
      previous
        .filter((l) => l.serviceId && l.b2bUnitPrice !== null)
        .map((l) => [l.serviceId!, l.b2bUnitPrice!]),
    );
    const b2b = isB2b(order);
    const fresh = b2b
      ? await this.b2bPricesOf(
          m,
          (order.services ?? []).flatMap((s) =>
            b2bOf.has(s.id) ? [] : [s.id],
          ),
        )
      : new Map<string, string>();
    const byHand =
      typed?.map((l) => ({
        description: l.description,
        unitPrice: l.unitPrice.toFixed(2),
        quantity: 1,
        b2bUnitPrice: null as string | null,
      })) ??
      previous
        .filter((l) => l.kind === OrderLineKind.SERVICE && !l.serviceId)
        .map((l) => ({
          description: l.description,
          unitPrice: l.unitPrice,
          quantity: l.quantity,
          b2bUnitPrice: l.b2bUnitPrice,
        }));
    await repo.delete({ orderId: order.id });

    const services = [...(order.services ?? [])].sort((a, b) =>
      a.name.localeCompare(b.name, 'es'),
    );
    const lines = [
      ...byHand.map((l) => ({
        serviceId: null,
        description: l.description.slice(0, 150),
        unitPrice: l.unitPrice,
        quantity: l.quantity,
        b2bUnitPrice: l.b2bUnitPrice,
      })),
      ...services.map((s) => ({
        serviceId: s.id,
        description: s.name.slice(0, 150),
        unitPrice: priceOf.get(s.id) ?? Number(s.price).toFixed(2),
        quantity: quantityOf.get(s.id) ?? 1,
        b2bUnitPrice: b2bOf.get(s.id) ?? fresh.get(s.id) ?? null,
      })),
    ].map((l, i) =>
      repo.create({
        ...l,
        orderId: order.id,
        position: i + 1,
        kind: OrderLineKind.SERVICE,
      }),
    );
    const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
    const diff =
      cents(order.totalPrice) -
      lines.reduce((sum, l) => sum + cents(l.unitPrice) * l.quantity, 0);
    if (diff !== 0) {
      lines.push(
        repo.create({
          orderId: order.id,
          position: lines.length + 1,
          kind: OrderLineKind.ADJUSTMENT,
          serviceId: null,
          description: 'Ajuste',
          unitPrice: (diff / 100).toFixed(2),
          quantity: 1,
        }),
      );
    }
    await repo.save(lines);
  }

  // ─── Brand name resolver ────────────────────────────────────────────────────
  private async resolveBrandNames(orders: ServiceOrder[]): Promise<void> {
    const brandIds = [
      ...new Set(
        orders
          .filter(
            (o) => o.device?.brand && this.UUID_REGEX.test(o.device.brand),
          )
          .map((o) => o.device!.brand),
      ),
    ];

    if (brandIds.length === 0) return;

    const brands = await this.brandRepository.find({
      where: { id: In(brandIds) },
    });
    const brandMap = new Map(brands.map((b) => [b.id, b.name]));

    orders.forEach((order) => {
      if (order.device?.brand && this.UUID_REGEX.test(order.device.brand)) {
        order.device.brand =
          brandMap.get(order.device.brand) ?? order.device.brand;
      }
    });
  }

  /**
   * A warranty claim must point to a delivered order the actor can see, within
   * the warranty period; only the workshop admins may open one after it.
   */
  private async checkWarrantyOf(
    m: EntityManager,
    warrantyOfId: string,
    actor: AuthUser,
    selfId?: string,
  ): Promise<void> {
    const original = await m.getRepository(ServiceOrder).findOne({
      where: { id: warrantyOfId, ...orderScope(actor) },
      relations: { store: true },
      withDeleted: true,
    });
    if (!original || original.id === selfId) {
      throw new NotFoundException('Orden original no encontrada');
    }
    if (original.deletedAt) {
      throw new BadRequestException(
        `La orden ${original.code} está en la Papelera. Restáurala o crea una orden normal.`,
      );
    }
    if (!original.deliveredAt) {
      throw new BadRequestException(
        `La orden ${original.code} aún no se ha entregado`,
      );
    }
    const days = daysSince(original.deliveredAt);
    // The warranty of the store that delivered it.
    const limit = original.store!.warrantyDays;
    if (days > limit && actor.role !== UserRole.SUPER_ADMIN) {
      throw new BadRequestException(
        `Este equipo se entregó hace ${days} días (${original.code}). El plazo de garantía es de ${limit} días.`,
      );
    }
  }

  /**
   * What the shop knows about an IMEI or serial number when a device comes in:
   * orders still open for it (it may already be in the workshop) and its past
   * deliveries, newest first, with whether each is still under warranty.
   * Limited to the orders the actor sees.
   */
  async lookupImei(rawImei: string, actor: AuthUser): Promise<ImeiLookup> {
    const imei = normalizeImei(rawImei);
    if (imei.length < 5) return { imei, openOrders: [], deliveries: [] };

    const qb = this.dataSource
      .getRepository(ServiceOrder)
      .createQueryBuilder('o')
      .withDeleted()
      .innerJoin('o.device', 'd')
      .innerJoinAndSelect('o.store', 's')
      .leftJoinAndSelect('o.lines', 'l')
      .where(`regexp_replace(upper(d.imei), '[\\s-]', '', 'g') = :imei`, {
        imei,
      });
    const storeId = scopedStoreId(actor);
    if (storeId) qb.andWhere('o.storeId = :storeId', { storeId });
    const orders = await qb
      .orderBy('o.createdAt', 'DESC')
      .addOrderBy('l.position', 'ASC')
      .getMany();

    const closed = [ServiceStatus.ENTREGADO, ServiceStatus.CANCELADO];
    return {
      imei,
      openOrders: orders
        .filter((o) => !o.deletedAt && !closed.includes(o.status))
        .map((o) => ({
          id: o.id,
          code: o.code,
          status: o.status,
          createdAt: o.createdAt,
        })),
      deliveries: orders
        .filter((o) => o.status === ServiceStatus.ENTREGADO && o.deliveredAt)
        .sort((a, b) => b.deliveredAt!.getTime() - a.deliveredAt!.getTime())
        .slice(0, 10)
        .map((o) => {
          const daysAgo = daysSince(o.deliveredAt!);
          return {
            id: o.id,
            code: o.code,
            deliveredAt: o.deliveredAt!,
            daysAgo,
            withinWarranty: daysAgo <= o.store!.warrantyDays,
            inTrash: !!o.deletedAt,
            summary: [
              (o.lines ?? []).map((l) => l.description).join(' + '),
              `${Number(o.totalPrice ?? 0)
                .toFixed(2)
                .replace('.', ',')} €`,
            ]
              .filter(Boolean)
              .join(' · '),
          };
        }),
    };
  }

  // ─── CRUD ───────────────────────────────────────────────────────────────────
  /**
   * The store an order is created in: a store account's own store; for the
   * workshop admins, the main store.
   */
  async storeIdFor(
    actor: AuthUser,
    m: EntityManager = this.dataSource.manager,
  ): Promise<string> {
    if (actor.role !== UserRole.SUPER_ADMIN && actor.storeId) {
      return actor.storeId;
    }
    const main = await m
      .getRepository(Store)
      .findOne({ where: { isMain: true }, select: { id: true } });
    if (!main) throw new BadRequestException('No hay tienda principal');
    return main.id;
  }

  /**
   * Takes the store's next number. The UPDATE locks the store row until the
   * transaction ends, so concurrent orders never get the same number, and a
   * rolled-back order gives its number back.
   */
  private async takeNumber(
    m: EntityManager,
    storeId: string,
  ): Promise<{
    number: number;
    code: string;
    location: OrderLocation | null;
    pricingModel: PricingModel;
  }> {
    const { raw } = await m
      .createQueryBuilder()
      .update(Store)
      .set({ nextOrderNumber: () => '"nextOrderNumber" + 1' })
      .where('id = :storeId AND "isActive"', { storeId })
      .returning(['nextOrderNumber', 'prefix', 'isMain', 'pricingModel'])
      .execute();
    const row = (
      raw as {
        nextOrderNumber: number;
        prefix: string;
        isMain: boolean;
        pricingModel: PricingModel;
      }[]
    )[0];
    if (!row) {
      throw new BadRequestException('La tienda no existe o está desactivada');
    }
    const number = row.nextOrderNumber - 1;
    return {
      number,
      code: `${row.prefix}-${String(number).padStart(4, '0')}`,
      // A partner store sends the device to the workshop to be repaired.
      location: row.isMain ? null : OrderLocation.AT_STORE,
      // The model of the store today stays with the order (Daniel, 2026-12-29).
      pricingModel: row.pricingModel,
    };
  }

  /**
   * With `manager`, runs inside the caller's transaction (the intake) and
   * returns the saved row without relations; the caller reloads it after commit.
   * Without it, opens its own transaction so the number is only spent if the
   * order is saved.
   */
  async create(
    createServiceOrderDto: CreateServiceOrderDto,
    at: { storeId: string; actor: AuthUser },
    manager?: EntityManager,
  ): Promise<ServiceOrder> {
    if (!manager) {
      const saved = await this.dataSource.transaction((m) =>
        this.create(createServiceOrderDto, at, m),
      );
      return this.findOne(saved.id);
    }
    const m = manager;
    const { storeId } = at;
    const {
      serviceIds,
      lines: typedLines,
      clientId,
      deviceId,
      inventoryIds: _unused,
      ...orderData
    } = createServiceOrderDto;
    // An order starts open: finishing, delivering or cancelling it goes
    // through the update, which checks the transition and freezes the
    // store's commission when it is finished.
    if (orderData.status && !OPEN_STATUSES.includes(orderData.status)) {
      throw new BadRequestException(
        'Una orden nueva empieza abierta: en progreso, pendiente del cliente o pendiente de piezas',
      );
    }
    // Daniel, 2026-12-06: the appointment is the day the client is expected.
    if (
      (orderData.appointmentAt || orderData.appointmentNote) &&
      orderData.status !== ServiceStatus.PENDIENTE_CLIENTE
    ) {
      throw new BadRequestException(
        'La cita solo se indica con la orden en «Pendiente cliente»',
      );
    }
    if (typedLines?.length && serviceIds?.length) {
      throw new BadRequestException(
        'Indica los servicios de la tarifa o las líneas escritas, no ambos',
      );
    }

    const client = await m.getRepository(Client).findOne({
      where: { id: clientId },
    });
    if (!client) {
      throw new NotFoundException(`Cliente con ID ${clientId} no encontrado`);
    }
    if (client.anonymizedAt) {
      throw new BadRequestException(ANONYMIZED_CLIENT);
    }

    let device: Device | null = null;
    if (deviceId) {
      device = await m
        .getRepository(Device)
        .findOne({ where: { id: deviceId } });
      if (!device) {
        throw new NotFoundException(
          `Dispositivo con ID ${deviceId} no encontrado`,
        );
      }
      if (device.clientId && device.clientId !== client.id) {
        throw new BadRequestException(
          'El dispositivo no pertenece a este cliente',
        );
      }
    }

    let services: Service[] = [];
    if (serviceIds && serviceIds.length > 0) {
      services = await m.getRepository(Service).find({
        where: { id: In(serviceIds) },
      });
      if (services.length !== serviceIds.length) {
        throw new NotFoundException(
          'Uno o más servicios no fueron encontrados',
        );
      }

      const unavailableServices = services.filter((s) => !s.available);
      if (unavailableServices.length > 0) {
        throw new BadRequestException(
          `Servicios no disponibles: ${unavailableServices.map((s) => s.name).join(', ')}`,
        );
      }
      await assertB2bRatesVisible(m, at.actor, serviceIds);
    }

    if (orderData.warrantyOfId) {
      await this.checkWarrantyOf(m, orderData.warrantyOfId, at.actor);
    }

    const cents = (v: number | string) => Math.round(Number(v) * 100);
    const calculatedTotal =
      (typedLines ?? []).reduce((sum, l) => sum + cents(l.unitPrice), 0) / 100 +
      services.reduce((sum, s) => sum + Number(s.price), 0);
    // A total agreed apart from the lines (Daniel, 2026-12-03) is kept, and
    // syncLines writes the difference as an «Ajuste» line, so it never hides.
    const totalPrice = orderData.totalPrice ?? calculatedTotal;
    const amountPaid = orderData.amountPaid ?? 0;

    // The current intake screens still put the fault on the device; carry it
    // over so the order records why the device came in this time.
    const deviceFault = device?.status as OrderFault | undefined;
    const reportedFaults =
      orderData.reportedFaults ??
      (deviceFault && ORDER_FAULTS.includes(deviceFault) ? [deviceFault] : []);

    const serviceOrder = m.getRepository(ServiceOrder).create({
      ...orderData,
      // A new order is being worked on unless the caller says otherwise.
      status: orderData.status ?? ServiceStatus.EN_PROGRESO,
      reportedFaults,
      storeId,
      ...(await this.takeNumber(m, storeId)),
      client,
      device: device ?? undefined,
      services,
      totalPrice,
      amountPaid,
      ...derivePayment(totalPrice, amountPaid),
    });
    ServiceOrderService.applyLifecycle(serviceOrder, null);

    const saved = await m.getRepository(ServiceOrder).save(serviceOrder);
    await this.syncLines(m, saved, typedLines);
    await this.payments.recordEdit(
      m,
      saved,
      0,
      at.actor.id,
      storeId,
      'Pagado al crear la orden',
    );
    return saved;
  }

  async findByClientId(
    clientId: string,
    actor: AuthUser,
  ): Promise<ServiceOrder[]> {
    const orders = await this.serviceOrderRepository.find({
      where: { clientId, deletedAt: IsNull(), ...orderScope(actor, 'read') },
      relations: ['device', 'services', 'lines'],
      order: { createdAt: 'DESC', lines: { position: 'ASC' } },
      withDeleted: true,
    });
    await this.resolveBrandNames(orders);
    for (const o of orders)
      o.serviceHistory =
        historyFor(o.serviceHistory, actor) ?? o.serviceHistory;
    return orders;
  }

  async findAll(actor: AuthUser): Promise<ServiceOrder[]> {
    // withDeleted keeps orders of archived (soft-deleted) clients readable;
    // deleted orders themselves are filtered explicitly.
    const orders = await this.serviceOrderRepository.find({
      where: { deletedAt: IsNull(), ...orderScope(actor) },
      relations: ['client', 'device', 'services', 'serviceHistory', 'lines'],
      order: { createdAt: 'DESC', lines: { position: 'ASC' } },
      withDeleted: true,
    });

    await this.resolveBrandNames(orders);
    for (const o of orders)
      o.serviceHistory =
        historyFor(o.serviceHistory, actor) ?? o.serviceHistory;
    return orders;
  }

  /**
   * Without an actor (internal calls) the order is not limited to a store. A
   * store account also reaches the orders of the stores granted to it; for
   * `write`, only those whose grant allows editing (403 otherwise).
   */
  async findOne(
    id: string,
    actor?: AuthUser,
    access: 'read' | 'write' = 'read',
  ): Promise<ServiceOrder & { quote: OrderQuote | null }> {
    const serviceOrder = await this.serviceOrderRepository.findOne({
      where: {
        id,
        deletedAt: IsNull(),
        ...(actor ? orderScope(actor, 'read') : {}),
      },
      relations: [
        'client',
        'device',
        'services',
        'serviceHistory',
        'lines',
        'warrantyOf',
      ],
      order: { lines: { position: 'ASC' } },
      withDeleted: true,
    });

    if (!serviceOrder) {
      throw new NotFoundException(
        `Orden de servicio con ID ${id} no encontrada`,
      );
    }
    if (actor && access === 'write') {
      assertOrderWritable(serviceOrder.storeId, actor);
    }

    // Only what the screens show of the original: its number.
    if (serviceOrder.warrantyOf) {
      const { id: originalId, code } = serviceOrder.warrantyOf;
      serviceOrder.warrantyOf = { id: originalId, code } as ServiceOrder;
    }
    await this.resolveBrandNames([serviceOrder]);
    serviceOrder.serviceHistory =
      historyFor(serviceOrder.serviceHistory, actor) ??
      serviceOrder.serviceHistory;
    // Its quote (design 2.4): the one it came from or the one made for it.
    const [quote] = await this.dataSource.query<OrderQuote[]>(
      `SELECT id, code, status FROM quotes WHERE "orderId" = $1`,
      [id],
    );
    return Object.assign(serviceOrder, { quote: quote ?? null });
  }

  /**
   * `lines` (not part of the request body) replaces the lines written by hand,
   * e.g. with the lines of the quote the client accepted.
   */
  async update(
    id: string,
    updateServiceOrderDto: UpdateServiceOrderDto,
    actor: AuthUser,
    lines?: { description: string; unitPrice: number }[],
    /**
     * A status chosen on a screen, not one a quote or the system sets: a
     * partner store only sets its own (storeStatusProblem).
     */
    byHand = false,
  ): Promise<ServiceOrder> {
    const actorUserId = actor.id;
    const {
      serviceIds,
      clientId,
      deviceId,
      owedReason,
      parts,
      expectedUpdatedAt,
      editedLines,
      editedDevice,
      ...updateData
    } = updateServiceOrderDto;

    if (parts?.length && actor.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        'Solo el administrador puede usar piezas del inventario',
      );
    }
    const serviceOrder = await this.findOne(id, actor, 'write');
    const priceBefore = Number(serviceOrder.totalPrice ?? 0);
    const warrantyBefore = serviceOrder.warrantyOfId ?? null;
    // A granted order's money stays with its own store: its cash, its payments.
    const own = scopedStoreId(actor);
    if (
      own &&
      serviceOrder.storeId !== own &&
      updateServiceOrderDto.amountPaid !== undefined
    ) {
      throw new ForbiddenException(
        'Los cobros de esta orden los registra la tienda que la recibió.',
      );
    }
    if (
      expectedUpdatedAt &&
      new Date(expectedUpdatedAt).getTime() !== serviceOrder.updatedAt.getTime()
    ) {
      throw new ConflictException({
        message:
          'Otra persona ha cambiado esta orden mientras la editabas. Recarga para ver su cambio; lo que has escrito se conserva.',
        code: 'ORDER_CHANGED',
      });
    }
    // A new total (the list's «Cambiar el total») cannot fall below what was charged.
    if (
      updateData.totalPrice !== undefined &&
      updateData.amountPaid === undefined &&
      Math.round(Number(updateData.totalPrice) * 100) <
        Math.round(Number(serviceOrder.amountPaid ?? 0) * 100)
    ) {
      throw new BadRequestException(
        `Ya se han cobrado ${eur(Number(serviceOrder.amountPaid))}; el total no puede ser menor. Devuelve primero la diferencia.`,
      );
    }
    const edits = describeEdits(serviceOrder, updateData);
    const linesEdit = editedLines
      ? await this.applyEditedLines(serviceOrder, editedLines, {
          serviceIds,
          totalPrice: updateData.totalPrice,
        })
      : null;
    const deviceEdit = editedDevice
      ? await this.planDeviceEdit(serviceOrder, editedDevice, deviceId)
      : null;

    if (clientId) {
      const client = await this.clientRepository.findOne({
        where: { id: clientId },
      });
      if (!client) {
        throw new NotFoundException(`Cliente con ID ${clientId} no encontrado`);
      }
      if (client.anonymizedAt) {
        throw new BadRequestException(ANONYMIZED_CLIENT);
      }
      if (clientId !== serviceOrder.clientId) {
        const usesCredit = await this.dataSource
          .getRepository(OrderPayment)
          .exists({ where: { orderId: id, method: CREDIT } });
        if (usesCredit) {
          throw new BadRequestException(
            'Esta orden movió saldo a favor del cliente: no se puede cambiar de cliente',
          );
        }
      }
      serviceOrder.client = client;
      serviceOrder.clientId = clientId;
    }

    if (deviceId !== undefined) {
      if (deviceId === null) {
        serviceOrder.device = undefined as any;
        serviceOrder.deviceId = undefined as any;
      } else {
        const device = await this.deviceRepository.findOne({
          where: { id: deviceId },
        });
        if (!device) {
          throw new NotFoundException(
            `Dispositivo con ID ${deviceId} no encontrado`,
          );
        }
        if (device.clientId && device.clientId !== serviceOrder.clientId) {
          throw new BadRequestException(
            'El dispositivo no pertenece a este cliente',
          );
        }
        serviceOrder.device = device;
        serviceOrder.deviceId = deviceId;
      }
    }

    if (serviceIds !== undefined) {
      if (serviceIds.length === 0) {
        serviceOrder.services = [];
      } else {
        const services = await this.serviceRepository.find({
          where: { id: In(serviceIds) },
        });
        if (services.length !== serviceIds.length) {
          const foundIds = services.map((s) => s.id);
          const missing = serviceIds.filter((sid) => !foundIds.includes(sid));
          throw new NotFoundException(
            `Servicios no encontrados: ${missing.join(', ')}`,
          );
        }

        const unavailable = services.filter((s) => !s.available);
        if (unavailable.length > 0) {
          throw new BadRequestException(
            `Servicios no disponibles: ${unavailable.map((s) => s.name).join(', ')}`,
          );
        }
        // Rates already on the order stay, even if hidden afterwards.
        await assertB2bRatesVisible(
          this.dataSource.manager,
          actor,
          serviceIds,
          (serviceOrder.services ?? []).map((x) => x.id),
        );
        serviceOrder.services = services;
      }
    }

    // Capturar estado anterior antes de aplicar cambios
    const previousStatus = serviceOrder.status;
    const previousFinishedAt = serviceOrder.finishedAt ?? null;
    const previousPaid = serviceOrder.amountPaid;

    if (
      updateData.warrantyOfId &&
      updateData.warrantyOfId !== serviceOrder.warrantyOfId
    ) {
      await this.checkWarrantyOf(
        this.dataSource.manager,
        updateData.warrantyOfId,
        actor,
        serviceOrder.id,
      );
    }

    if (
      updateData.appointmentAt &&
      !OPEN_STATUSES.includes(updateData.status ?? previousStatus)
    ) {
      throw new BadRequestException('Solo una orden abierta puede tener cita');
    }

    if (updateData.status) {
      const problem = transitionProblem(previousStatus, updateData.status);
      if (problem) throw new BadRequestException(problem);
      if (byHand && actor.role !== UserRole.SUPER_ADMIN) {
        const notOwn = storeStatusProblem(
          previousStatus,
          updateData.status,
          serviceOrder.location,
        );
        if (notOwn && !(await this.isMainStore(serviceOrder.storeId))) {
          throw new ForbiddenException(notOwn);
        }
      }
      const finishing =
        updateData.status === ServiceStatus.FINALIZADO &&
        previousStatus !== ServiceStatus.FINALIZADO;
      const away =
        finishing && finishProblem(serviceOrder.location, actor.role);
      if (away) throw new BadRequestException(away);
    }

    Object.assign(serviceOrder, updateData);
    ServiceOrderService.applyLifecycle(serviceOrder, previousStatus);
    ServiceOrderService.checkOutcome(serviceOrder, updateData);
    // The workshop moving a partner store's order while it has the device
    // moves its own status too.
    if (
      actor.role === UserRole.SUPER_ADMIN &&
      updateData.status &&
      updateData.status !== previousStatus
    ) {
      const next = workshopOnStatus(
        serviceOrder.location,
        serviceOrder.status,
        serviceOrder.result,
      );
      if (next) serviceOrder.workshopStatus = next;
    }
    if (
      serviceOrder.status === ServiceStatus.ENTREGADO &&
      previousStatus !== ServiceStatus.ENTREGADO &&
      serviceOrder.location &&
      serviceOrder.location !== OrderLocation.AT_STORE &&
      serviceOrder.location !== OrderLocation.READY_AT_STORE
    ) {
      throw new BadRequestException(
        `El equipo aún no ha vuelto a la tienda (${LOCATION_LABEL[serviceOrder.location]})`,
      );
    }

    // Daniel, 2026-12-12: what is already invoiced is not changed behind the
    // invoice's back; a mistake is corrected with an adjustment line instead.
    const moneyChanged =
      Number(serviceOrder.totalPrice ?? 0) !== priceBefore ||
      (serviceOrder.warrantyOfId ?? null) !== warrantyBefore;
    const leavesFinished =
      serviceOrder.status !== previousStatus &&
      serviceOrder.status !== ServiceStatus.FINALIZADO &&
      serviceOrder.status !== ServiceStatus.ENTREGADO;
    if (moneyChanged || leavesFinished) {
      const invoice = await this.invoicedIn(id);
      if (invoice) {
        throw new ConflictException({
          message:
            invoice.status === 'registered'
              ? `Esta orden ya está facturada (factura de ${invoice.month}, apuntada en Odoo): no se cambia su precio ni se reabre o cancela. Para corregirla, añade una corrección en la siguiente factura (Facturación).`
              : `Esta orden está en la factura de ${invoice.month}, que ya está lista para Odoo. Vuelve esa factura a revisión para cambiarla, o corrígela con una línea de corrección en la siguiente.`,
          code: 'ORDER_INVOICED',
        });
      }
    }

    // Daniel, 2026-12-10: a partner store's order is invoiced when it is
    // finished, so its commission is frozen then (on the price) and dropped
    // if the order goes back to work. A later price change recounts it.
    const delivering =
      serviceOrder.status === ServiceStatus.ENTREGADO &&
      previousStatus !== ServiceStatus.ENTREGADO;
    const freezing = !!serviceOrder.finishedAt && !previousFinishedAt;
    if (!serviceOrder.finishedAt) {
      Object.assign(serviceOrder, NO_COMMISSION, { kemovaAmount: null });
    } else if (!freezing && !isB2b(serviceOrder)) {
      const amount = recountedCommission(serviceOrder);
      if (amount !== null) serviceOrder.commissionAmount = amount;
    }

    // Recalcular balance y estado de pago si cambiaron campos financieros o servicios
    if (
      updateData.totalPrice !== undefined ||
      updateData.amountPaid !== undefined ||
      serviceIds !== undefined
    ) {
      const totalPrice = Number(serviceOrder.totalPrice ?? 0);
      const amountPaid = Number(serviceOrder.amountPaid ?? 0);
      Object.assign(serviceOrder, derivePayment(totalPrice, amountPaid));
    }

    await this.dataSource.transaction(async (m) => {
      if (freezing) {
        const store = await m
          .getRepository(Store)
          .findOneOrFail({ where: { id: serviceOrder.storeId } });
        // A B2B order is counted below, once its lines are written.
        if (!isB2b(serviceOrder)) {
          Object.assign(serviceOrder, commissionFor(store, serviceOrder));
        }
      }
      await m.getRepository(ServiceOrder).save(serviceOrder);
      // Parts used come out of stock in the same transaction: if one is short,
      // the order is not finished either. After the save, which would detach
      // a history row it has not loaded.
      if (parts?.length) await this.takeParts(m, id, parts, actor);
      if (deviceEdit) {
        const { deviceId: editedId, changes, secret, secretEdit } = deviceEdit;
        if (Object.keys(changes).length)
          await m.getRepository(Device).update(editedId, changes as never);
        if (secret) await this.secrets.set(editedId, secret, actorUserId, m);
        if (secretEdit === 'cleared')
          await this.secrets.clear(editedId, actorUserId, m);
      }
      if (editedLines) {
        await this.replaceLines(m, id, editedLines);
      } else if (
        updateData.totalPrice !== undefined ||
        serviceIds !== undefined ||
        lines
      ) {
        await this.syncLines(m, serviceOrder, lines);
      }
      // Daniel, 2026-12-29: a finished B2B order is invoiced at its lines'
      // B2B prices, whatever the store charged; what the store keeps is the
      // rest. Counted again whenever its price or lines change.
      // Not on other edits: changing the store's fallback commission later
      // never alters an order already finished.
      const repriced =
        freezing ||
        !!editedLines ||
        updateData.totalPrice !== undefined ||
        serviceIds !== undefined ||
        !!lines;
      if (isB2b(serviceOrder) && serviceOrder.finishedAt && repriced) {
        await this.freezeB2b(m, serviceOrder);
      }
      if (updateData.amountPaid !== undefined) {
        await this.payments.recordEdit(
          m,
          serviceOrder,
          previousPaid,
          actorUserId,
          await this.storeIdFor(actor, m),
        );
      }
    });

    // Registrar cambio de estado en el historial automáticamente
    if (updateData.status && updateData.status !== previousStatus) {
      const STATUS_LABELS: Record<string, string> = {
        pendiente_cliente: 'Pendiente Cliente',
        en_progreso: 'En Progreso',
        pendiente_piezas: 'Pendiente Piezas',
        finalizado: 'Finalizado',
        entregado: 'Entregado',
        cancelado: 'Cancelado',
      };
      await this.serviceHistoryRepository.save(
        this.serviceHistoryRepository.create({
          serviceOrderId: id,
          performedBy: { id: actorUserId } as any,
          action: 'cambio_estado',
          description: `Estado cambiado de "${STATUS_LABELS[previousStatus] ?? previousStatus}" a "${STATUS_LABELS[updateData.status] ?? updateData.status}"`,
        }),
      );
    }
    for (const description of [edits, linesEdit, deviceEdit?.description]) {
      if (!description) continue;
      await this.serviceHistoryRepository.save(
        this.serviceHistoryRepository.create({
          serviceOrderId: id,
          performedBy: { id: actorUserId } as User,
          action: 'updated',
          description,
        }),
      );
    }
    // Handing over with money owed is the exception: it stays on record.
    const owed = Number(serviceOrder.balance ?? 0);
    if (delivering && owed > 0) {
      await this.serviceHistoryRepository.save(
        this.serviceHistoryRepository.create({
          serviceOrderId: id,
          performedBy: { id: actorUserId } as User,
          action: 'entrega_con_saldo',
          description: `Entregada con ${owed.toFixed(2).replace('.', ',')} € pendientes${owedReason ? ` · motivo: ${owedReason}` : ''}`,
        }),
      );
    }

    return this.findOne(id);
  }

  /**
   * Changes when the device came in, to type in orders from earlier days. The
   * administrator, or the order's own store; a granted store cannot.
   */
  async setReceivedAt(
    id: string,
    receivedAt: string,
    actor: AuthUser,
  ): Promise<ServiceOrder> {
    const order = await this.findOne(id, actor, 'write');
    const own = scopedStoreId(actor);
    if (own && order.storeId !== own) {
      throw new ForbiddenException(
        'Solo su tienda puede cambiar la fecha de entrada',
      );
    }
    const when = new Date(receivedAt);
    const problem = receivedAtProblem(
      when,
      new Date(),
      order.finishedAt,
      order.deliveredAt,
    );
    if (problem) throw new BadRequestException(problem);
    if (when.getTime() !== order.createdAt.getTime()) {
      await this.dataSource.transaction(async (m) => {
        await m.getRepository(ServiceOrder).update(id, { createdAt: when });
        await m.getRepository(ServiceHistory).save(
          m.getRepository(ServiceHistory).create({
            serviceOrderId: id,
            performedBy: { id: actor.id } as User,
            action: 'fecha_entrada',
            description: `Fecha de entrada: ${madridDateTime(order.createdAt)} → ${madridDateTime(when)}`,
          }),
        );
      });
    }
    return this.findOne(id);
  }

  /**
   * Daniel, 2026-12-18: the finish and delivery dates default to the moment
   * of the click and can be corrected afterwards. The finish date decides
   * which invoice period the order falls in, so it is not moved while that
   * period (the old one or the new one) is closed for Odoo.
   */
  async setWorkDates(
    id: string,
    dto: WorkDatesDto,
    actor: AuthUser,
  ): Promise<ServiceOrder> {
    const order = await this.findOne(id, actor, 'write');
    const own = scopedStoreId(actor);
    const finishedAt = dto.finishedAt ? new Date(dto.finishedAt) : undefined;
    const deliveredAt = dto.deliveredAt ? new Date(dto.deliveredAt) : undefined;
    if (!finishedAt && !deliveredAt) {
      throw new BadRequestException('Indica la fecha de fin o la de entrega');
    }
    if (finishedAt) {
      if (!order.finishedAt) {
        throw new BadRequestException('La orden aún no está finalizada');
      }
      // A partner store never finishes: the workshop's date is the workshop's.
      if (own && !(await this.isMainStore(own))) {
        throw new ForbiddenException(
          'Solo el taller puede cambiar la fecha de fin',
        );
      }
    }
    if (deliveredAt) {
      if (!order.deliveredAt) {
        throw new BadRequestException('La orden aún no está entregada');
      }
      if (own && order.storeId !== own && !(await this.isMainStore(own))) {
        throw new ForbiddenException(
          'Solo su tienda puede cambiar la fecha de entrega',
        );
      }
    }
    const problem = workDatesProblem(
      { finishedAt, deliveredAt },
      order,
      new Date(),
    );
    if (problem) throw new BadRequestException(problem);
    const moves =
      (finishedAt && finishedAt.getTime() !== order.finishedAt?.getTime()) ||
      (deliveredAt && deliveredAt.getTime() !== order.deliveredAt?.getTime());
    if (!moves) return this.findOne(id);

    if (finishedAt && finishedAt.getTime() !== order.finishedAt?.getTime()) {
      const day = (d: Date) =>
        new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Europe/Madrid',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(d);
      const closed = await this.dataSource.getRepository(InvoiceReport).find({
        where: {
          storeId: order.storeId,
          status: In([
            InvoiceReportStatus.READY,
            InvoiceReportStatus.REGISTERED,
          ]),
        },
      });
      const days = [day(order.finishedAt!), day(finishedAt)];
      const hit = closed.find((r) =>
        r.month.startsWith('O-') ? false : days.some((d) => covers(r.month, d)),
      );
      if (hit || (await this.invoicedIn(id))) {
        throw new ConflictException(
          `Esta orden entra en una factura (${hit?.month ?? 'ya cerrada'}) que ya está lista para Odoo: vuelve esa factura a revisión para cambiar la fecha de fin.`,
        );
      }
    }
    await this.dataSource.transaction(async (m) => {
      await m.getRepository(ServiceOrder).update(id, {
        ...(finishedAt ? { finishedAt } : {}),
        ...(deliveredAt ? { deliveredAt } : {}),
      });
      const note = [
        finishedAt &&
          `Fin: ${madridDateTime(order.finishedAt!)} → ${madridDateTime(finishedAt)}`,
        deliveredAt &&
          `Entrega: ${madridDateTime(order.deliveredAt!)} → ${madridDateTime(deliveredAt)}`,
      ]
        .filter(Boolean)
        .join(' · ');
      await m.getRepository(ServiceHistory).save(
        m.getRepository(ServiceHistory).create({
          serviceOrderId: id,
          performedBy: { id: actor.id } as User,
          action: 'fechas_trabajo',
          description: `Fechas corregidas. ${note}`,
        }),
      );
    });
    return this.findOne(id);
  }

  /**
   * The commission of a partner store's order (owner only): the store's,
   * the order's own if it has one, and what it comes to. Before it is
   * finished the amount is what it would be with the price now.
   */
  async commission(id: string, actor: AuthUser): Promise<OrderCommissionView> {
    const order = await this.findOne(id, actor);
    const store = await this.dataSource
      .getRepository(Store)
      .findOneOrFail({ where: { id: order.storeId } });
    const rule = commissionRule(store, order);
    const b2b = isB2b(order);
    const frozen = b2b
      ? !!order.finishedAt && order.kemovaAmount != null
      : !!order.finishedAt && !!order.commissionType;
    return {
      partner: !store.isMain,
      pricingModel: order.pricingModel,
      kemovaAmount: b2b ? (order.kemovaAmount ?? null) : null,
      // The store's rule for this order's price: its low one under the threshold.
      store: commissionRule(store, { totalPrice: order.totalPrice }),
      override: order.commissionOverrideType
        ? {
            type: order.commissionOverrideType,
            value: order.commissionOverrideValue!,
          }
        : null,
      applied: frozen
        ? { type: order.commissionType!, value: order.commissionValue! }
        : rule,
      amount: frozen
        ? (order.commissionAmount ?? null)
        : rule
          ? commissionFor(store, order).commissionAmount
          : null,
      frozen,
      locked: await this.commissionLocked(order),
    };
  }

  /**
   * Gives a partner store's order its own commission, or back the store's
   * (owner only). A finished order recounts what the store earns, unless the
   * month's invoice is already closed for Odoo.
   */
  async setCommission(
    id: string,
    dto: OrderCommissionDto,
    actor: AuthUser,
  ): Promise<OrderCommissionView> {
    const order = await this.findOne(id, actor);
    const store = await this.dataSource
      .getRepository(Store)
      .findOneOrFail({ where: { id: order.storeId } });
    if (store.isMain) {
      throw new BadRequestException(
        'Las órdenes del taller no llevan comisión',
      );
    }
    if (isB2b(order)) {
      throw new BadRequestException(
        'Esta orden es B2B: Kemova la factura a los precios B2B de sus líneas, no con comisión.',
      );
    }
    const type = dto.type ?? null;
    const value = type === null ? null : Number(dto.value ?? 0);
    if (type === CommissionType.PERCENT && value! > 100) {
      throw new BadRequestException('El porcentaje va de 0 a 100');
    }
    const locked = await this.commissionLocked(order);
    if (locked) throw new ConflictException(locked);
    const before = commissionRule(store, order);
    const next = {
      commissionOverrideType: type,
      commissionOverrideValue: value === null ? null : value.toFixed(2),
    };
    const after = commissionRule(store, next);
    await this.dataSource.transaction(async (m) => {
      await m.getRepository(ServiceOrder).update(id, {
        ...next,
        // Finished: the frozen commission follows the new rule.
        ...(order.finishedAt
          ? commissionFor(store, { ...order, ...next })
          : {}),
      });
      await m.getRepository(ServiceHistory).save(
        m.getRepository(ServiceHistory).create({
          serviceOrderId: id,
          performedBy: { id: actor.id } as User,
          action: 'comision',
          description: `Comisión de la tienda: ${ruleText(before)} → ${ruleText(after)}${type === null ? ' (la de la tienda)' : ''}`,
        }),
      );
    });
    return this.commission(id, actor);
  }

  /**
   * Gives one line of a B2B order its B2B price, or takes it away (owner
   * only). A finished order counts again what Kemova invoices, unless the
   * month's invoice is already closed for Odoo.
   */
  async setLineB2b(
    id: string,
    lineId: string,
    dto: OrderLineB2bDto,
    actor: AuthUser,
  ): Promise<ServiceOrder> {
    const order = await this.findOne(id, actor);
    if (!isB2b(order)) {
      throw new BadRequestException(
        'Solo las órdenes B2B llevan precio B2B en sus líneas',
      );
    }
    const line = (order.lines ?? []).find((l) => l.id === lineId);
    if (!line || line.kind !== OrderLineKind.SERVICE) {
      throw new NotFoundException('Línea no encontrada');
    }
    const locked = await this.commissionLocked(order);
    if (locked) throw new ConflictException(locked);
    const price =
      dto.b2bUnitPrice === null ? null : dto.b2bUnitPrice.toFixed(2);
    await this.dataSource.transaction(async (m) => {
      await m.getRepository(OrderLine).update(lineId, { b2bUnitPrice: price });
      if (order.finishedAt) await this.freezeB2b(m, order);
      await m.getRepository(ServiceHistory).save(
        m.getRepository(ServiceHistory).create({
          serviceOrderId: id,
          performedBy: { id: actor.id } as User,
          action: 'comision',
          description: `Precio B2B de «${line.description}»: ${
            line.b2bUnitPrice === null
              ? 'sin precio'
              : eur(Math.round(Number(line.b2bUnitPrice) * 100))
          } → ${price === null ? 'sin precio (comisión de respaldo)' : eur(Math.round(Number(price) * 100))} sin IVA`,
        }),
      );
    });
    return this.findOne(id, actor);
  }

  /**
   * Leaves a partner store's order out of the accounts, or counts it again
   * (owner only). Not once its month's invoice is closed for Odoo.
   */
  async setInternalUse(
    id: string,
    internalUse: boolean,
    actor: AuthUser,
  ): Promise<{ id: string; internalUse: boolean }> {
    const order = await this.findOne(id, actor);
    const store = await this.dataSource
      .getRepository(Store)
      .findOneOrFail({ where: { id: order.storeId } });
    if (store.isMain) {
      throw new BadRequestException(
        'Las órdenes del taller ya son propias: solo se marcan las de las tiendas',
      );
    }
    if (order.internalUse === internalUse) return { id, internalUse };
    const locked = await this.commissionLocked(order);
    if (locked) {
      throw new ConflictException(
        locked.replace('cambiar la comisión', 'cambiar esta marca'),
      );
    }
    await this.dataSource.transaction(async (m) => {
      await m.getRepository(ServiceOrder).update(id, { internalUse });
      await m.getRepository(ServiceHistory).save(
        m.getRepository(ServiceHistory).create({
          serviceOrderId: id,
          performedBy: { id: actor.id } as User,
          action: 'cuentas',
          description: internalUse
            ? 'Orden interna de la tienda: fuera de la factura, la comisión y las cuentas'
            : 'Orden de nuevo dentro de las cuentas',
        }),
      );
    });
    return { id, internalUse };
  }

  /**
   * The closed invoice (ready for Odoo or registered) this order is billed
   * in, or null: its frozen lines name it and did not leave it out.
   */
  private async invoicedIn(
    orderId: string,
  ): Promise<{ month: string; status: string } | null> {
    const [row] = await this.dataSource.query<
      { month: string; status: string }[]
    >(
      `SELECT r.month, r.status FROM invoice_reports r,
              jsonb_array_elements(r.lines) l
        WHERE r.status <> 'review' AND r.lines IS NOT NULL
          AND l->>'orderId' = $1
          AND coalesce(l->'excluded', 'null'::jsonb) = 'null'::jsonb
        LIMIT 1`,
      [orderId],
    );
    return row ?? null;
  }

  /** Whether the store is the workshop's own, whose staff set every status. */
  private async isMainStore(storeId: string): Promise<boolean> {
    return this.dataSource
      .getRepository(Store)
      .exists({ where: { id: storeId, isMain: true } });
  }

  /** Why a finished order's commission can no longer change, or null. */
  private async commissionLocked(order: ServiceOrder): Promise<string | null> {
    if (!order.finishedAt) return null;
    const month = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid',
      year: 'numeric',
      month: '2-digit',
    }).format(order.finishedAt);
    const closed = await this.dataSource.getRepository(InvoiceReport).exists({
      where: {
        storeId: order.storeId,
        month,
        status: In([InvoiceReportStatus.READY, InvoiceReportStatus.REGISTERED]),
      },
    });
    return closed
      ? 'La factura de ese mes ya está cerrada para Odoo: vuelve a ponerla en revisión para cambiar la comisión'
      : null;
  }

  /**
   * A partner store's device changing hands at the counter, without a
   * shipment (administrator only): received at the workshop, or handed back
   * to the store ready to deliver.
   */
  async handover(
    id: string,
    to: Handover,
    actor: AuthUser,
  ): Promise<ServiceOrder> {
    const order = await this.findOne(id, actor);
    const move = handoverMove(order.location, order.status, to);
    if ('problem' in move) throw new BadRequestException(move.problem);
    await this.dataSource.transaction(async (m) => {
      await m.getRepository(ServiceOrder).update(id, {
        location: move.location,
        workshopStatus:
          to === 'workshop' ? WorkshopStatus.RECEIVED : WorkshopStatus.RETURNED,
      });
      await m.getRepository(ServiceHistory).save(
        m.getRepository(ServiceHistory).create({
          serviceOrderId: id,
          performedBy: { id: actor.id } as User,
          action: 'entrega_en_mano',
          description:
            to === 'workshop'
              ? 'Recibido en el taller (entregado en mano)'
              : 'Devuelto a la tienda (entregado en mano)',
        }),
      );
    });
    return this.findOne(id);
  }

  /**
   * The workshop's own status of a partner store's order (administrator
   * only). The order status, the store's, does not change.
   */
  async setWorkshopStatus(
    id: string,
    status: WorkshopStatus,
    actor: AuthUser,
  ): Promise<ServiceOrder> {
    const order = await this.findOne(id, actor);
    const problem = workshopStatusProblem(order.location);
    if (problem) throw new BadRequestException(problem);
    if (order.workshopStatus !== status) {
      await this.dataSource.transaction(async (m) => {
        await m
          .getRepository(ServiceOrder)
          .update(id, { workshopStatus: status });
        await m.getRepository(ServiceHistory).save(
          m.getRepository(ServiceHistory).create({
            serviceOrderId: id,
            performedBy: { id: actor.id } as User,
            action: 'estado_taller',
            description: `Taller: «${WORKSHOP_STATUS_LABEL[status]}»`,
          }),
        );
      });
    }
    return this.findOne(id);
  }

  /** Soft delete: the order and its history stay in the database. */
  /**
   * Design R3 B4: one status for several orders. Each goes through `update`,
   * so store scope, history and the transition rules are the same as one by
   * one; one that cannot move is reported and the others still change.
   */
  async bulkStatus(
    dto: BulkStatusDto,
    actor: AuthUser,
  ): Promise<BulkStatusResult> {
    const result: BulkStatusResult = { changed: [], unchanged: [], failed: [] };
    for (const id of dto.ids) {
      let code: string | null = null;
      try {
        const order = await this.findOne(id, actor);
        code = order.code;
        if (order.status === dto.status) {
          result.unchanged.push({ id, code });
          continue;
        }
        const problem = bulkProblem(order.status, dto.status);
        if (problem) {
          result.failed.push({ id, code, reason: problem });
          continue;
        }
        await this.update(id, { status: dto.status }, actor, undefined, true);
        result.changed.push({ id, code });
      } catch (e) {
        result.failed.push({
          id,
          code,
          reason:
            e instanceof HttpException
              ? e.message
              : 'No se ha podido cambiar el estado',
        });
      }
    }
    return result;
  }

  /**
   * Sends the order to the trash (restorable from Papelera). Daniel,
   * 2026-12-06: not while it keeps money taken, so the till never shows
   * money of an order nobody can see, nor once a partner invoice froze it.
   */
  async remove(id: string, actorUserId: string): Promise<void> {
    await this.findOne(id);
    const [{ paid }] = await this.dataSource.query<{ paid: string }[]>(
      `SELECT coalesce(sum(CASE WHEN kind = 'refund' THEN -amount ELSE amount END), 0)::text AS paid
         FROM order_payments WHERE "orderId" = $1`,
      [id],
    );
    if (Number(paid) > 0) {
      throw new BadRequestException(
        `Tiene ${Number(paid).toFixed(2).replace('.', ',')} € cobrados: devuélvelos antes de eliminarla, o cancélala`,
      );
    }
    const [report] = await this.dataSource.query<
      { month: string; status: string }[]
    >(
      `SELECT month, status FROM invoice_reports
        WHERE status <> 'review' AND lines @> jsonb_build_array(jsonb_build_object('orderId', $1::text))
        LIMIT 1`,
      [id],
    );
    if (report) {
      throw new BadRequestException(
        report.status === 'registered'
          ? `Ya está facturada en Odoo (factura de ${report.month}): no se puede eliminar`
          : `Está en la factura de ${report.month} de su tienda: reabre esa factura antes de eliminarla`,
      );
    }
    await this.serviceOrderRepository.softDelete(id);
    await this.audit.record({
      action: 'SERVICE_ORDER_DELETED',
      actorUserId,
      entityType: 'service_order',
      entityId: id,
    });
  }

  /**
   * Takes parts out of stock for an order, all or nothing.
   * Each decrement is a single atomic UPDATE (stock = stock - n), so two
   * technicians using the same part at once both count. Daniel, 2026-12-09
   * («Avisar y dejar»): a part not in stock yet does not stop the order; its
   * stock goes below zero until the purchase comes in.
   */
  async consumeParts(
    orderId: string,
    dto: ConsumePartsDto,
    actor: AuthUser,
  ): Promise<{ parts: UsedPart[] }> {
    return this.dataSource.transaction(async (manager) => {
      const order = await manager.getRepository(ServiceOrder).findOne({
        where: { id: orderId, deletedAt: IsNull(), ...orderScope(actor) },
      });
      if (!order)
        throw new NotFoundException('Orden de servicio no encontrada');
      return {
        parts: await this.takeParts(manager, orderId, dto.parts, actor),
      };
    });
  }

  /** The stock side of consumeParts, inside the caller's transaction. */
  private async takeParts(
    manager: EntityManager,
    orderId: string,
    parts: ConsumedPartDto[],
    actor: AuthUser,
  ): Promise<UsedPart[]> {
    const actorUserId = actor.id;
    const merged = new Map<string, number>();
    for (const p of parts) {
      merged.set(p.inventoryId, (merged.get(p.inventoryId) ?? 0) + p.quantity);
    }

    const result: UsedPart[] = [];
    // Stable order avoids deadlocks between concurrent requests.
    for (const [inventoryId, quantity] of [...merged.entries()].sort()) {
      const rows: { id: string; name: string; stock: number }[] = await manager
        .createQueryBuilder()
        .update(Inventory)
        .set({
          stock: () => `COALESCE("stock", 0) - ${Number(quantity)}`,
          updatedBy: actorUserId.slice(0, 50),
        })
        .where('id = :id', { id: inventoryId })
        .andWhere('"deletedAt" IS NULL')
        .returning(['id', 'name', 'stock'])
        .execute()
        .then((r) => r.raw);
      if (rows.length === 0) {
        throw new NotFoundException('Pieza de inventario no encontrada');
      }
      await recordStock(manager, {
        inventoryId,
        kind: StockMovementKind.ORDER,
        quantity: -quantity,
        stockAfter: Number(rows[0].stock),
        orderId,
        userId: actorUserId,
      });
      result.push({
        inventoryId,
        name: rows[0].name,
        quantity,
        stock: Number(rows[0].stock),
      });
    }

    await manager.getRepository(ServiceHistory).insert({
      serviceOrderId: orderId,
      performedBy: { id: actorUserId } as any,
      action: 'piezas_usadas',
      // Daniel, 2026-12-06: the history says plainly which part went in.
      description: `${result.length === 1 ? 'Repuesto utilizado' : 'Repuestos utilizados'}: ${result.map((p) => `${p.name} x${p.quantity}`).join(', ')}`,
      partsReplaced: result.map((p) => `${p.name} x${p.quantity}`).join(', '),
    });
    await this.audit.record(
      {
        action: 'SERVICE_ORDER_PARTS_CONSUMED',
        actorUserId,
        entityType: 'service_order',
        entityId: orderId,
        metadata: {
          parts: result.map(({ inventoryId, quantity }) => ({
            inventoryId,
            quantity,
          })),
        },
      },
      manager,
    );
    return result;
  }
}
