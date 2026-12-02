import { MigrationInterface, QueryRunner } from 'typeorm';

/** The store's contact email, printed with its legal data (Daniel, 2026-12-02). */
export class StoreEmail1765900000000 implements MigrationInterface {
  name = 'StoreEmail1765900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "email" varchar(150)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "stores" DROP COLUMN IF EXISTS "email"`);
  }
}
