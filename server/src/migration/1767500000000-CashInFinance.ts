import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Dinero (Daniel, 2026-12-06): an entry or exit of the till counts in
 * Finanzas only when marked, since it is often not business income or cost.
 */
export class CashInFinance1767500000000 implements MigrationInterface {
  name = 'CashInFinance1767500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "cash_movements" ADD "inFinance" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "cash_movements" DROP COLUMN "inFinance"`);
  }
}
