import { MigrationInterface, QueryRunner } from 'typeorm';

/** The work done is optional and only printed on the receipt when asked for. */
export class WorkDoneOnReceipt1768500000000 implements MigrationInterface {
  name = 'WorkDoneOnReceipt1768500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "service_orders" ADD "workDoneOnReceipt" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "service_orders" DROP COLUMN "workDoneOnReceipt"`,
    );
  }
}
