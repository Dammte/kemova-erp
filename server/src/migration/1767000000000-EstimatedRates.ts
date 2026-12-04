import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * «Tarifas orientativas» (Daniel, 2026-12-04): rates created with a
 * hypothetical price are marked until the owner sets their price.
 */
export class EstimatedRates1767000000000 implements MigrationInterface {
  name = 'EstimatedRates1767000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "services" ADD "estimatedPrice" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "services" DROP COLUMN "estimatedPrice"`);
  }
}
