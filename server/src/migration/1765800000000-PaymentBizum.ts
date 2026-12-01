import { MigrationInterface, QueryRunner } from 'typeorm';

const METHODS = `'cash', 'card', 'transfer', 'other', 'credit'`;

/** Bizum as a payment method (Daniel, 2026-12-01). */
export class PaymentBizum1765800000000 implements MigrationInterface {
  name = 'PaymentBizum1765800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TYPE "service_orders_paymentmethod_enum" ADD VALUE IF NOT EXISTS 'bizum'`,
    );
    await q.query(
      `ALTER TABLE "order_payments" DROP CONSTRAINT "CHK_order_payments_method"`,
    );
    await q.query(
      `ALTER TABLE "order_payments" ADD CONSTRAINT "CHK_order_payments_method" CHECK ("method" IN (${METHODS}, 'bizum'))`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    const [{ n }] = (await q.query(
      `SELECT (SELECT count(*) FROM "order_payments" WHERE "method" = 'bizum')
            + (SELECT count(*) FROM "service_orders" WHERE "paymentMethod" = 'bizum')
            + (SELECT count(*) FROM "commission_settlements" WHERE "method" = 'bizum') AS n`,
    )) as { n: string }[];
    if (Number(n) > 0) {
      throw new Error(`${n} record(s) use Bizum: they cannot be reverted`);
    }
    await q.query(
      `ALTER TABLE "order_payments" DROP CONSTRAINT "CHK_order_payments_method"`,
    );
    await q.query(
      `ALTER TABLE "order_payments" ADD CONSTRAINT "CHK_order_payments_method" CHECK ("method" IN (${METHODS}))`,
    );
    // PostgreSQL cannot drop an enum value: rebuild the type without it.
    await q.query(
      `ALTER TYPE "service_orders_paymentmethod_enum" RENAME TO "service_orders_paymentmethod_enum_old"`,
    );
    await q.query(
      `CREATE TYPE "service_orders_paymentmethod_enum" AS ENUM ('cash', 'card', 'transfer', 'other')`,
    );
    await q.query(
      `ALTER TABLE "service_orders" ALTER COLUMN "paymentMethod" TYPE "service_orders_paymentmethod_enum" USING "paymentMethod"::text::"service_orders_paymentmethod_enum"`,
    );
    await q.query(`DROP TYPE "service_orders_paymentmethod_enum_old"`);
  }
}
