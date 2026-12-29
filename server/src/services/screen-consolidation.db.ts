import type { ServiceQuality } from './entities/service.entity';
import {
  screenRatesOf,
  type ScreenAction,
  type ScreenModel,
} from './screen-consolidation';

/** What the consolidation needs of a database connection or transaction. */
export interface Queryable {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

/** The models that have a «Pantalla» rate, with those rates. */
export async function loadScreenModels(db: Queryable): Promise<ScreenModel[]> {
  const rows = (await db.query(
    `SELECT m.id AS mid, b.name AS brand, m.name, m."deviceType", m."screenType",
            s.id, s.category, s.quality, s.available, s.price
       FROM services s JOIN model m ON m.id = s."modelId" LEFT JOIN brand b ON b.id = m."brandId"
      ORDER BY b.name, m.name`,
  )) as {
    mid: string;
    brand: string | null;
    name: string;
    deviceType: string | null;
    screenType: 'oled' | 'lcd';
    id: string;
    category: string | null;
    quality: ServiceQuality | null;
    available: boolean;
    price: string;
  }[];
  const byModel = new Map<string, ScreenModel>();
  for (const r of screenRatesOf(rows)) {
    // «Pantalla» and «Pantalla + batería» are planned apart.
    const key = `${r.mid}|${(r.category ?? '').toLowerCase()}`;
    const bundle = /bater/i.test(r.category ?? '');
    const m = byModel.get(key) ?? {
      id: r.mid,
      brand: r.brand ?? '',
      name: bundle ? `${r.name} (pantalla + batería)` : r.name,
      baseName: r.name,
      deviceType: r.deviceType,
      screenType: r.screenType,
      rates: [],
    };
    m.rates.push({
      id: r.id,
      quality: r.quality,
      available: r.available,
      price: Number(r.price),
    });
    byModel.set(key, m);
  }
  return [...byModel.values()];
}

/** The undo file's lines: what each row was before. Header first. */
export type UndoRow = ['rate' | 'model', string, string, string, string];
export const UNDO_HEADER = ['tipo', 'id', 'calidad', 'disponible', 'pantalla'];

/** Applies the plan (inside the caller's transaction) and returns how to undo it. */
export async function applyScreenActions(
  db: Queryable,
  actions: ScreenAction[],
): Promise<UndoRow[]> {
  const undo: UndoRow[] = [];
  for (const a of actions) {
    if (a.kind === 'screenType') {
      undo.push(['model', a.modelId, '', '', a.from]);
      await db.query(`UPDATE model SET "screenType" = $2 WHERE id = $1`, [
        a.modelId,
        a.to,
      ]);
    } else {
      // Only rates that were offered are touched, so «available» was true.
      undo.push(['rate', a.id, a.from ?? '', 'true', '']);
      if (a.kind === 'relabel') {
        await db.query(`UPDATE services SET quality = $2 WHERE id = $1`, [
          a.id,
          a.to,
        ]);
      } else {
        await db.query(`UPDATE services SET available = false WHERE id = $1`, [
          a.id,
        ]);
      }
    }
  }
  return undo;
}

/** Puts every row back as the undo file says. */
export async function undoScreenActions(
  db: Queryable,
  rows: UndoRow[],
): Promise<void> {
  for (const [type, id, quality, available, screenType] of rows) {
    if (type === 'rate') {
      await db.query(
        `UPDATE services SET quality = $2, available = $3 WHERE id = $1`,
        [id, quality || null, available === 'true'],
      );
    } else {
      await db.query(`UPDATE model SET "screenType" = $2 WHERE id = $1`, [
        id,
        screenType,
      ]);
    }
  }
}
