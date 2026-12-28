import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { UserRole } from '../../users/entities/user.entity';
import type { AuthenticatedRequest } from '../../auth/auth.types';

/**
 * Fields that reveal Kemova's own costs and margins (fase 1.5, 2026-12-13).
 * Only SUPER_ADMIN may receive them, on any endpoint.
 *
 * The real protection is that the entities do not load them (`select: false`)
 * and that the owner's endpoints are restricted. This list is the safety net
 * behind it: if a future query or relation brings one of these names into a
 * response for anyone else, it is dropped before it leaves the server.
 */
export const OWNER_ONLY_KEYS: ReadonlySet<string> = new Set([
  // Rates (`margin` and `breakdown` are not here: the price list already
  // sends them as null to a store, and the screens read that null).
  'partCost',
  'partRef',
  'marketMin',
  'marketMax',
  'marketMedian',
  'marketEvidence',
  'marketCheckedAt',
  'partCostManual',
  'labourMinutes',
  // Pricing rule («Coste y margen»)
  'labourPerHour',
  'partMarkupPct',
  'minMarginPct',
  'fixedCostPerRepair',
  // Order history (legacy columns)
  'partsCost',
  'laborCost',
  // Inventory / supplier
  'costPrice',
  'supplierCost',
  'supplierCostAt',
  'supplierCostStatus',
  'supplierRef',
]);

const MAX_DEPTH = 24;

function isPlain(value: object): boolean {
  if (Array.isArray(value)) return true;
  if (value instanceof Date || Buffer.isBuffer(value)) return false;
  if (value instanceof Map || value instanceof Set) return false;
  // Streams and files (CSV, PDF…) are not JSON data.
  if (typeof (value as { pipe?: unknown }).pipe === 'function') return false;
  if (typeof (value as { getStream?: unknown }).getStream === 'function')
    return false;
  return true;
}

/**
 * The value without the owner-only keys, at any depth. It copies only what
 * changes, so a response with none of them is returned as it came.
 */
export function stripOwnerOnly(
  value: unknown,
  seen: WeakSet<object> = new WeakSet(),
  depth = 0,
): unknown {
  if (value === null || typeof value !== 'object' || depth > MAX_DEPTH) {
    return value;
  }
  if (!isPlain(value) || seen.has(value)) return value;
  seen.add(value);

  if (Array.isArray(value)) {
    let copy: unknown[] | null = null;
    value.forEach((item, i) => {
      const next = stripOwnerOnly(item, seen, depth + 1);
      if (next !== item) {
        copy ??= value.slice();
        copy[i] = next;
      }
    });
    return copy ?? value;
  }

  const source = value as Record<string, unknown>;
  const clone = () =>
    Object.assign(
      Object.create(Object.getPrototypeOf(source) as object | null),
      source,
    ) as Record<string, unknown>;
  let copy: Record<string, unknown> | null = null;
  for (const key of Object.keys(source)) {
    if (OWNER_ONLY_KEYS.has(key)) {
      copy ??= clone();
      delete copy[key];
      continue;
    }
    const next = stripOwnerOnly(source[key], seen, depth + 1);
    if (next !== source[key]) {
      copy ??= clone();
      copy[key] = next;
    }
  }
  return copy ?? value;
}

@Injectable()
export class OwnerOnlyFieldsInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    // No user (public routes, failed login…) is treated like a store.
    if (request.user?.role === UserRole.SUPER_ADMIN) return next.handle();
    return next.handle().pipe(map((body) => stripOwnerOnly(body)));
  }
}
