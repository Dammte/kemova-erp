import { MigrationInterface, QueryRunner } from 'typeorm';
import { uuidFunction } from '../common/db/uuid-function';

const CATEGORIES = `'rent', 'social_security', 'advisor', 'supplies', 'tools', 'marketing', 'other'`;

/**
 * Finanzas (Daniel, 2026-12-06): the business's costs, the recurring ones
 * created on their own each month, to see the profit of each period.
 */
export class Finance1767400000000 implements MigrationInterface {
  name = 'Finance1767400000000';

  public async up(q: QueryRunner): Promise<void> {
    const uuid = await uuidFunction(q);
    await q.query(`CREATE TABLE "recurring_expenses" (
      "id" uuid NOT NULL DEFAULT ${uuid},
      "concept" character varying(80) NOT NULL,
      "category" character varying(20) NOT NULL,
      "amount" numeric(10,2) NOT NULL,
      "vatPct" smallint NOT NULL DEFAULT 21,
      "dayOfMonth" smallint NOT NULL DEFAULT 1,
      "startMonth" character varying(7) NOT NULL,
      "endMonth" character varying(7),
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_recurring_expenses_category" CHECK ("category" IN (${CATEGORIES})),
      CONSTRAINT "CHK_recurring_expenses_amount" CHECK ("amount" > 0),
      CONSTRAINT "CHK_recurring_expenses_vat" CHECK ("vatPct" IN (0, 4, 10, 21)),
      CONSTRAINT "CHK_recurring_expenses_day" CHECK ("dayOfMonth" BETWEEN 1 AND 28),
      CONSTRAINT "PK_recurring_expenses" PRIMARY KEY ("id")
    )`);
    await q.query(`CREATE TABLE "expenses" (
      "id" uuid NOT NULL DEFAULT ${uuid},
      "concept" character varying(80) NOT NULL,
      "category" character varying(20) NOT NULL,
      "date" date NOT NULL,
      "month" character varying(7) NOT NULL,
      "amount" numeric(10,2) NOT NULL,
      "vatPct" smallint NOT NULL DEFAULT 21,
      "status" character varying(10) NOT NULL DEFAULT 'pending',
      "paidOn" date,
      "recurringId" uuid,
      "note" character varying(200),
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "CHK_expenses_category" CHECK ("category" IN (${CATEGORIES})),
      CONSTRAINT "CHK_expenses_amount" CHECK ("amount" > 0),
      CONSTRAINT "CHK_expenses_vat" CHECK ("vatPct" IN (0, 4, 10, 21)),
      CONSTRAINT "CHK_expenses_status" CHECK ("status" IN ('pending', 'paid')),
      CONSTRAINT "PK_expenses" PRIMARY KEY ("id"),
      CONSTRAINT "FK_expenses_recurring" FOREIGN KEY ("recurringId") REFERENCES "recurring_expenses"("id") ON DELETE SET NULL
    )`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_expenses_recurring_month" ON "expenses" ("recurringId", "month") WHERE "recurringId" IS NOT NULL`,
    );
    await q.query(`CREATE INDEX "IDX_expenses_date" ON "expenses" ("date")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "expenses"`);
    await q.query(`DROP TABLE "recurring_expenses"`);
  }
}
