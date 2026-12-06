import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { StockMovementKind } from '../../inventory/entities/stock-movement.entity';
import { recordStock } from '../../inventory/inventory.service';
import { Supplier } from '../entities/supplier.entity';
import {
  SupplierReturn,
  SupplierReturnLine,
} from '../entities/supplier-return.entity';
import type {
  AddSupplierReturnLineDto,
  CreditSupplierReturnDto,
  ListSupplierReturnsDto,
  SupplierReturnLineDto,
  UpdateSupplierReturnDto,
} from '../dto/supplier-return.dto';

/** Days sent without a credit note after which a return is flagged. */
export const RETURN_OVERDUE_DAYS = 30;

const cents = (v: string | number | null | undefined) =>
  Math.round(Number(v ?? 0) * 100);
const eur = (c: number) => (c / 100).toFixed(2);

/** A return as the list shows it. */
export interface SupplierReturnRow {
  id: string;
  code: string;
  supplierId: string;
  supplier: string;
  status: SupplierReturn['status'];
  note: string | null;
  trackingRef: string | null;
  createdAt: Date;
  sentAt: Date | null;
  lines: number;
  units: number;
  /** What the parts are worth at their cost, before VAT. */
  expected: string;
  creditAmount: string | null;
  creditRef: string | null;
  creditedOn: string | null;
  /** Expected minus credited; positive is money lost. Null until credited. */
  difference: string | null;
  /** Sent and still without a credit note after RETURN_OVERDUE_DAYS. */
  overdue: boolean;
}

export interface SupplierReturnDetail extends SupplierReturnRow {
  sentBy: string | null;
  createdBy: string | null;
  items: (SupplierReturnLine & {
    /** The part's stock now; null if the part was deleted. */
    stock: number | null;
  })[];
}

/** Per supplier: what it still owes and what was lost. */
export interface SupplierReturnBalance {
  supplierId: string;
  supplier: string;
  /** Sent, not credited yet: expected value. */
  pending: string;
  pendingReturns: number;
  overdueReturns: number;
  /** Credited for less than the parts were worth. */
  lost: string;
}

/**
 * Daniel, 2026-12-06: Proveedores › Devoluciones. A draft collects the parts
 * to send back; sending it takes them out of stock in one transaction; the
 * credit note closes it and shows any difference, so a loss is visible.
 */
