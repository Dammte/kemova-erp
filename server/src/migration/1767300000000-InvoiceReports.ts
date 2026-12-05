import { MigrationInterface, QueryRunner } from 'typeorm';
import { uuidFunction } from '../common/db/uuid-function';

/**
 * Facturación (Daniel, 2026-12-06): a partner store's month is reviewed
 * before it goes to Odoo; orders that do not apply are left out, with why.
 */
export class InvoiceReports1767300000000 implements MigrationInterface {
  name = 'InvoiceReports1767300000000';

  public async up(q: QueryRunner): Promise<void> {
    const uuid = await uuidFunction(q);
    await q.query(`CREATE TABLE "invoice_reports" (
      "id" uuid NOT NULL DEFAULT ${uuid},
      "storeId" uuid NOT NULL,
      "month" character varying(7) NOT NULL,
      "status" character varying(12) NOT NULL DEFAULT 'review',
      "lines" jsonb,
      "odooRef" character varying(120),
      "note" character varying(300),
      "createdById" uuid,
      "readyAt" TIMESTAMP WITH TIME ZONE,
      "registeredAt" TIMESTAMP WITH TIME ZONE,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "UQ_invoice_reports_store_month" UNIQUE ("storeId", "month"),
      CONSTRAINT "CHK_invoice_reports_status" CHECK ("status" IN ('review', 'ready', 'registered')),
      CONSTRAINT "PK_invoice_reports" PRIMARY KEY ("id"),
      CONSTRAINT "FK_invoice_reports_store" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_invoice_reports_user" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL
    )`);
    await q.query(`CREATE TABLE "invoice_exclusions" (
      "id" uuid NOT NULL DEFAULT ${uuid},
      "reportId" uuid NOT NULL,
      "orderId" uuid NOT NULL,
      "reason" character varying(200) NOT NULL,
      "createdById" uuid,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "UQ_invoice_exclusions_report_order" UNIQUE ("reportId", "orderId"),
      CONSTRAINT "PK_invoice_exclusions" PRIMARY KEY ("id"),
      CONSTRAINT "FK_invoice_exclusions_report" FOREIGN KEY ("reportId") REFERENCES "invoice_reports"("id") ON DELETE CASCADE
    )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "invoice_exclusions"`);
    await q.query(`DROP TABLE "invoice_reports"`);
  }
}
