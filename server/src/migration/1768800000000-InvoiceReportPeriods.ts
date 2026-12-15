import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Daniel, 2026-12-15: a store can be invoiced by week as well as by month.
 * The report's «month» becomes the key of its period (AAAA-MM or AAAA-Www),
 * which needs a few more characters. Existing reports are untouched.
 */
export class InvoiceReportPeriods1768800000000 implements MigrationInterface {
  name = 'InvoiceReportPeriods1768800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoice_reports" ALTER COLUMN "month" TYPE character varying(12)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "invoice_reports" ALTER COLUMN "month" TYPE character varying(7)`,
    );
  }
}
