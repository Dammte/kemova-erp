import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tarifas visibles para las tiendas B2B (Daniel, 2026-12-30): a B2B store only
 * sees the rates the owner enabled for it, so it is not offered too many
 * qualities. Every existing rate stays visible; the owner narrows them later.
 */
export class RateB2bVisible1769700000000 implements MigrationInterface {
  name = 'RateB2bVisible1769700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "services" ADD "b2bVisible" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "services" DROP COLUMN "b2bVisible"`);
  }
}
