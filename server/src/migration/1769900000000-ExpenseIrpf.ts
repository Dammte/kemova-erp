import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Finanzas (Daniel, 2027-01-02): optional IRPF withholding (modelo 115) on a
 * cost, such as the rent. Existing costs stay without it.
 */
export class ExpenseIrpf1769900000000 implements MigrationInterface {
  name = 'ExpenseIrpf1769900000000';

  public async up(q: QueryRunner): Promise<void> {
    for (const t of ['recurring_expenses', 'expenses']) {
      await q.query(
        `ALTER TABLE "${t}" ADD "irpfPct" smallint NOT NULL DEFAULT 0`,
      );
      await q.query(
        `ALTER TABLE "${t}" ADD CONSTRAINT "CHK_${t}_irpf" CHECK ("irpfPct" IN (0, 7, 15, 19, 21))`,
      );
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ['recurring_expenses', 'expenses']) {
      await q.query(`ALTER TABLE "${t}" DROP CONSTRAINT "CHK_${t}_irpf"`);
      await q.query(`ALTER TABLE "${t}" DROP COLUMN "irpfPct"`);
    }
  }
}
