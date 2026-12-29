/**
 * Leaves the screen repairs with two qualities, Oled (LCD on models that are
 * LCD from the factory) and Original (Daniel, 2026-12-28). Nothing is deleted:
 * rates are relabelled or hidden, and the old values go to an undo file.
 *
 *   npm run screens:consolidate -- --salida D:\Kemova\tarifas\pantallas          (only reports)
 *   npm run screens:consolidate -- --salida D:\Kemova\tarifas\pantallas --aplicar
 *   npm run screens:consolidate -- --deshacer D:\Kemova\tarifas\pantallas\deshacer-XXXX.csv
 *
 * Optional: --ocultar-todas hides the old qualities even when the model
 * would be left without an Oled (by default those stay offered and are listed).
 * --compatible-como-oled: a «compatible» screen on a model with no Oled becomes
 * its Oled (Daniel, 2026-12-29). The ones on models that are OLED from the factory
 * may be LCD/Incell, so they are listed in compatible-a-oled.csv to check.
 * Make a database copy before --aplicar and --deshacer.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { planScreens } from '../services/screen-consolidation';
import {
  applyScreenActions,
  loadScreenModels,
  undoScreenActions,
  UNDO_HEADER,
  type UndoRow,
} from '../services/screen-consolidation.db';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const flag = (name: string) => process.argv.includes(`--${name}`);
const cell = (v: unknown) => {
  const s =
    v === null || v === undefined ? '' : String(v as string | number | boolean);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: unknown[][]) =>
  `\uFEFF${rows.map((r) => r.map(cell).join(';')).join('\n')}\n`;

async function main() {
  const out = arg('salida');
  const undo = arg('deshacer');
  if (!out && !undo) {
    console.error(
      'Uso: --salida <carpeta> [--aplicar] [--ocultar-todas] [--compatible-como-oled] | --deshacer <archivo.csv>',
    );
    process.exit(2);
  }
  process.env.SUPPLIER_COST_NIGHTLY_DISABLED = 'true';
  process.env.DEVICE_SECRET_PURGE_DISABLED = 'true';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const db = app.get(DataSource);
    if (undo) {
      const lines = readFileSync(undo, 'utf8')
        .replace(/^\uFEFF/, '')
        .trim()
        .split('\n')
        .slice(1);
      await db.transaction((m) =>
        undoScreenActions(m, lines.map((l) => l.split(';')) as UndoRow[]),
      );
      console.log(
        `Deshecho: ${lines.length} cambios devueltos a como estaban.`,
      );
      return;
    }

    const groups = await loadScreenModels(db);
    const byRate = new Map(
      groups.flatMap((g) => g.rates.map((r) => [r.id, g])),
    );
    const plan = planScreens(groups, {
      hideAll: flag('ocultar-todas'),
      compatibleAsOled: flag('compatible-como-oled'),
    });
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const dir = join(out!, `pantallas-${stamp}`);
    mkdirSync(dir, { recursive: true });
    const owner = (a: (typeof plan.actions)[number]) =>
      ('id' in a ? byRate.get(a.id) : undefined) ??
      groups.find((g) => g.id === a.modelId)!;
    writeFileSync(
      join(dir, 'plan.csv'),
      csv([
        [
          'accion',
          'marca',
          'modelo',
          'tarifa',
          'calidad_antes',
          'calidad_despues',
        ],
        ...plan.actions.map((a) => [
          a.kind,
          owner(a).brand,
          owner(a).name,
          'id' in a ? a.id : '',
          'from' in a ? a.from : '',
          a.kind === 'relabel' ? a.to : a.kind === 'hide' ? 'oculta' : a.to,
        ]),
      ]),
    );
    writeFileSync(
      join(dir, 'revisar.csv'),
      csv([
        ['marca', 'modelo', 'pantalla_de_fabrica', 'motivo'],
        ...plan.review.map((r) => [
          r.model.brand,
          r.model.name,
          r.model.screenType,
          r.reason,
        ]),
        ...plan.kept.map((k) => [
          k.model.brand,
          k.model.name,
          k.model.screenType,
          `Se queda ofrecida la calidad ${k.rate.quality} (${k.rate.price} €): el modelo no tiene Oled.`,
        ]),
      ]),
    );
    if (flag('compatible-como-oled')) {
      const rows = plan.actions.flatMap((a) => {
        if (a.kind !== 'relabel' || a.from !== 'compatible') return [];
        const g = owner(a);
        const r = g.rates.find((x) => x.id === a.id);
        return [
          [
            g.brand,
            g.name,
            g.screenType === 'lcd' ? 'LCD de fábrica' : 'OLED de fábrica',
            r?.price ?? '',
          ],
        ];
      });
      writeFileSync(
        join(dir, 'compatible-a-oled.csv'),
        csv([['marca', 'modelo', 'pantalla_de_fabrica', 'precio'], ...rows]),
      );
    }
    const count = (k: string) =>
      plan.actions.filter((a) => a.kind === k).length;
    console.log(
      `Pantallas por modelo (Pantalla y Pantalla + batería): ${groups.length}. Cambiar a LCD: ${count('screenType')}. Renombrar: ${count('relabel')}. Ocultar: ${count('hide')}. A revisar: ${plan.review.length + plan.kept.length}.`,
    );
    console.log(`Informe en ${dir}`);
    if (!flag('aplicar')) {
      console.log('No se ha cambiado nada. Añade --aplicar para hacerlo.');
      return;
    }
    const undoRows = await db.transaction((m) =>
      applyScreenActions(m, plan.actions),
    );
    const undoFile = join(dir, 'deshacer.csv');
    writeFileSync(undoFile, csv([UNDO_HEADER, ...undoRows]));
    console.log(
      `Aplicado. Para deshacerlo: npm run screens:consolidate -- --deshacer ${undoFile}`,
    );
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
