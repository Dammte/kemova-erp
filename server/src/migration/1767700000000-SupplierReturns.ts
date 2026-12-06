import { MigrationInterface, QueryRunner } from 'typeorm';
import { uuidFunction } from '../common/db/uuid-function';

/**
 * Proveedores › Devoluciones (Daniel, 2026-12-06): parts sent back to a
 * supplier, with what they were worth and what the supplier credited.
 * Sending one takes its parts out of stock as a 'return' movement.
 */
export class SupplierReturns1767700000000 implements MigrationInterface {
  name = 'SupplierReturns1767700000000';

  public async up(q: QueryRunner): Promise<void> {
    const uuid = await uuidFunction(q);
    await q.query(`CREATE TABLE "supplier_returns" (
      "id" uuid NOT NULL DEFAULT ${uuid},
      "number" SERIAL NOT NULL,
      "supplierId" uuid NOT NULL,
      "status" character varying(10) NOT NULL DEFAULT 'draft',
      "note" character varying(300),
      "trackingRef" character varying(60),
      "sentAt" TIMESTAMP WITH TIME ZONE,
      "sentById" uuid,
      "creditAmount" numeric(12,2),
      "creditRef" character varying(60),
      "creditedOn" date,
      "createdById" uuid,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_supplier_returns_credit" CHECK (("status" = 'credited') = ("creditAmount" IS NOT NULL)),
      CONSTRAINT "CHK_supplier_returns_status" CHECK ("status" IN ('draft', 'sent', 'credited')),
      CONSTRAINT "PK_supplier_returns" PRIMARY KEY ("id"),
      CONSTRAINT "FK_supplier_returns_supplier" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_supplier_returns_sent_by" FOREIGN KEY ("sentById") REFERENCES "users"("id") ON DELETE SET NULL,
      CONSTRAINT "FK_supplier_returns_created_by" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL
    )`);
    await q.query(
      `CREATE UNIQUE INDEX "IDX_supplier_returns_number" ON "supplier_returns" ("number")`,
    );
    await q.query(
      `CREATE INDEX "IDX_supplier_returns_supplier_status" ON "supplier_returns" ("supplierId", "status")`,
    );
    await q.query(`CREATE TABLE "supplier_return_lines" (
      "id" uuid NOT NULL DEFAULT ${uuid},
      "returnId" uuid NOT NULL,
      "inventoryId" uuid,
      "sku" character varying(20) NOT NULL,
      "name" character varying(100) NOT NULL,
      "quantity" integer NOT NULL,
      "unitCost" numeric(12,4) NOT NULL,
      "reason" character varying(12) NOT NULL,
      "fromStock" boolean NOT NULL DEFAULT true,
      "orderRef" character varying(40),
      "note" character varying(200),
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_supplier_return_lines_cost" CHECK ("unitCost" >= 0),
      CONSTRAINT "CHK_supplier_return_lines_quantity" CHECK ("quantity" > 0),
      CONSTRAINT "CHK_supplier_return_lines_reason" CHECK ("reason" IN ('unused', 'wrong', 'defective', 'other')),
      CONSTRAINT "PK_supplier_return_lines" PRIMARY KEY ("id"),
      CONSTRAINT "FK_supplier_return_lines_return" FOREIGN KEY ("returnId") REFERENCES "supplier_returns"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_supplier_return_lines_inventory" FOREIGN KEY ("inventoryId") REFERENCES "inventory"("id") ON DELETE SET NULL
    )`);
    await q.query(
      `CREATE INDEX "IDX_supplier_return_lines_return" ON "supplier_return_lines" ("returnId")`,
    );
    await q.query(
      `ALTER TABLE "stock_movements" DROP CONSTRAINT "CHK_stock_movements_kind"`,
    );
    await q.query(
      `ALTER TABLE "stock_movements" ADD CONSTRAINT "CHK_stock_movements_kind" CHECK ("kind" IN ('initial', 'purchase', 'order', 'adjust', 'return'))`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM "stock_movements" WHERE "kind" = 'return'`);
    await q.query(
      `ALTER TABLE "stock_movements" DROP CONSTRAINT "CHK_stock_movements_kind"`,
    );
    await q.query(
      `ALTER TABLE "stock_movements" ADD CONSTRAINT "CHK_stock_movements_kind" CHECK ("kind" IN ('initial', 'purchase', 'order', 'adjust'))`,
    );
    await q.query(`DROP TABLE "supplier_return_lines"`);
    await q.query(`DROP TABLE "supplier_returns"`);
  }
}
