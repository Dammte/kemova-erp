import { MigrationInterface, QueryRunner } from 'typeorm';
import { uuidFunction } from '../common/db/uuid-function';

/**
 * A store allowed, as an exception, to see (or also edit) another store's
 * orders. Only the administrator grants it (Daniel, 2026-12-02).
 */
export class StoreGrants1766000000000 implements MigrationInterface {
  name = 'StoreGrants1766000000000';

  public async up(q: QueryRunner): Promise<void> {
    const uuid = await uuidFunction(q);
    await q.query(`
      CREATE TABLE "store_grants" (
        "id" uuid NOT NULL DEFAULT ${uuid},
        "granteeStoreId" uuid NOT NULL,
        "ownerStoreId" uuid NOT NULL,
        "canEdit" boolean NOT NULL DEFAULT false,
        "grantedById" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_store_grants" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_store_grants_pair" UNIQUE ("granteeStoreId", "ownerStoreId"),
        CONSTRAINT "CHK_store_grants_other_store" CHECK ("granteeStoreId" <> "ownerStoreId"),
        CONSTRAINT "FK_store_grants_grantee" FOREIGN KEY ("granteeStoreId") REFERENCES "stores"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_store_grants_owner" FOREIGN KEY ("ownerStoreId") REFERENCES "stores"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_store_grants_granted_by" FOREIGN KEY ("grantedById") REFERENCES "users"("id") ON DELETE SET NULL
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "store_grants"`);
  }
}
