import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Precio B2B (Daniel, 2026-12-29): what Kemova invoices a partner store on
 * the B2B model for each rate, before VAT. The rate's `price` stays the
 * recommended price for the customer.
 */
export class RateB2bPrice1769500000000 implements MigrationInterface {
  name = 'RateB2bPrice1769500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "services" ADD "b2bPrice" numeric(10,2)`);
    await q.query(
      `ALTER TABLE "services" ADD CONSTRAINT "CHK_services_b2b_price" CHECK ("b2bPrice" IS NULL OR "b2bPrice" >= 0)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "services" DROP CONSTRAINT "CHK_services_b2b_price"`,
    );
    await q.query(`ALTER TABLE "services" DROP COLUMN "b2bPrice"`);
  }
}
