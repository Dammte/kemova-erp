import { MigrationInterface, QueryRunner } from 'typeorm';

/** Facturación (Daniel, 2026-12-04): a partner store can also be invoiced weekly. */
export class StoreBillingWeekly1766900000000 implements MigrationInterface {
  name = 'StoreBillingWeekly1766900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "stores" DROP CONSTRAINT "CHK_stores_billing_period"`,
    );
    await q.query(
      `ALTER TABLE "stores" ADD CONSTRAINT "CHK_stores_billing_period" CHECK ("billingPeriod" IN ('monthly', 'weekly', 'per_order'))`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE "stores" SET "billingPeriod" = 'monthly' WHERE "billingPeriod" = 'weekly'`,
    );
    await q.query(
      `ALTER TABLE "stores" DROP CONSTRAINT "CHK_stores_billing_period"`,
    );
    await q.query(
      `ALTER TABLE "stores" ADD CONSTRAINT "CHK_stores_billing_period" CHECK ("billingPeriod" IN ('monthly', 'per_order'))`,
    );
  }
}
