import { MigrationInterface, QueryRunner } from 'typeorm';
import { uuidFunction } from '../common/db/uuid-function';

/** The owner's bell: things worth a look, read or not. */
export class Notifications1768700000000 implements MigrationInterface {
  name = 'Notifications1768700000000';

  public async up(q: QueryRunner): Promise<void> {
    const uuid = await uuidFunction(q);
    await q.query(`CREATE TABLE "notifications" (
      "id" uuid NOT NULL DEFAULT ${uuid},
      "kind" character varying(20) NOT NULL,
      "title" character varying(150) NOT NULL,
      "body" text,
      "orderId" uuid,
      "dedupeKey" character varying(100),
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "readAt" TIMESTAMP WITH TIME ZONE,
      CONSTRAINT "PK_notifications" PRIMARY KEY ("id")
    )`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_notifications_dedupe" ON "notifications" ("dedupeKey")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "notifications"`);
  }
}
