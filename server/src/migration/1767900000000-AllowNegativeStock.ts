import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Daniel, 2026-12-09 («Avisar y dejar»): an order can be finished with a part
 * that is not in stock yet. Its stock goes below zero until the purchase comes
 * in, and Inventario shows it as owed.
 */
export class AllowNegativeStock1767900000000 implements MigrationInterface {
  name = 'AllowNegativeStock1767900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "inventory" DROP CONSTRAINT IF EXISTS "CHK_inventory_stock_nonnegative"`,
    );
  }

  /** Negative rows are left as they are; only new writes are checked again. */
  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "inventory" ADD CONSTRAINT "CHK_inventory_stock_nonnegative"
         CHECK ("stock" IS NULL OR "stock" >= 0) NOT VALID`,
    );
  }
}
