import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { clientVisibleSql, scopedStoreId } from '../common/store-scope';

export interface StoreExportOrder {
  code: string;
  createdAt: string;
  status: string;
  workshopStatus: string | null;
  clientName: string;
  clientPhone: string | null;
  clientDni: string | null;
  deviceType: string | null;
  deviceBrand: string | null;
  deviceModel: string | null;
  deviceImei: string | null;
  reportedFaults: string[];
  faultNotes: string | null;
  workDone: string | null;
  totalPrice: string | null;
  amountPaid: string | null;
  balance: string | null;
  paymentStatus: string | null;
  finishedAt: string | null;
  deliveredAt: string | null;
}

export interface StoreExportClient {
  firstName: string;
  lastName: string | null;
  dniType: string;
  dni: string | null;
  phoneNumber: string | null;
  email: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  observations: string | null;
  createdAt: string;
}

export interface StoreExport {
  storeName: string;
  exportedAt: string;
  orders: StoreExportOrder[];
  clients: StoreExportClient[];
}

/**
 * «Solo tú» (Daniel, 2026-12-03): the full copy stays with the administrator;
 * a store account downloads only its own orders and the clients it sees.
 * Never the unlock codes, nor another store's data, nor what a grant lends.
 */
@Injectable()
export class StoreExportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async export(actor: AuthUser): Promise<StoreExport> {
    const storeId = scopedStoreId(actor)!;
    const data = await this.dataSource.transaction(
      'REPEATABLE READ',
      async (m) => {
        const [store] = await m.query<{ name: string }[]>(
          `SELECT name FROM stores WHERE id = $1`,
          [storeId],
        );
        const orders = await m.query<StoreExportOrder[]>(
          `SELECT o.code, o."createdAt", o.status, o."workshopStatus",
                  trim(concat_ws(' ', c."firstName", c."lastName")) AS "clientName",
                  c."phoneNumber" AS "clientPhone", c.dni AS "clientDni",
                  d.type AS "deviceType", d.brand AS "deviceBrand",
                  d.model AS "deviceModel", d.imei AS "deviceImei",
                  o."reportedFaults", o."faultNotes", o."workDone",
                  o."totalPrice", o."amountPaid", o.balance,
                  o."paymentStatus", o."finishedAt", o."deliveredAt"
             FROM service_orders o
             JOIN client c ON c.id = o."clientId"
             LEFT JOIN devices d ON d.id = o."deviceId"
            WHERE o."storeId" = $1 AND o."deletedAt" IS NULL
            ORDER BY o.number DESC`,
          [storeId],
        );
        const clients = await m
          .createQueryBuilder()
          .select([
            'c."firstName" AS "firstName"',
            'c."lastName" AS "lastName"',
            'c."dniType" AS "dniType"',
            'c.dni AS dni',
            'c."phoneNumber" AS "phoneNumber"',
            'c.email AS email',
            'c.address AS address',
            'c."postalCode" AS "postalCode"',
            'c.city AS city',
            'c.observations AS observations',
            'c."createdAt" AS "createdAt"',
          ])
          .from('client', 'c')
          .where(clientVisibleSql('c'), { scopeStoreId: storeId })
          .andWhere('c."deletedAt" IS NULL')
          .andWhere('c."mergedIntoId" IS NULL')
          .orderBy('c."firstName"')
          .addOrderBy('c."lastName"')
          .getRawMany<StoreExportClient>();
        return { storeName: store?.name ?? '', orders, clients };
      },
    );
    await this.audit.record({
      action: 'STORE_DATA_EXPORTED',
      actorUserId: actor.id,
      entityType: 'store',
      entityId: storeId,
      metadata: { orders: data.orders.length, clients: data.clients.length },
    });
    return { ...data, exportedAt: new Date().toISOString() };
  }
}
