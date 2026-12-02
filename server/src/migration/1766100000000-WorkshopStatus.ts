import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The workshop's own status of a partner store's order (Daniel, 2026-12-02),
 * apart from the order status, which stays the store's. Existing orders start
 * from where their device is now.
 */
export class WorkshopStatus1766100000000 implements MigrationInterface {
  name = 'WorkshopStatus1766100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "service_orders" ADD COLUMN "workshopStatus" varchar(20)`,
    );
    await q.query(`
      ALTER TABLE "service_orders" ADD CONSTRAINT "CHK_service_orders_workshop_status"
        CHECK ("workshopStatus" IS NULL OR "workshopStatus" IN ('received', 'repairing', 'waiting_part', 'repaired', 'not_repaired', 'returned'))`);
    await q.query(`
      UPDATE "service_orders" SET "workshopStatus" = CASE
          WHEN location IN ('to_store', 'ready_at_store') THEN 'returned'
          WHEN status = 'pendiente_piezas' THEN 'waiting_part'
          WHEN status IN ('finalizado', 'entregado') AND result = 'not_repaired' THEN 'not_repaired'
          WHEN status IN ('finalizado', 'entregado') THEN 'repaired'
          ELSE 'repairing'
        END
       WHERE location IN ('at_workshop', 'to_store', 'ready_at_store')`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "service_orders" DROP CONSTRAINT "CHK_service_orders_workshop_status"`,
    );
    await q.query(`ALTER TABLE "service_orders" DROP COLUMN "workshopStatus"`);
  }
}
