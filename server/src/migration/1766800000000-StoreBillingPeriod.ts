import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Facturación (Daniel, 2026-12-03): each partner store is invoiced monthly or
 * at each delivered order. Existing stores start monthly.
 */
export class StoreBillingPeriod1766800000000 implements MigrationInterface {
  name = 'StoreBillingPeriod1766800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "stores" ADD "billingPeriod" character varying(10) NOT NULL DEFAULT 'monthly'`,
    );
    await q.query(
      `ALTER TABLE "stores" ADD CONSTRAINT "CHK_stores_billing_period" CHECK ("billingPeriod" IN ('monthly', 'per_order'))`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "stores" DROP CONSTRAINT "CHK_stores_billing_period"`,
    );
    await q.query(`ALTER TABLE "stores" DROP COLUMN "billingPeriod"`);
  }
}
