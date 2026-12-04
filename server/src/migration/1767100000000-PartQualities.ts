import { MigrationInterface, QueryRunner } from 'typeorm';

const ALL = `'compatible', 'compatible_premium', 'oled_flexible', 'remanufacturada', 'original', 'service_pack'`;
const OLD = `'compatible', 'original'`;

/**
 * Tarifas (Daniel, 2026-12-04): a repair can be offered in more part
 * qualities than compatible and original, each with its own price.
 */
export class PartQualities1767100000000 implements MigrationInterface {
  name = 'PartQualities1767100000000';

  public async up(q: QueryRunner): Promise<void> {
    await this.allow(q, ALL);
  }

  public async down(q: QueryRunner): Promise<void> {
    // The new qualities fold into the nearest old one.
    for (const table of ['services', 'quote_lines']) {
      await q.query(
        `UPDATE "${table}" SET "quality" = 'compatible' WHERE "quality" IN ('compatible_premium', 'oled_flexible')`,
      );
      await q.query(
        `UPDATE "${table}" SET "quality" = 'original' WHERE "quality" IN ('remanufacturada', 'service_pack')`,
      );
    }
    await this.allow(q, OLD);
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
