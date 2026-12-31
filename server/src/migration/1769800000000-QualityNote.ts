import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Aviso de calidad (Daniel, 2026-12-30): a rate in quality «original» whose
 * part is really refurbished says so to the store, «Original (remanufacturada)».
 * The quality itself does not change, so screen consolidations leave it alone.
 * A quote line keeps the notice it was given.
 */
export class QualityNote1769800000000 implements MigrationInterface {
  name = 'QualityNote1769800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "services" ADD "qualityNote" character varying(30)`,
    );
    await q.query(
      `ALTER TABLE "quote_lines" ADD "qualityNote" character varying(30)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "quote_lines" DROP COLUMN "qualityNote"`);
    await q.query(`ALTER TABLE "services" DROP COLUMN "qualityNote"`);
  }
}
