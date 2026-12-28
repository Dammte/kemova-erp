import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Daniel, 2026-12-28: orders are also typed by hand in Proveedores (from the
 * website's supplier or from any other) and count in Finanzas with their VAT.
 * - supplier_orders: `source` (WEB read / MANUAL typed), carriage, VAT %, and
 *   whether the parcel went into stock; a typed order has no id or page on a
 *   website, and keeps its reference once per supplier.
 * - purchase_invoices: the VAT % of the invoice (existing ones were taken at
 *   21 % in Finanzas, so they keep that).
 */
export class ManualSupplierOrders1769100000000 implements MigrationInterface {
  name = 'ManualSupplierOrders1769100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "purchase_invoices" ADD "vatPct" numeric(5,2) NOT NULL DEFAULT '21'`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" ADD "source" character varying(10) NOT NULL DEFAULT 'WEB'`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" ADD "shipping" numeric(12,2) NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" ADD "vatPct" numeric(5,2) NOT NULL DEFAULT '21'`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" ADD "inStock" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" ALTER COLUMN "externalId" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" ALTER COLUMN "detailUrl" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" ADD CONSTRAINT "CHK_supplier_orders_source" CHECK ("source" IN ('WEB', 'MANUAL'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" ADD CONSTRAINT "CHK_supplier_orders_web_id" CHECK ("source" <> 'WEB' OR ("externalId" IS NOT NULL AND "detailUrl" IS NOT NULL))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_supplier_orders_manual_reference" ON "supplier_orders" ("supplierId", "reference") WHERE "source" = 'MANUAL'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "supplier_orders" WHERE "source" = 'MANUAL'`,
    );
    await queryRunner.query(`DROP INDEX "UQ_supplier_orders_manual_reference"`);
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" DROP CONSTRAINT "CHK_supplier_orders_web_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" DROP CONSTRAINT "CHK_supplier_orders_source"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" ALTER COLUMN "detailUrl" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_orders" ALTER COLUMN "externalId" SET NOT NULL`,
    );
    for (const c of ['inStock', 'vatPct', 'shipping', 'source']) {
      await queryRunner.query(
        `ALTER TABLE "supplier_orders" DROP COLUMN "${c}"`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE "purchase_invoices" DROP COLUMN "vatPct"`,
    );
  }
}
