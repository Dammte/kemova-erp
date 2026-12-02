import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { StoreGrant } from './entities/store-grant.entity';
import { Store } from './entities/store.entity';

/** A grant as the store's settings show it. */
export interface StoreGrantView {
  ownerStore: { id: string; name: string };
  canEdit: boolean;
  grantedBy: string | null;
  createdAt: Date;
}

/**
 * Exceptions to the store isolation, managed only by the administrator: a
 * store may see (or also edit) another store's orders. Each change is in the
 * audit log, and a store account picks it up on its next request.
 */
@Injectable()
export class StoreGrantsService {
  constructor(
    @InjectRepository(StoreGrant)
    private readonly grants: Repository<StoreGrant>,
    @InjectRepository(Store) private readonly stores: Repository<Store>,
    private readonly audit: AuditService,
  ) {}

  /** The stores whose orders `granteeId` may see, by name. */
  async list(granteeId: string): Promise<StoreGrantView[]> {
    await this.store(granteeId);
    const rows = await this.grants.find({
      where: { granteeStoreId: granteeId },
      relations: { ownerStore: true, grantedBy: true },
      order: { createdAt: 'ASC' },
    });
    return rows.map((g) => ({
      ownerStore: { id: g.ownerStoreId, name: g.ownerStore?.name ?? '' },
      canEdit: g.canEdit,
      grantedBy: g.grantedBy?.fullName ?? null,
      createdAt: g.createdAt,
    }));
  }

  /** Grants, or changes the level of, `granteeId`'s access to `ownerId`'s orders. */
  async set(
    granteeId: string,
    ownerId: string,
    canEdit: boolean,
    actorId: string,
  ): Promise<StoreGrantView[]> {
    if (granteeId === ownerId) {
      throw new BadRequestException('Una tienda ya ve sus propias órdenes.');
    }
    const grantee = await this.store(granteeId);
    const owner = await this.store(ownerId);
    if (grantee.isMain) {
      throw new BadRequestException(
        'El taller ya ve las órdenes de todas las tiendas.',
      );
    }
    const existing = await this.grants.findOne({
      where: { granteeStoreId: granteeId, ownerStoreId: ownerId },
    });
    if (existing?.canEdit !== canEdit) {
      if (existing) {
        await this.grants.update(existing.id, {
          canEdit,
          grantedById: actorId,
        });
      } else {
        await this.grants.insert({
          granteeStoreId: granteeId,
          ownerStoreId: ownerId,
          canEdit,
          grantedById: actorId,
        });
      }
      await this.audit.record({
        action: 'STORE_GRANT_SET',
        actorUserId: actorId,
        entityType: 'store',
        entityId: granteeId,
        metadata: { ownerStoreId: owner.id, canEdit },
      });
    }
    return this.list(granteeId);
  }

  /** Takes the access away; the orders stay as they were. */
  async remove(
    granteeId: string,
    ownerId: string,
    actorId: string,
  ): Promise<StoreGrantView[]> {
    await this.store(granteeId);
    const { affected } = await this.grants.delete({
      granteeStoreId: granteeId,
      ownerStoreId: ownerId,
    });
    if (affected) {
      await this.audit.record({
        action: 'STORE_GRANT_REMOVED',
        actorUserId: actorId,
        entityType: 'store',
        entityId: granteeId,
        metadata: { ownerStoreId: ownerId },
      });
    }
    return this.list(granteeId);
  }

  private async store(id: string): Promise<Store> {
    const store = await this.stores.findOne({ where: { id } });
    if (!store) throw new NotFoundException('Tienda no encontrada');
    return store;
  }
}
