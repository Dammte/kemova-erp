import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Daniel, 2026-12-17: a purchase invoice entered by hand may carry carriage
 * (envío) that is not a part. Stored before tax and counted with the parts in
 * Finanzas. Existing invoices get 0.
 */
export class PurchaseInvoiceShipping1769000000000
  implements MigrationInterface
{
  name = 'PurchaseInvoiceShipping1769000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "purchase_invoices" ADD "shipping" numeric(12,2) NOT NULL DEFAULT '0'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "purchase_invoices" DROP COLUMN "shipping"`,
    );
  }
}
