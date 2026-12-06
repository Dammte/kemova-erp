import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Daniel, 2026-12-06: an order waiting on the client can say when the client
 * is expected (date, optional hour, note), so the day keeps room for it.
 */
export class OrderAppointment1767600000000 implements MigrationInterface {
  name = 'OrderAppointment1767600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "service_orders" ADD "appointmentAt" TIMESTAMP WITH TIME ZONE`,
    );
    await q.query(
      `ALTER TABLE "service_orders" ADD "appointmentNote" character varying(200)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "service_orders" DROP COLUMN "appointmentNote"`);
    await q.query(`ALTER TABLE "service_orders" DROP COLUMN "appointmentAt"`);
  }
}
