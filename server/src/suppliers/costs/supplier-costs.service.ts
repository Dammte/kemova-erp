import {
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { SupplierWebService } from '../web/supplier-web.service';
import { costFrom, untilNext } from './supplier-cost';

/** A run of «Actualizar costes», as the inventory shows it. */
export interface CostRun {
  trigger: 'manual' | 'nightly';
  startedAt: string;
  finishedAt: string | null;
  /** Parts looked up. */
  checked: number;
  /** Of them, the ones whose supplier price changed. */
  changed: number;
  notFound: number;
  ambiguous: number;
  noPrice: number;
  /** Parts left for the next run (each run reads at most MAX_PARTS). */
  left: number;
  /** Why a supplier could not be read, when one could not. */
  problems: string[];
}

/** At most this many searches per run, so the supplier's web is not flooded. */
export const MAX_PARTS = 200;
/** The nightly run, local time of the server (Kemova's PC). */
const NIGHTLY = { hour: 3, minute: 30 };

const sleep = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();

/**
 * Daniel, 2026-12-02 («Los dos»): the price each part costs at its supplier
 * today, read from the supplier's search (GET only), on demand and every
 * night. It never touches the average cost purchases leave, nor any price:
 * prices are only suggested from it.
 */
@Injectable()
export class SupplierCostsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SupplierCostsService.name);
  private current: CostRun | null = null;
  private last: CostRun | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly web: SupplierWebService,
    private readonly audit: AuditService,
  ) {}

  /** The run in progress, or else the last one, and how many parts have a reference. */
  async status() {
    const [{ parts }] = await this.db.query<{ parts: number }[]>(
      `SELECT count(*)::int AS parts FROM inventory
        WHERE "deletedAt" IS NULL AND "supplierRef" IS NOT NULL`,
    );
    return {
      running: this.current !== null,
      run: this.current ?? this.last,
      parts,
    };
  }

  /** Starts a run and answers at once: it takes a while (a search per part). */
  start(trigger: CostRun['trigger'], actorId: string | null): CostRun {
    if (this.current) {
      throw new ConflictException('Ya se están actualizando los costes.');
    }
    const run: CostRun = {
      trigger,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      checked: 0,
      changed: 0,
      notFound: 0,
      ambiguous: 0,
      noPrice: 0,
      left: 0,
      problems: [],
    };
    this.current = run;
    void this.work(run, actorId)
      .catch((e: Error) => {
        run.problems.push('Se ha cortado a mitad. Vuelve a intentarlo.');
        this.logger.error(`Supplier costs failed: ${e.message}`);
      })
      .finally(() => {
        run.finishedAt = new Date().toISOString();
        this.last = run;
        this.current = null;
      });
    return run;
  }

  /** Resolves when no run is going on (tests, shutdown). */
  async idle(): Promise<void> {
    while (this.current) await sleep(20);
  }

  private async work(run: CostRun, actorId: string | null) {
    await this.adoptRefs();
    const suppliers = await this.db.query<{ id: string; name: string }[]>(
      `SELECT id, name FROM suppliers
        WHERE active AND connection IS NOT NULL AND "credentialsUpdatedAt" IS NOT NULL
        ORDER BY name`,
    );
    const pause = Number(process.env.SUPPLIER_COST_DELAY_MS ?? 1500);
    let budget = MAX_PARTS;
    for (const supplier of suppliers) {
      const parts = await this.db.query<
        { id: string; ref: string; cost: string | null }[]
      >(
        `SELECT id, "supplierRef" AS ref, "supplierCost"::text AS cost
           FROM inventory
          WHERE "deletedAt" IS NULL AND "supplierRef" IS NOT NULL
            AND lower(trim(provider)) = lower(trim($1))
          ORDER BY "supplierCostAt" ASC NULLS FIRST, id`,
        [supplier.name],
      );
      const now = parts.slice(0, budget);
      run.left += parts.length - now.length;
      budget -= now.length;
      if (now.length === 0) continue;
      let index = 0;
      try {
        const site = await this.web.open(supplier.id);
        for (; index < now.length; index++) {
          const part = now[index];
          if (index > 0) await sleep(pause);
          const found = costFrom(await site.search(part.ref), part.ref);
          await this.db.query(
            `UPDATE inventory SET "supplierCostStatus" = $2, "supplierCostAt" = now(),
                    "supplierCost" = coalesce($3::numeric, "supplierCost")
              WHERE id = $1`,
            [part.id, found.status, found.cost],
          );
          run.checked++;
          if (found.status === 'NO_ENCONTRADA') run.notFound++;
          if (found.status === 'AMBIGUA') run.ambiguous++;
          if (found.status === 'SIN_PRECIO') run.noPrice++;
          if (
            found.cost !== null &&
            (part.cost === null || Number(part.cost) !== Number(found.cost))
          ) {
            run.changed++;
          }
        }
      } catch (e) {
        // The rest of this supplier's parts wait for the next run.
        run.left += now.length - index;
        run.problems.push(`${supplier.name}: ${(e as Error).message}`);
      }
    }
    await this.audit.record({
      action: 'SUPPLIER_COSTS_UPDATED',
      actorUserId: actorId,
      entityType: 'inventory',
      metadata: {
        trigger: run.trigger,
        checked: run.checked,
        changed: run.changed,
        notFound: run.notFound,
        ambiguous: run.ambiguous,
        noPrice: run.noPrice,
        left: run.left,
        problems: run.problems,
      },
    });
  }

  /**
   * Parts without a reference take the one their supplier's invoices gave
   * them («Importar factura» keeps each line's reference), the latest winning.
   */
  private async adoptRefs() {
    await this.db.query(
      `UPDATE inventory p SET "supplierRef" = x.ref
         FROM (SELECT DISTINCT ON (l."inventoryId") l."inventoryId", l.ref, i."providerKey"
                 FROM purchase_invoice_lines l
                 JOIN purchase_invoices i ON i.id = l."invoiceId"
                WHERE l."inventoryId" IS NOT NULL AND l.ref IS NOT NULL
                ORDER BY l."inventoryId", i."createdAt" DESC) x
        WHERE p.id = x."inventoryId" AND p."supplierRef" IS NULL
          AND p."deletedAt" IS NULL
          AND lower(trim(p.provider)) = x."providerKey"`,
    );
  }

  onModuleInit() {
    if (process.env.SUPPLIER_COST_NIGHTLY_DISABLED === 'true') return;
    const plan = () => {
      const wait = untilNext(new Date(), NIGHTLY.hour, NIGHTLY.minute);
      this.timer = setTimeout(() => {
        try {
          this.start('nightly', null);
        } catch {
          // A run started by hand is still going: this night's is skipped.
        }
        plan();
      }, wait);
      this.timer.unref();
    };
    plan();
  }

  onModuleDestroy() {
    if (this.timer) clearTimeout(this.timer);
  }
}
