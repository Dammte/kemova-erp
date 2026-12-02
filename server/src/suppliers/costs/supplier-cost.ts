import type { SupplierCostStatus } from '../../inventory/entities/inventory.entity';
import { sameRef, type WebProduct } from '../web/web-reader';

/**
 * What the supplier's search says a reference costs. A reference can be on
 * several products (3D001 is the same glass for many models): their price
 * is taken only when they all agree.
 */
export function costFrom(
  products: WebProduct[],
  ref: string,
): { status: SupplierCostStatus; cost: string | null } {
  const exact = products.filter((p) => sameRef(p.ref, ref));
  if (exact.length === 0) return { status: 'NO_ENCONTRADA', cost: null };
  const prices = [
    ...new Set(exact.map((p) => p.price).filter((p) => p !== null)),
  ];
  if (prices.length === 0) return { status: 'SIN_PRECIO', cost: null };
  if (prices.length > 1) return { status: 'AMBIGUA', cost: null };
  return { status: 'OK', cost: prices[0] };
}

/** Milliseconds from `now` to the next `hour`:`minute`, local time. */
export function untilNext(now: Date, hour: number, minute: number): number {
  const next = new Date(now);
  next.setHours(hour, minute, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}
