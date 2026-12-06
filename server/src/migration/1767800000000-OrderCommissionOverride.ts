import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Daniel, 2026-12-06: an order of a partner store can carry its own
 * commission (percent or fixed) instead of the store's.
 */
export class OrderCommissionOverride1767800000000
  implements MigrationInterface
{
  name = 'OrderCommissionOverride1767800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "service_orders" ADD "commissionOverrideType" character varying(10)`,
    );
    await q.query(
      `ALTER TABLE "service_orders" ADD "commissionOverrideValue" numeric(10,2)`,
    );
    await q.query(
      `ALTER TABLE "service_orders" ADD CONSTRAINT "CHK_service_orders_commission_override" CHECK (("commissionOverrideType" IS NULL AND "commissionOverrideValue" IS NULL) OR ("commissionOverrideType" = 'percent' AND "commissionOverrideValue" BETWEEN 0 AND 100) OR ("commissionOverrideType" = 'fixed' AND "commissionOverrideValue" >= 0))`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "service_orders" DROP CONSTRAINT "CHK_service_orders_commission_override"`,
    );
    await q.query(
      `ALTER TABLE "service_orders" DROP COLUMN "commissionOverrideValue"`,
    );
    await q.query(
      `ALTER TABLE "service_orders" DROP COLUMN "commissionOverrideType"`,
    );
  }
}
