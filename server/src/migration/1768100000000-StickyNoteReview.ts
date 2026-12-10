import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Daniel, 2026-12-10: an important or urgent note a store writes waits in
 * «Hoy» until the admin marks it reviewed. Notes already written count as
 * reviewed, so the list starts empty instead of with old notes.
 */
export class StickyNoteReview1768100000000 implements MigrationInterface {
  name = 'StickyNoteReview1768100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "sticky_notes" ADD "reviewedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await q.query(`UPDATE "sticky_notes" SET "reviewedAt" = "createdAt"`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "sticky_notes" DROP COLUMN "reviewedAt"`);
  }
}
