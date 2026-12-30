import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { AuthUser } from '../auth/auth.types';
import { UserRole } from '../users/entities/user.entity';

/**
 * A B2B store may only use the rates the owner enabled for it (Daniel,
 * 2026-12-30). Hiding them in the list is not enough: this is the server's
 * check for a rate sent by id, whatever the screen did. The owner, and stores
 * on the commission model, are never limited. `keep` are rates already on the
 * order or quote, which stay even if they were hidden afterwards.
 */
export async function assertB2bRatesVisible(
  m: EntityManager,
  actor: AuthUser,
  ids: string[],
  keep: string[] = [],
): Promise<void> {
  if (actor.role === UserRole.SUPER_ADMIN || !actor.storeId) return;
  const asked = [...new Set(ids)].filter((id) => !keep.includes(id));
  if (asked.length === 0) return;
  const hidden = await m.query<{ name: string }[]>(
    `SELECT sv.name
       FROM services sv
       JOIN stores s ON s.id = $1 AND s."pricingModel" = 'b2b'
      WHERE sv.id = ANY($2::uuid[]) AND NOT sv."b2bVisible"`,
    [actor.storeId, asked],
  );
  if (hidden.length > 0) {
    throw new BadRequestException(
      `Tarifa no disponible para tu tienda: ${hidden.map((h) => h.name).join(', ')}`,
    );
  }
}
