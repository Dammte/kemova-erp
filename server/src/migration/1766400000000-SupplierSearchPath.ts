import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD = '/busqueda?controller=search&s={ref}';
const NEW = '/jolisearch?s={ref}';
/** Only rphoneb2b's connection, and only while it keeps the old default. */
const WHERE = `"connection"->>'baseUrl' = 'https://rphoneb2b.com'
  AND "connection"->'detail'->>'productSearchPath' = $1`;

/**
 * rphoneb2b searches at /jolisearch (Daniel, 2026-12-02): the default the
 * connection was saved with finds nothing there.
 */
export class SupplierSearchPath1766400000000 implements MigrationInterface {
  name = 'SupplierSearchPath1766400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE "suppliers" SET "connection" =
         jsonb_set("connection", '{detail,productSearchPath}', to_jsonb($2::text))
       WHERE ${WHERE}`,
      [OLD, NEW],
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE "suppliers" SET "connection" =
         jsonb_set("connection", '{detail,productSearchPath}', to_jsonb($2::text))
       WHERE ${WHERE}`,
      [NEW, OLD],
    );
  }
}
