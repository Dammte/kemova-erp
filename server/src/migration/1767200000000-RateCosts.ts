import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tarifas (Daniel, 2026-12-05): each rate keeps the part it is priced with
 * (supplier reference and cost before VAT), so opening a rate shows how its
 * price breaks down; and the fixed costs every repair carries.
 */
export class RateCosts1767200000000 implements MigrationInterface {
  name = 'RateCosts1767200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "services" ADD "partRef" character varying(40)`);
    await q.query(`ALTER TABLE "services" ADD "partCost" numeric(10,2)`);
    await q.query(
      `ALTER TABLE "services" ADD CONSTRAINT "CHK_services_part_cost" CHECK ("partCost" IS NULL OR "partCost" >= 0)`,
    );
    await q.query(
      `ALTER TABLE "pricing_settings" ADD "fixedCostPerRepair" numeric(8,2) NOT NULL DEFAULT 0`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "pricing_settings" DROP COLUMN "fixedCostPerRepair"`,
    );
    await q.query(
      `ALTER TABLE "services" DROP CONSTRAINT "CHK_services_part_cost"`,
    );
    await q.query(`ALTER TABLE "services" DROP COLUMN "partCost"`);
    await q.query(`ALTER TABLE "services" DROP COLUMN "partRef"`);
  }
}
