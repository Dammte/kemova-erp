import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { EntityManager, FindOperator, In, IsNull } from 'typeorm';
import type { AuthUser } from '../auth/auth.types';
import { Client } from '../clients/entities/client.entity';
import { Device } from '../devices/entities/device.entity';
import { ServiceOrder } from '../service-order/entities/service-order.entity';
import { UserRole } from '../users/entities/user.entity';

/**
 * The store whose data the actor is limited to: a store account's own store,
 * or null for the workshop admins, who see every store.
 */
export function scopedStoreId(actor: AuthUser): string | null {
  if (actor.role === UserRole.SUPER_ADMIN) return null;
  if (!actor.storeId) {
    throw new ForbiddenException('Tu cuenta no tiene una tienda asignada');
  }
  return actor.storeId;
}

/**
 * How far an order operation reaches for a store account:
 * - `own`: its own store only (cash, payments, commissions, quotes…);
 * - `read`: also the stores the administrator granted it;
 * - `write`: also the granted stores whose grant allows editing.
 * The workshop admins reach every store whatever the access.
 */
export type OrderAccess = 'own' | 'read' | 'write';

/** The stores whose orders the actor reaches; null = every store. */
export function orderStoreIds(
  actor: AuthUser,
  access: OrderAccess = 'own',
): string[] | null {
  const own = scopedStoreId(actor);
  if (own === null) return null;
  if (access === 'own') return [own];
  const granted = (actor.grants ?? [])
    .filter((g) => access === 'read' || g.canEdit)
    .map((g) => g.storeId);
  return [own, ...granted];
}

/** `where` fragment that limits order queries to what the actor may reach. */
export function orderScope(
  actor: AuthUser,
  access: OrderAccess = 'own',
): { storeId?: string | FindOperator<string> } {
  const ids = orderStoreIds(actor, access);
  if (ids === null) return {};
  return ids.length === 1 ? { storeId: ids[0] } : { storeId: In(ids) };
}

/**
 * Throws 404 unless the order exists, is not deleted and the actor may see it.
 * Another store's order answers 404, not 403, so its existence is not revealed.
 * For `write`, an order the actor may only see answers 403 with the reason.
 */
export async function assertOrderVisible(
  m: EntityManager,
  orderId: string,
  actor: AuthUser,
  access: OrderAccess = 'own',
): Promise<void> {
  const order = await m.getRepository(ServiceOrder).findOne({
    where: {
      id: orderId,
      deletedAt: IsNull(),
      ...orderScope(actor, access === 'write' ? 'read' : access),
    },
    select: { id: true, storeId: true },
  });
  if (!order) throw new NotFoundException('Orden de servicio no encontrada');
  if (access === 'write') assertOrderWritable(order.storeId, actor);
}

/** 403 when the order's store was granted to the actor to see, not to edit. */
export function assertOrderWritable(storeId: string, actor: AuthUser): void {
  const ids = orderStoreIds(actor, 'write');
  if (ids !== null && !ids.includes(storeId)) {
    throw new ForbiddenException(
      'Esta orden es de otra tienda y solo tienes permiso para verla.',
    );
  }
}

/**
 * SQL condition limiting `alias` (a client) to the ones a store sees: those it
 * registered and those with an order in the store. Binds :scopeStoreId.
 */
export function clientVisibleSql(alias: string): string {
  return `(${alias}."storeId" = :scopeStoreId OR EXISTS (
    SELECT 1 FROM service_orders so
     WHERE so."clientId" = ${alias}.id
       AND so."storeId" = :scopeStoreId
       AND so."deletedAt" IS NULL))`;
}

/**
 * Whether the actor may see the client (any existing client for the workshop
 * admins). With `read` or `write`, a client with an order in a granted store
 * counts too.
 */
export async function isClientVisible(
  m: EntityManager,
  clientId: string,
  actor: AuthUser,
  access: OrderAccess = 'own',
): Promise<boolean> {
  const storeId = scopedStoreId(actor);
  const qb = m
    .getRepository(Client)
    .createQueryBuilder('c')
    .where('c.id = :clientId', { clientId });
  if (storeId) qb.andWhere(clientVisibleSql('c'), { scopeStoreId: storeId });
  if (!storeId || (await qb.getExists())) return true;
  const granted = orderStoreIds(actor, access)!.filter((id) => id !== storeId);
  if (granted.length === 0) return false;
  return m.getRepository(ServiceOrder).exists({
    where: { clientId, deletedAt: IsNull(), storeId: In(granted) },
  });
}

/** Throws 404 unless the actor may see the client. */
export async function assertClientVisible(
  m: EntityManager,
  clientId: string,
  actor: AuthUser,
  access: OrderAccess = 'own',
): Promise<void> {
  if (!(await isClientVisible(m, clientId, actor, access))) {
    throw new NotFoundException('Cliente no encontrado');
  }
}

/** Throws 404 unless the device exists and its client is visible to the actor. */
export async function assertDeviceVisible(
  m: EntityManager,
  deviceId: string,
  actor: AuthUser,
  access: OrderAccess = 'own',
): Promise<void> {
  const device = await m
    .getRepository(Device)
    .findOne({ where: { id: deviceId }, select: { id: true, clientId: true } });
  const visible =
    device &&
    (scopedStoreId(actor) === null ||
      (device.clientId &&
        (await isClientVisible(m, device.clientId, actor, access))));
  if (!visible) throw new NotFoundException('Dispositivo no encontrado');
}
