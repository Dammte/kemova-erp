import { MigrationInterface, QueryRunner } from 'typeorm';
import { uuidFunction } from '../common/db/uuid-function';

/**
 * Daniel, 2026-12-12: what is already invoiced is not changed; a mistake is
 * corrected with a signed line (a negative one cancels) on a later invoice.
 */
export class InvoiceAdjustments1768300000000 implements MigrationInterface {
  name = 'InvoiceAdjustments1768300000000';

  public async up(q: QueryRunner): Promise<void> {
    const uuid = await uuidFunction(q);
    await q.query(`CREATE TABLE "invoice_adjustments" (
      "id" uuid NOT NULL DEFAULT ${uuid},
      "reportId" uuid NOT NULL,
      "orderId" uuid,
      "orderCode" character varying(30),
      "description" character varying(200) NOT NULL,
      "amount" numeric(12,2) NOT NULL,
      "createdById" uuid,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_invoice_adjustments" PRIMARY KEY ("id"),
      CONSTRAINT "CHK_invoice_adjustments_amount" CHECK ("amount" <> 0),
      CONSTRAINT "FK_invoice_adjustments_report" FOREIGN KEY ("reportId") REFERENCES "invoice_reports"("id") ON DELETE CASCADE
    )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "invoice_adjustments"`);
  }
}
