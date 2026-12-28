import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tarifas (Daniel, 2026-12-28): the owner can type the part's cost of a rate
 * by hand. This flag says that cost wins over the linked stock part's.
 */
export class RatePartCostManual1769200000000 implements MigrationInterface {
  name = 'RatePartCostManual1769200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "services" ADD "partCostManual" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "services" DROP COLUMN "partCostManual"`);
  }
}
