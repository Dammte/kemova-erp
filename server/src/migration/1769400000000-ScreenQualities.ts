import { MigrationInterface, QueryRunner } from 'typeorm';

const WITH_OLED = `'compatible', 'compatible_premium', 'oled', 'oled_flexible', 'remanufacturada', 'original', 'service_pack'`;
const WITHOUT_OLED = `'compatible', 'compatible_premium', 'oled_flexible', 'remanufacturada', 'original', 'service_pack'`;

/**
 * Tarifas (Daniel, 2026-12-28): screens come in two qualities, «oled» (shown
 * as «LCD» for a model that is LCD from the factory) and «original». Adds the
 * «oled» quality and the model's screen type. Nothing is rewritten here: the
 * old qualities are left as they are and the consolidation (npm run
 * screens:consolidate) hides them, so it can be undone.
 */
export class ScreenQualities1769400000000 implements MigrationInterface {
  name = 'ScreenQualities1769400000000';

  public async up(q: QueryRunner): Promise<void> {
    await this.allow(q, WITH_OLED);
    await q.query(
      `ALTER TABLE "model" ADD "screenType" character varying(10) NOT NULL DEFAULT 'oled'`,
    );
    await q.query(
      `ALTER TABLE "model" ADD CONSTRAINT "CHK_model_screen_type" CHECK ("screenType" IN ('oled', 'lcd'))`,
    );
    // Tablets are LCD from the factory, except the OLED iPad Pro M4.
    await q.query(
      `UPDATE "model" SET "screenType" = 'lcd' WHERE "deviceType" = 'tablet' AND "name" !~* '\\mM4\\M'`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "model" DROP CONSTRAINT "CHK_model_screen_type"`,
    );
    await q.query(`ALTER TABLE "model" DROP COLUMN "screenType"`);
    // «oled» folds into the nearest old quality.
    for (const table of ['services', 'quote_lines']) {
      await q.query(
        `UPDATE "${table}" SET "quality" = 'oled_flexible' WHERE "quality" = 'oled'`,
      );
    }
    await this.allow(q, WITHOUT_OLED);
  }

  private async allow(q: QueryRunner, list: string): Promise<void> {
    await q.query(
      `ALTER TABLE "services" DROP CONSTRAINT "CHK_services_quality"`,
    );
    await q.query(
      `ALTER TABLE "services" ADD CONSTRAINT "CHK_services_quality" CHECK ("quality" IN (${list}))`,
    );
    await q.query(
      `ALTER TABLE "quote_lines" DROP CONSTRAINT "CHK_quote_lines_quality"`,
    );
    await q.query(
      `ALTER TABLE "quote_lines" ADD CONSTRAINT "CHK_quote_lines_quality" CHECK ("quality" IS NULL OR "quality" IN (${list}))`,
    );
  }
}
