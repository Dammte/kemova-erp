import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { AuthUser } from '../auth/auth.types';
import { lockQuoteToAccept, markQuoteAccepted } from '../quotes/accept-quote';
import { ClientsService } from '../clients/clients.service';
import { DevicesService } from '../devices/devices.service';
import { CreateIntakeDto } from './dto/create-intake.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { ServiceOrder } from './entities/service-order.entity';
import { ServiceOrderService } from './service-order.service';

/**
 * Creates client (if new), device (if new) and order atomically for the
 * one-screen intake. Reuses the regular create logic of each service, so
 * validation, name normalization and PIN encryption are the same as in the
 * step-by-step wizard, which keeps working unchanged. Coming from a quote,
 * the quote is accepted in the same transaction.
 */
@Injectable()
export class IntakeService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly clients: ClientsService,
    private readonly devices: DevicesService,
    private readonly orders: ServiceOrderService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(dto: CreateIntakeDto, actor: AuthUser): Promise<ServiceOrder> {
    const actorUserId = actor.id;
    const orderId = await this.dataSource.transaction(async (manager) => {
      const quote = dto.quoteId
        ? await lockQuoteToAccept(manager, dto.quoteId, actor)
        : null;
      const clientId =
        dto.clientId ??
        (await this.clients.create(dto.client!, actor, manager)).id;
      const deviceId =
        dto.deviceId ??
        (
          await this.devices.create(
            { ...dto.device!, clientId },
            actorUserId,
            manager,
          )
        ).id;
      const order = await this.orders.create(
        { ...dto.order, clientId, deviceId },
        {
          // The order belongs to the store that gave the quote.
          storeId:
            quote?.storeId ?? (await this.orders.storeIdFor(actor, manager)),
          actor,
        },
        manager,
      );
      if (quote) await markQuoteAccepted(manager, quote.id, order.id);
      return order.id;
    });
    const order = await this.orders.findOne(orderId);
    await this.warnShortStock(order, dto.order.lines);
    return order;
  }

  /**
   * Daniel, 2026-12-15: a new order whose service needs a part the inventory
   * does not have enough of leaves a reminder in the owner's bell: what to
   * order from the supplier, and for which order.
   */
  private async warnShortStock(
    order: ServiceOrder,
    lines: { serviceId?: string }[] | undefined,
  ): Promise<void> {
    try {
      const needed = new Map<string, number>();
      for (const l of lines ?? [])
        if (l.serviceId)
          needed.set(l.serviceId, (needed.get(l.serviceId) ?? 0) + 1);
      if (needed.size === 0) return;
      const rows: { id: string; name: string; part: string; stock: number }[] =
        await this.dataSource.query(
          `SELECT s.id, s.name, i.name AS part, coalesce(i.stock, 0)::int AS stock
             FROM services s
             JOIN inventory i ON i.id = s."inventoryId" AND i."deletedAt" IS NULL
            WHERE s.id = ANY($1::uuid[])`,
          [[...needed.keys()]],
        );
      for (const r of rows) {
        const need = needed.get(r.id) ?? 1;
        if (r.stock >= need) continue;
        await this.notifications.add({
          kind: 'stock_short',
          title: `Pedir al proveedor: ${r.part}`,
          body: `${order.code}: «${r.name}» necesita ${need} y en stock hay ${Math.max(0, r.stock)}.`,
          orderId: order.id,
          dedupeKey: `stock:${order.id}:${r.id}`,
        });
      }
    } catch {
      // A reminder must never undo the order that was just created.
    }
  }
}
