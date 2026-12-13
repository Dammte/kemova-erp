import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD = `'received', 'waiting_parts', 'ready', 'reminder_15', 'reminder_30'`;
const NEW = `'received', 'waiting_parts', 'waiting_client', 'ready', 'reminder_15', 'reminder_30', 'delivered', 'cancelled'`;

/** Notices for the statuses that had none: waiting on the client, delivered and cancelled. */
export class StatusNotices1768400000000 implements MigrationInterface {
  name = 'StatusNotices1768400000000';

  public async up(q: QueryRunner): Promise<void> {
    await this.allow(q, NEW);
  }

  public async down(q: QueryRunner): Promise<void> {
    const list = `('waiting_client', 'delivered', 'cancelled')`;
    await q.query(`DELETE FROM "order_notices" WHERE "trigger" IN ${list}`);
    await q.query(`DELETE FROM "message_templates" WHERE "trigger" IN ${list}`);
    await this.allow(q, OLD);
  }

  private async allow(q: QueryRunner, triggers: string): Promise<void> {
    for (const table of ['message_templates', 'order_notices']) {
      await q.query(
        `ALTER TABLE "${table}" DROP CONSTRAINT "CHK_${table}_trigger"`,
      );
      await q.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "CHK_${table}_trigger" CHECK ("trigger" IN (${triggers}))`,
      );
    }
  }
}
