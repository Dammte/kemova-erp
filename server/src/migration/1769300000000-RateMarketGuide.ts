import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tarifas (Daniel, 2026-12-28): public market prices of each rate, as a guide
 * so the owner does not charge much more than the competition.
 */
export class RateMarketGuide1769300000000 implements MigrationInterface {
  name = 'RateMarketGuide1769300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "services" ADD "marketMin" numeric(10,2)`);
    await q.query(`ALTER TABLE "services" ADD "marketMax" numeric(10,2)`);
    await q.query(`ALTER TABLE "services" ADD "marketMedian" numeric(10,2)`);
    await q.query(
      `ALTER TABLE "services" ADD "marketEvidence" character varying(20)`,
    );
    await q.query(`ALTER TABLE "services" ADD "marketCheckedAt" date`);
    await q.query(
      `ALTER TABLE "services" ADD CONSTRAINT "CHK_services_market" CHECK (("marketMin" IS NULL OR "marketMin" >= 0) AND ("marketMax" IS NULL OR "marketMax" >= 0) AND ("marketMedian" IS NULL OR "marketMedian" >= 0) AND ("marketEvidence" IS NULL OR "marketEvidence" IN ('comparable', 'orientativa', 'insuficiente')))`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "services" DROP CONSTRAINT "CHK_services_market"`,
    );
    for (const c of [
      'marketCheckedAt',
      'marketEvidence',
      'marketMedian',
      'marketMax',
      'marketMin',
    ]) {
      await q.query(`ALTER TABLE "services" DROP COLUMN "${c}"`);
    }
  }
}
