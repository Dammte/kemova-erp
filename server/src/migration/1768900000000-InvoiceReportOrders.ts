import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Daniel, 2026-12-15: a store can also be invoiced order by order. The
 * report's period key (AAAA-MM, AAAA-Www) may now be «O-» plus the order's
 * code, which needs more characters. Existing reports are untouched.
 */
export class InvoiceReportOrders1768900000000 implements MigrationInterface {
  name = 'InvoiceReportOrders1768900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoice_reports" ALTER COLUMN "month" TYPE character varying(40)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoice_reports" ALTER COLUMN "month" TYPE character varying(12)`,
    );
  }
}
