import { MigrationInterface, QueryRunner } from 'typeorm';

/** Orders a store runs for itself through the system: left out of the accounts. */
export class OrderInternalUse1768600000000 implements MigrationInterface {
  name = 'OrderInternalUse1768600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "service_orders" ADD "internalUse" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "service_orders" DROP COLUMN "internalUse"`);
  }
}
