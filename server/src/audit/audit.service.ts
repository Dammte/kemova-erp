import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditEvent } from './entities/audit-event.entity';

export type AuditAction =
  | 'AUTH_LOGIN_SUCCEEDED'
  | 'AUTH_LOGIN_FAILED'
  | 'AUTH_LOGIN_LOCKED'
  | 'AUTH_LOGOUT'
  | 'AUTH_LOGOUT_ALL'
  | 'AUTH_PASSWORD_CHANGED'
  | 'AUTH_PROFILE_UPDATED'
  | 'AUTH_PASSWORD_RESET_REQUESTED'
  | 'AUTH_PASSWORD_RESET_COMPLETED'
  | 'USER_CREATED'
  | 'USER_UPDATED'
  | 'USER_PASSWORD_RESET'
  | 'USER_DEACTIVATED'
  | 'STORE_CREATED'
  | 'STORE_UPDATED'
  | 'STORE_DEACTIVATED'
  | 'STORE_GRANT_SET'
  | 'STORE_GRANT_REMOVED'
  | 'COMMISSION_SETTLED'
  | 'COMMISSION_SETTLEMENT_UNDONE'
  | 'MODEL_CREATED'
  | 'BACKUP_EXPORTED'
  | 'STORE_DATA_EXPORTED'
  | 'MODEL_UPDATED'
  | 'MODELS_MERGED'
  | 'PART_DELETED'
  | 'SERVICE_ORDER_RECOVERED'
  | 'CLIENT_RECOVERED'
  | 'PART_RECOVERED'
  | 'SERVICE_ORDER_PURGED'
  | 'CLIENT_PURGED'
  | 'PART_PURGED'
  | 'DEVICE_SECRET_SET'
  | 'DEVICE_SECRET_REVEALED'
  | 'DEVICE_SECRET_CLEARED'
  | 'DEVICE_SECRET_PURGED'
  | 'CLIENT_DELETED'
  | 'CLIENT_ANONYMIZED'
  | 'CLIENT_ARCHIVED'
  | 'CLIENT_RESTORED'
  | 'CLIENT_MERGED'
  | 'SERVICE_ORDER_DELETED'
  | 'SERVICE_ORDER_PARTS_CONSUMED'
  | 'SUPPLIER_CREATED'
  | 'SUPPLIER_UPDATED'
  | 'SUPPLIER_CONNECTION_UPDATED'
  | 'SUPPLIER_CREDENTIALS_SET'
  | 'SUPPLIER_CREDENTIALS_CLEARED'
  | 'SUPPLIER_WEB_TESTED'
  | 'SUPPLIER_PRODUCT_LOOKUP'
  | 'SUPPLIER_CATALOG_READ'
  | 'SUPPLIER_ORDERS_SYNCED'
  | 'SUPPLIER_ORDER_CREATED'
  | 'SUPPLIER_ORDER_ACCOUNTED'
  | 'SUPPLIER_ORDER_DELETED'
  | 'SUPPLIER_ORDER_STATE_CHANGED'
  | 'SUPPLIER_COSTS_UPDATED'
  | 'SUPPLIER_RETURN_SENT'
  | 'SUPPLIER_RETURN_REOPENED'
  | 'SUPPLIER_RETURN_CREDITED';

export interface AuditEntry {
  action: AuditAction;
  actorUserId?: string | null;
  entityType?: string;
  entityId?: string;
  ip?: string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectRepository(AuditEvent)
    private readonly repo: Repository<AuditEvent>,
  ) {}

  /** Records an event. Pass `manager` to write inside the caller's transaction. */
  async record(entry: AuditEntry, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(AuditEvent) : this.repo;
    const row = repo.create({
      action: entry.action,
      actorUserId: entry.actorUserId ?? null,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      ip: entry.ip ? entry.ip.slice(0, 64) : null,
      metadata: entry.metadata ?? null,
    });
    if (manager) {
      await repo.insert(row);
      return;
    }
    try {
      await repo.insert(row);
    } catch (err) {
      // A failed audit write outside a transaction must not break the request,
      // but it must be visible in the logs.
      this.logger.error(
        `Audit write failed for ${entry.action}: ${(err as Error).message}`,
      );
    }
  }

  findRecent(limit = 200): Promise<AuditEvent[]> {
    return this.repo.find({
      order: { createdAt: 'DESC' },
      take: Math.min(limit, 1000),
    });
  }
}
