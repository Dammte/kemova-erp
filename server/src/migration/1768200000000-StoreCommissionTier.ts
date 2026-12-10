import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Daniel, 2026-12-10: a partner store can take a different commission on
 * cheap repairs. Below «commissionLowBelow» euros the order takes the low
 * rule; from there up, the store's normal one.
 */
export class StoreCommissionTier1768200000000 implements MigrationInterface {
  name = 'StoreCommissionTier1768200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "stores" ADD "commissionLowBelow" numeric(10,2)`,
    );
    await q.query(
      `ALTER TABLE "stores" ADD "commissionLowType" character varying(10)`,
    );
    await q.query(
      `ALTER TABLE "stores" ADD "commissionLowValue" numeric(10,2)`,
    );
    await q.query(
      `ALTER TABLE "stores" ADD CONSTRAINT "CHK_stores_commission_low" CHECK (("commissionLowBelow" IS NULL AND "commissionLowType" IS NULL AND "commissionLowValue" IS NULL) OR ("commissionLowBelow" > 0 AND (("commissionLowType" = 'percent' AND "commissionLowValue" BETWEEN 0 AND 100) OR ("commissionLowType" = 'fixed' AND "commissionLowValue" >= 0))))`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "stores" DROP CONSTRAINT "CHK_stores_commission_low"`,
    );
    await q.query(`ALTER TABLE "stores" DROP COLUMN "commissionLowValue"`);
    await q.query(`ALTER TABLE "stores" DROP COLUMN "commissionLowType"`);
    await q.query(`ALTER TABLE "stores" DROP COLUMN "commissionLowBelow"`);
  }
}
