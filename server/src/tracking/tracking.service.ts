import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { AuthUser } from '../auth/auth.types';
import { orderStoreIds } from '../common/store-scope';
import {
  OrderLocation,
  ServiceStatus,
} from '../service-order/entities/service-order.entity';
import {
  normaliseCode,
  normalisePhone,
  PHONE_DIGITS,
  trackingStep,
  type TrackingStep,
} from './tracking';

export interface TrackedRepair extends TrackingStep {
  code: string;
  status: ServiceStatus;
  device: string | null;
  receivedAt: Date;
  deliveredAt: Date | null;
  store: { name: string; phone: string | null; address: string | null };
}

/** «Localizar reparación» inside the app: the order, for the counter. */
export interface LocatedOrder extends TrackingStep {
  id: string;
  code: string;
  status: ServiceStatus;
  location: OrderLocation | null;
  device: string | null;
  clientName: string;
  storeName: string;
  receivedAt: Date;
  deliveredAt: Date | null;
}

/** Same answer for a wrong code and a wrong phone: nothing to guess from. */
const NOT_FOUND =
  'No encontramos ninguna reparación con esos datos. Revisa el código del resguardo y el teléfono que diste en la tienda.';

const LOCATE_NOT_FOUND = 'No hay ninguna reparación con ese código.';

/**
 * «Localiza mi reparación»: anyone with the order code (on the receipt) and
 * the customer's whole phone sees how the repair is going, and nothing else:
 * no name, no prices, no notes. Phones are compared on their last 9 digits,
 * so «+34 611 22 33 44» finds an order saved as «611223344».
 */
@Injectable()
export class TrackingService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async find(rawCode: string, rawPhone: string): Promise<TrackedRepair> {
    const code = normaliseCode(rawCode);
    const phone = normalisePhone(rawPhone);
    if (!code || !phone) throw new NotFoundException(NOT_FOUND);
    const rows: {
      code: string;
      status: ServiceStatus;
      location: OrderLocation | null;
      device: string | null;
      receivedAt: Date;
      deliveredAt: Date | null;
      storeName: string;
      storePhone: string | null;
      storeAddress: string | null;
    }[] = await this.db.query(
      `SELECT o.code, o.status, o.location,
              CASE WHEN d.id IS NULL THEN NULL
                   ELSE nullif(trim(concat_ws(' ', d.brand, d.model)), '') END AS device,
              o."createdAt" AS "receivedAt", o."deliveredAt",
              s.name AS "storeName", s.phone AS "storePhone", s.address AS "storeAddress"
         FROM service_orders o
         JOIN stores s ON s.id = o."storeId"
         JOIN client c ON c.id = o."clientId"
         LEFT JOIN devices d ON d.id = o."deviceId"
        WHERE o.code = $1
          AND o."deletedAt" IS NULL
          AND length(regexp_replace(coalesce(c."phoneNumber", ''), '\\D', '', 'g')) >= $3
          AND right(regexp_replace(c."phoneNumber", '\\D', '', 'g'), $3) = $2`,
      [code, phone, PHONE_DIGITS],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException(NOT_FOUND);
    return {
      code: row.code,
      status: row.status,
      ...trackingStep(row.status, row.location),
      device: row.device,
      receivedAt: row.receivedAt,
      deliveredAt: row.deliveredAt,
      store: {
        name: row.storeName,
        phone: row.storePhone,
        address: row.storeAddress,
      },
    };
  }

  /**
   * «Localizar reparación» for a store or the owner: the code alone finds the
   * order, but only among the stores the account may see (its own and the
   * ones granted to it); another store's order answers like a missing one.
   */
  async locate(rawCode: string, actor: AuthUser): Promise<LocatedOrder> {
    const code = normaliseCode(rawCode);
    if (!code) throw new NotFoundException(LOCATE_NOT_FOUND);
    const stores = orderStoreIds(actor, 'read');
    const rows: (Omit<LocatedOrder, keyof TrackingStep> & {
      firstName: string;
      lastName: string | null;
    })[] = await this.db.query(
      `SELECT o.id, o.code, o.status, o.location,
              CASE WHEN d.id IS NULL THEN NULL
                   ELSE nullif(trim(concat_ws(' ', d.brand, d.model)), '') END AS device,
              c."firstName", c."lastName",
              s.name AS "storeName",
              o."createdAt" AS "receivedAt", o."deliveredAt"
         FROM service_orders o
         JOIN stores s ON s.id = o."storeId"
         JOIN client c ON c.id = o."clientId"
         LEFT JOIN devices d ON d.id = o."deviceId"
        WHERE o.code = $1
          AND o."deletedAt" IS NULL
          AND ($2::uuid[] IS NULL OR o."storeId" = ANY($2::uuid[]))`,
      [code, stores],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException(LOCATE_NOT_FOUND);
    const { firstName, lastName, ...order } = row;
    return {
      ...order,
      clientName: [firstName, lastName].filter(Boolean).join(' '),
      ...trackingStep(row.status, row.location),
    };
  }
}
