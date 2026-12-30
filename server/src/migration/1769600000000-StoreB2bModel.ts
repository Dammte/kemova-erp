import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Modelo de precios B2B de las tiendas (Daniel, 2026-12-29): cada tienda se
 * paga por comisión (como hasta ahora) o por B2B (Kemova factura un precio
 * fijo por reparación). La orden recuerda el modelo con que se creó, y la
 * línea el precio B2B que tenía la tarifa. Todo lo existente queda como
 * «commission», sin cambios.
 */
export class StoreB2bModel1769600000000 implements MigrationInterface {
  name = 'StoreB2bModel1769600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "stores" ADD "pricingModel" character varying(10) NOT NULL DEFAULT 'commission'`,
    );
    await q.query(
      `ALTER TABLE "stores" ADD CONSTRAINT "CHK_stores_pricing_model" CHECK ("pricingModel" IN ('commission', 'b2b'))`,
    );
    await q.query(
      `ALTER TABLE "stores" ADD CONSTRAINT "CHK_stores_b2b_fallback" CHECK ("pricingModel" = 'commission' OR ("commissionType" IS NOT NULL AND NOT "isMain"))`,
    );
    await q.query(
      `ALTER TABLE "service_orders" ADD "pricingModel" character varying(10) NOT NULL DEFAULT 'commission'`,
    );
    await q.query(
      `ALTER TABLE "service_orders" ADD "kemovaAmount" numeric(10,2)`,
    );
    await q.query(
      `ALTER TABLE "service_orders" ADD CONSTRAINT "CHK_service_orders_pricing_model" CHECK ("pricingModel" IN ('commission', 'b2b') AND ("kemovaAmount" IS NULL OR ("pricingModel" = 'b2b' AND "kemovaAmount" >= 0)))`,
    );
    await q.query(`ALTER TABLE "order_lines" ADD "b2bUnitPrice" numeric(10,2)`);
    await q.query(
      `ALTER TABLE "order_lines" ADD CONSTRAINT "CHK_order_lines_b2b_price" CHECK ("b2bUnitPrice" IS NULL OR ("kind" = 'service' AND "b2bUnitPrice" >= 0))`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "order_lines" DROP CONSTRAINT "CHK_order_lines_b2b_price"`,
    );
    await q.query(`ALTER TABLE "order_lines" DROP COLUMN "b2bUnitPrice"`);
    await q.query(
      `ALTER TABLE "service_orders" DROP CONSTRAINT "CHK_service_orders_pricing_model"`,
    );
    await q.query(`ALTER TABLE "service_orders" DROP COLUMN "kemovaAmount"`);
    await q.query(`ALTER TABLE "service_orders" DROP COLUMN "pricingModel"`);
    await q.query(
      `ALTER TABLE "stores" DROP CONSTRAINT "CHK_stores_b2b_fallback"`,
    );
    await q.query(
      `ALTER TABLE "stores" DROP CONSTRAINT "CHK_stores_pricing_model"`,
    );
    await q.query(`ALTER TABLE "stores" DROP COLUMN "pricingModel"`);
  }
}
