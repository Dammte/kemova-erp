import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * «Lista para copiar» (Daniel, 2026-12-03): a part ordered for a repair is
 * bought by hand on the supplier's website; marking it bought takes it off
 * the list of parts still to buy.
 */
export class PartOrderPurchased1766700000000 implements MigrationInterface {
  name = 'PartOrderPurchased1766700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "part_orders" ADD "purchasedAt" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "part_orders" DROP COLUMN "purchasedAt"`);
  }
}
