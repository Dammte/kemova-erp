import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * «Pedir pieza» with the real part (Daniel, 2026-12-03): a part ordered for a
 * repair keeps its reference and its page at the supplier, so it can be
 * bought there by hand. Nothing is ever sent to the supplier.
 */
export class PartOrderSupplierRef1766600000000 implements MigrationInterface {
  name = 'PartOrderSupplierRef1766600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "part_orders"
      ADD "supplierRef" character varying(40),
      ADD "supplierUrl" character varying(500)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "part_orders"
      DROP COLUMN "supplierUrl",
      DROP COLUMN "supplierRef"`);
  }
}