@Injectable()
export class SupplierReturnsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly audit: AuditService,
  ) {}

  static code(n: number): string {
    return `DV-${String(n).padStart(4, '0')}`;
  }

  async list(dto: ListSupplierReturnsDto): Promise<{
    items: SupplierReturnRow[];
    balances: SupplierReturnBalance[];
  }> {
    const where: Record<string, unknown> = {};
    if (dto.supplierId) where.supplierId = dto.supplierId;
    if (dto.status) where.status = dto.status;
    const returns = await this.db.getRepository(SupplierReturn).find({
      where,
      relations: ['supplier', 'lines'],
      order: { number: 'DESC' },
      take: 500,
    });
    const items = returns.map((r) => this.row(r));

    const all = await this.db.getRepository(SupplierReturn).find({
      where: { status: In(['sent', 'credited']) },
      relations: ['supplier', 'lines'],
    });
    const bySupplier = new Map<
      string,
      SupplierReturnBalance & { p: number; l: number }
    >();
    for (const r of all.map((x) => this.row(x))) {
      const b = bySupplier.get(r.supplierId) ?? {
        supplierId: r.supplierId,
        supplier: r.supplier,
        pending: '0.00',
        pendingReturns: 0,
        overdueReturns: 0,
        lost: '0.00',
        p: 0,
        l: 0,
      };
      if (r.status === 'sent') {
        b.p += cents(r.expected);
        b.pendingReturns += 1;
        if (r.overdue) b.overdueReturns += 1;
      } else if (cents(r.difference) > 0) {
        b.l += cents(r.difference);
      }
      bySupplier.set(r.supplierId, b);
    }
    const balances = [...bySupplier.values()]
      .map(({ p, l, ...b }) => ({ ...b, pending: eur(p), lost: eur(l) }))
      .sort((a, b) => a.supplier.localeCompare(b.supplier, 'es'));
    return { items, balances };
  }

  async findOne(id: string): Promise<SupplierReturnDetail> {
    const r = await this.db.getRepository(SupplierReturn).findOne({
      where: { id },
      relations: ['supplier', 'lines', 'sentBy', 'createdBy'],
      order: { lines: { createdAt: 'ASC' } },
    });
    if (!r) throw new NotFoundException('Devolución no encontrada');
    const ids = (r.lines ?? [])
      .map((l) => l.inventoryId)
      .filter((v): v is string => !!v);
    const parts = ids.length
      ? await this.db
          .getRepository(Inventory)
          .find({ where: { id: In(ids), deletedAt: IsNull() } })
      : [];
    const stock = new Map(parts.map((p) => [p.id, p.stock ?? 0]));
    return {
      ...this.row(r),
      sentBy: r.sentBy?.fullName ?? null,
      createdBy: r.createdBy?.fullName ?? null,
      items: (r.lines ?? []).map((l) => {
        const line = { ...l, stock: null as number | null };
        delete line.supplierReturn;
        line.stock =
          l.inventoryId && stock.has(l.inventoryId)
            ? stock.get(l.inventoryId)!
            : null;
        return line;
      }),
    };
  }

  /** The supplier's open draft, or a new one. */
  async create(
    supplierId: string,
    note: string | null | undefined,
    actorId: string,
  ): Promise<SupplierReturnDetail> {
    const supplier = await this.db
      .getRepository(Supplier)
      .findOne({ where: { id: supplierId } });
    if (!supplier) throw new NotFoundException('Proveedor no encontrado');
    const open = await this.db.getRepository(SupplierReturn).findOne({
      where: { supplierId, status: 'draft' },
      order: { number: 'DESC' },
    });
    if (open) return this.findOne(open.id);
    const saved = await this.db.getRepository(SupplierReturn).save({
      supplierId,
      status: 'draft',
      note: note ?? null,
      createdById: actorId,
    });
    return this.findOne(saved.id);
  }

  async update(
    id: string,
    dto: UpdateSupplierReturnDto,
  ): Promise<SupplierReturnDetail> {
    const r = await this.get(id);
    if (r.status === 'credited' && dto.trackingRef !== undefined) {
      // Harmless, but a closed record should not move under the credit note.
      throw new ConflictException('La devolución ya está abonada');
    }
    const changes: Partial<SupplierReturn> = {};
    if (dto.note !== undefined) changes.note = dto.note;
    if (dto.trackingRef !== undefined) changes.trackingRef = dto.trackingRef;
    if (Object.keys(changes).length)
      await this.db.getRepository(SupplierReturn).update(id, changes);
    return this.findOne(id);
  }

  /** Throws away a draft; a sent return is reopened instead. */
  async removeDraft(id: string): Promise<void> {
    const r = await this.get(id);
    this.mustBeDraft(r);
    await this.db.getRepository(SupplierReturn).delete(id);
  }

  async addLine(
    id: string,
    dto: AddSupplierReturnLineDto,
  ): Promise<SupplierReturnDetail> {
    const r = await this.get(id);
    this.mustBeDraft(r);
    const part = await this.db
      .getRepository(Inventory)
      .findOne({ where: { id: dto.inventoryId, deletedAt: IsNull() } });
    if (!part) throw new NotFoundException('Repuesto no encontrado');
    const reason = dto.reason ?? 'unused';
    const fromStock = dto.fromStock ?? true;
    const repo = this.db.getRepository(SupplierReturnLine);
    // The same part for the same reason adds up on one line.
    const same = await repo.findOne({
      where: { returnId: id, inventoryId: part.id, reason, fromStock },
    });
    if (same) {
      await repo.update(same.id, {
        quantity: same.quantity + (dto.quantity ?? 1),
      });
    } else {
      await repo.insert({
        returnId: id,
        inventoryId: part.id,
        sku: part.sku,
        name: part.name.slice(0, 100),
        quantity: dto.quantity ?? 1,
        unitCost: String(
          dto.unitCost ?? Number(part.costPrice ?? part.supplierCost ?? 0),
        ),
        reason,
        fromStock,
        orderRef: dto.orderRef ?? null,
        note: dto.note ?? null,
      });
    }
    return this.findOne(id);
  }

  async updateLine(
    id: string,
    lineId: string,
    dto: SupplierReturnLineDto,
  ): Promise<SupplierReturnDetail> {
    const r = await this.get(id);
    this.mustBeDraft(r);
    const repo = this.db.getRepository(SupplierReturnLine);
    const line = await repo.findOne({ where: { id: lineId, returnId: id } });
    if (!line) throw new NotFoundException('Línea no encontrada');
    const changes: Partial<SupplierReturnLine> = {};
    if (dto.quantity !== undefined) changes.quantity = dto.quantity;
    if (dto.reason !== undefined) changes.reason = dto.reason;
    if (dto.unitCost !== undefined) changes.unitCost = String(dto.unitCost);
    if (dto.fromStock !== undefined) changes.fromStock = dto.fromStock;
    if (dto.orderRef !== undefined) changes.orderRef = dto.orderRef;
    if (dto.note !== undefined) changes.note = dto.note;
    if (Object.keys(changes).length) await repo.update(lineId, changes);
    return this.findOne(id);
  }

  async removeLine(id: string, lineId: string): Promise<SupplierReturnDetail> {
    const r = await this.get(id);
    this.mustBeDraft(r);
    const res = await this.db
      .getRepository(SupplierReturnLine)
      .delete({ id: lineId, returnId: id });
    if (!res.affected) throw new NotFoundException('Línea no encontrada');
    return this.findOne(id);
  }

  /**
   * «Cerrar y enviar»: the parts in stock leave it, all or none, and the lines
   * can no longer change.
   */
  async send(
    id: string,
    trackingRef: string | null | undefined,
    actorId: string,
  ): Promise<SupplierReturnDetail> {
    await this.db.transaction(async (m) => {
      const r = await this.lock(m, id);
      this.mustBeDraft(r);
      const lines = await m
        .getRepository(SupplierReturnLine)
        .find({ where: { returnId: id } });
      if (!lines.length)
        throw new BadRequestException('Añade al menos un repuesto');
      const code = SupplierReturnsService.code(r.number);
      await this.moveStock(m, lines, -1, `Devolución ${code}`, actorId);
      await m.getRepository(SupplierReturn).update(id, {
        status: 'sent',
        sentAt: new Date(),
        sentById: actorId,
        ...(trackingRef !== undefined ? { trackingRef } : {}),
      });
      await this.audit.record(
        {
          action: 'SUPPLIER_RETURN_SENT',
          actorUserId: actorId,
          entityType: 'supplier_return',
          entityId: id,
          metadata: {
            code,
            lines: lines.length,
            units: lines.reduce((s, l) => s + l.quantity, 0),
          },
        },
        m,
      );
    });
    return this.findOne(id);
  }

  /** Back to draft, while no credit note is recorded; the parts go back to stock. */
  async reopen(id: string, actorId: string): Promise<SupplierReturnDetail> {
    await this.db.transaction(async (m) => {
      const r = await this.lock(m, id);
      if (r.status === 'credited')
        throw new ConflictException(
          'Ya tiene abono: quítalo antes de reabrir la devolución',
        );
      if (r.status !== 'sent')
        throw new ConflictException('La devolución no está enviada');
      const lines = await m
        .getRepository(SupplierReturnLine)
        .find({ where: { returnId: id } });
      const code = SupplierReturnsService.code(r.number);
      await this.moveStock(
        m,
        lines,
        1,
        `Devolución ${code} reabierta`,
        actorId,
      );
      await m
        .getRepository(SupplierReturn)
        .update(id, { status: 'draft', sentAt: null, sentById: null });
      await this.audit.record(
        {
          action: 'SUPPLIER_RETURN_REOPENED',
          actorUserId: actorId,
          entityType: 'supplier_return',
          entityId: id,
          metadata: { code },
        },
        m,
      );
    });
    return this.findOne(id);
  }

  /** Records the supplier's credit note, or takes it off (amount null). */
  async credit(
    id: string,
    dto: CreditSupplierReturnDto,
    actorId: string,
  ): Promise<SupplierReturnDetail> {
    await this.db.transaction(async (m) => {
      const r = await this.lock(m, id);
      if (r.status === 'draft')
        throw new ConflictException(
          'Primero cierra y envía la devolución; el abono llega después',
        );
      const changes: Partial<SupplierReturn> =
        dto.amount === null
          ? {
              status: 'sent',
              creditAmount: null,
              creditRef: null,
              creditedOn: null,
            }
          : {
              status: 'credited',
              creditAmount: dto.amount.toFixed(2),
              creditRef: dto.ref ?? null,
              creditedOn: dto.date ?? new Date().toISOString().slice(0, 10),
            };
      await m.getRepository(SupplierReturn).update(id, changes);
      await this.audit.record(
        {
          action: 'SUPPLIER_RETURN_CREDITED',
          actorUserId: actorId,
          entityType: 'supplier_return',
          entityId: id,
          metadata: {
            code: SupplierReturnsService.code(r.number),
            from: r.creditAmount,
            to: changes.creditAmount,
            ref: changes.creditRef,
          },
        },
        m,
      );
    });
    return this.findOne(id);
  }

  // ─── helpers ──────────────────────────────────────────────────────────────

  private async get(id: string): Promise<SupplierReturn> {
    const r = await this.db
      .getRepository(SupplierReturn)
      .findOne({ where: { id } });
    if (!r) throw new NotFoundException('Devolución no encontrada');
    return r;
  }

  private async lock(m: EntityManager, id: string): Promise<SupplierReturn> {
    const r = await m.getRepository(SupplierReturn).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!r) throw new NotFoundException('Devolución no encontrada');
    return r;
  }

  private mustBeDraft(r: SupplierReturn): void {
    if (r.status !== 'draft')
      throw new ConflictException(
        `La devolución ${SupplierReturnsService.code(r.number)} ya está cerrada: reábrela para cambiarla`,
      );
  }

  /**
   * Out of stock (sign -1) or back in (+1), only the lines taken from stock.
   * Every part is locked and checked before any is changed.
   */
  private async moveStock(
    m: EntityManager,
    lines: SupplierReturnLine[],
    sign: 1 | -1,
    note: string,
    actorId: string,
  ): Promise<void> {
    const units = new Map<string, number>();
    for (const l of lines) {
      if (!l.fromStock) continue;
      if (!l.inventoryId)
        throw new BadRequestException(
          `«${l.name}» ya no está en el inventario: márcala como fuera de stock o quítala`,
        );
      units.set(l.inventoryId, (units.get(l.inventoryId) ?? 0) + l.quantity);
    }
    if (!units.size) return;
    const repo = m.getRepository(Inventory);
    const parts = await repo.find({
      where: { id: In([...units.keys()]) },
      lock: { mode: 'pessimistic_write' },
      order: { id: 'ASC' },
      withDeleted: true,
    });
    const byId = new Map(parts.map((p) => [p.id, p]));
    const short: string[] = [];
    for (const [partId, qty] of units) {
      const part = byId.get(partId);
      if (!part || (sign < 0 && part.deletedAt))
        throw new BadRequestException(
          `Un repuesto de la devolución ya no está en el inventario`,
        );
      if (sign < 0 && (part.stock ?? 0) < qty)
        short.push(`${part.name}: hay ${part.stock ?? 0}, devuelves ${qty}`);
    }
    if (short.length)
      throw new BadRequestException(
        `No hay stock suficiente. ${short.join('; ')}`,
      );
    for (const [partId, qty] of units) {
      const part = byId.get(partId)!;
      const stock = (part.stock ?? 0) + sign * qty;
      await repo.update(partId, { stock, updatedBy: actorId.slice(0, 50) });
      await recordStock(m, {
        inventoryId: partId,
        kind: StockMovementKind.RETURN,
        quantity: sign * qty,
        stockAfter: stock,
        note,
        userId: actorId,
      });
    }
  }

  private row(r: SupplierReturn): SupplierReturnRow {
    const lines = r.lines ?? [];
    const expected = lines.reduce(
      (s, l) => s + Math.round(Number(l.unitCost) * l.quantity * 100),
      0,
    );
    const days = r.sentAt ? (Date.now() - r.sentAt.getTime()) / 86_400_000 : 0;
    return {
      id: r.id,
      code: SupplierReturnsService.code(r.number),
      supplierId: r.supplierId,
      supplier: r.supplier?.name ?? '',
      status: r.status,
      note: r.note,
      trackingRef: r.trackingRef,
      createdAt: r.createdAt,
      sentAt: r.sentAt,
      lines: lines.length,
      units: lines.reduce((s, l) => s + l.quantity, 0),
      expected: eur(expected),
      creditAmount: r.creditAmount === null ? null : eur(cents(r.creditAmount)),
      creditRef: r.creditRef,
      creditedOn: r.creditedOn,
      difference:
        r.creditAmount === null ? null : eur(expected - cents(r.creditAmount)),
      overdue: r.status === 'sent' && days >= RETURN_OVERDUE_DAYS,
    };
  }
}
