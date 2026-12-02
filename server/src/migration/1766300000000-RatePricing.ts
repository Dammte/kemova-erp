import { MigrationInterface, QueryRunner } from 'typeorm';

/** «Coste y margen»: the pricing rule and each rate's bench time. */
export class RatePricing1766300000000 implements MigrationInterface {
  name = 'RatePricing1766300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `CREATE TABLE "pricing_settings" (
        "id" integer NOT NULL DEFAULT 1,
        "labourPerHour" numeric(8,2) NOT NULL DEFAULT 30,
        "partMarkupPct" integer NOT NULL DEFAULT 30,
        "minMarginPct" integer NOT NULL DEFAULT 25,
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_pricing_settings_single" CHECK ("id" = 1),
        CONSTRAINT "PK_pricing_settings" PRIMARY KEY ("id"))`,
    );
    await q.query(`INSERT INTO "pricing_settings" ("id") VALUES (1)`);
    await q.query(`ALTER TABLE "services" ADD "labourMinutes" integer`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "services" DROP COLUMN "labourMinutes"`);
    await q.query(`DROP TABLE "pricing_settings"`);
  }
}
