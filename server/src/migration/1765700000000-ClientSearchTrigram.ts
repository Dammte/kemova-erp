import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * pg_trgm, so a client search with a typo still finds the client (see
 * src/clients/client-match.ts). Supabase allows it; it is left in place on
 * down because other databases on the server may use it.
 */
export class ClientSearchTrigram1765700000000 implements MigrationInterface {
  name = 'ClientSearchTrigram1765700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
  }

  public async down(): Promise<void> {}
}
