import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * «Actualizar costes» (Daniel, 2026-12-02): each part keeps its reference at
 * its supplier and the price the supplier asks for it today, without VAT,
 * apart from the average cost its purchases left.
 */
export class SupplierCost1766500000000 implements MigrationInterface {
  name = 'SupplierCost1766500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "inventory"
      ADD "supplierRef" character varying(40),
      ADD "supplierCost" numeric(12,4),
      ADD "supplierCostAt" TIMESTAMP WITH TIME ZONE,
      ADD "supplierCostStatus" character varying(20),
      ADD CONSTRAINT "CHK_inventory_supplier_cost_status" CHECK ("supplierCostStatus" IS NULL OR "supplierCostStatus" IN ('OK', 'NO_ENCONTRADA', 'AMBIGUA', 'SIN_PRECIO'))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "inventory"
      DROP CONSTRAINT "CHK_inventory_supplier_cost_status",
      DROP COLUMN "supplierCostStatus",
      DROP COLUMN "supplierCostAt",
      DROP COLUMN "supplierCost",
      DROP COLUMN "supplierRef"`);
  }
}
