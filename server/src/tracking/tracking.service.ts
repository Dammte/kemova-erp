import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  OrderLocation,
  ServiceStatus,
} from '../service-order/entities/service-order.entity';
import { normaliseCode, trackingStep, type TrackingStep } from './tracking';

export interface TrackedRepair extends TrackingStep {
  code: string;
  status: ServiceStatus;
  device: string | null;
  receivedAt: Date;
  deliveredAt: Date | null;
  store: { name: string; phone: string | null; address: string | null };
}

/** Same answer for a wrong code and a wrong phone: nothing to guess from. */
const NOT_FOUND =
  'No encontramos ninguna reparación con esos datos. Revisa el código del resguardo y las cifras del teléfono.';

/**
 * «Localiza mi reparación»: anyone with the order code (on the receipt) and
 * the last 4 digits of the customer's phone sees how the repair is going,
 * and nothing else: no name, no prices, no notes.
 */
@Injectable()
export class TrackingService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async find(rawCode: string, phone4: string): Promise<TrackedRepair> {
    const code = normaliseCode(rawCode);
    if (!code) throw new NotFoundException(NOT_FOUND);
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
          AND length(regexp_replace(coalesce(c."phoneNumber", ''), '\\D', '', 'g')) >= 4
          AND right(regexp_replace(c."phoneNumber", '\\D', '', 'g'), 4) = $2`,
      [code, phone4],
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
}
