import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Daniel, 2026-12-10: a partner store's order is invoiced when the workshop
 * finishes it, for its price minus the store's commission. The commission was
 * frozen at delivery on what the customer had paid; this freezes it on every
 * finished order, on its price: with the rule already frozen on the order,
 * else the order's own, else the store's. A warranty claim earns nothing.
 * Reports already closed for Odoo keep their own frozen lines.
 */
export class CommissionAtFinish1768000000000 implements MigrationInterface {
  name = 'CommissionAtFinish1768000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      WITH rule AS (
        SELECT o.id,
               CASE WHEN o."commissionType" IS NOT NULL
                      THEN o."commissionType"
                    WHEN o."commissionOverrideType" IS NOT NULL
                      THEN o."commissionOverrideType"
                    ELSE s."commissionType" END AS type,
               CASE WHEN o."commissionType" IS NOT NULL
                      THEN o."commissionValue"
                    WHEN o."commissionOverrideType" IS NOT NULL
                      THEN o."commissionOverrideValue"
                    ELSE s."commissionValue" END AS value,
               greatest(coalesce(o."totalPrice", 0), 0) AS price,
               o."warrantyOfId" IS NOT NULL AS warranty
          FROM service_orders o
          JOIN stores s ON s.id = o."storeId" AND NOT s."isMain"
         WHERE o."finishedAt" IS NOT NULL
      )
      UPDATE service_orders o
         SET "commissionType" = rule.type,
             "commissionValue" = rule.value,
             "commissionAmount" = CASE
               WHEN rule.warranty THEN 0
               WHEN rule.type = 'percent' THEN round(rule.price * rule.value / 100, 2)
               ELSE greatest(0, least(rule.value, rule.price)) END
        FROM rule
       WHERE rule.id = o.id AND rule.type IS NOT NULL AND rule.value IS NOT NULL
    `);
  }

  public async down(): Promise<void> {
    // The amounts frozen on what was paid cannot be told apart afterwards:
    // nothing to undo. Closed reports keep their own lines either way.
  }
}
