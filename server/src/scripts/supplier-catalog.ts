/**
 * Saves a supplier's price list (one category of its shop, every page) as a CSV.
 *
 *   npm run supplier:catalog:prod -- --ruta /9536-repuestos --salida D:\Kemova\tarifas\catalogo.csv
 *
 * Optional: --proveedor <id> (needed only with more than one supplier connected
 * to its web), --por-pagina 48, --pausa 2000 (ms between pages).
 *
 * Daniel, 2026-12-04. It logs in with the credentials saved in Proveedores and
 * then only reads pages (GET), one at a time with a pause: it never adds to the
 * cart or sends anything else to the shop. The ERP's database is not changed;
 * only an audit entry records that the list was read.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { writeFileSync } from 'fs';
import { AppModule } from '../app.module';
import { AuditService } from '../audit/audit.service';
import { SuppliersService } from '../suppliers/suppliers.service';
import { SupplierWebService } from '../suppliers/web/supplier-web.service';
import { catalogCsv, readCatalog } from '../suppliers/web/web-catalog';
import { vatOf } from '../suppliers/web/web-config';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const path = arg('ruta');
  const out = arg('salida');
  const perPage = Number(arg('por-pagina') ?? 48);
  const delayMs = Number(arg('pausa') ?? 2000);
  if (!path?.startsWith('/') || !out) {
    console.error(
      'Uso: --ruta /9536-repuestos --salida catalogo.csv [--proveedor <id>] [--por-pagina 48] [--pausa 2000]',
    );
    process.exit(2);
  }
  if (!(perPage >= 1 && perPage <= 100) || !(delayMs >= 1000)) {
    console.error('--por-pagina va de 1 a 100 y --pausa es de 1000 ms o más.');
    process.exit(2);
  }

  // A one-off reading: the server's own timers (nightly costs, purges) stay off.
  process.env.SUPPLIER_COST_NIGHTLY_DISABLED = 'true';
  process.env.DEVICE_SECRET_PURGE_DISABLED = 'true';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const suppliers = app.get(SuppliersService);
    let id = arg('proveedor');
    if (!id) {
      const connected = (await suppliers.list()).filter(
        (s) => s.active && s.connection?.kind === 'html',
      );
      if (connected.length !== 1) {
        throw new Error(
          `Hay ${connected.length} proveedores conectados a su web: indica --proveedor <id>.`,
        );
      }
      id = connected[0].id;
    }
    const supplier = await suppliers.findOne(id);
    const site = await app.get(SupplierWebService).open(id);
    const started = Date.now();
    const { products, total } = await readCatalog(site, path, {
      perPage,
      delayMs,
      onPage: (n, found, all) =>
        console.log(
          `Página ${n}: ${found}${all ? ` de ${all}` : ''} productos`,
        ),
    });
    writeFileSync(
      out,
      catalogCsv(products, vatOf(supplier.connection!)),
      'utf8',
    );
    await app.get(AuditService).record({
      action: 'SUPPLIER_CATALOG_READ',
      entityType: 'supplier',
      entityId: id,
      metadata: { path, products: products.length, total },
    });
    console.log(
      `${products.length} productos guardados en ${out} (${Math.round((Date.now() - started) / 60000)} min).`,
    );
    if (total !== null && products.length < total) {
      console.warn(
        `La tienda dice que hay ${total}: faltan ${total - products.length}. Vuelve a ejecutarlo más tarde.`,
      );
    }
  } finally {
    await app.close();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
