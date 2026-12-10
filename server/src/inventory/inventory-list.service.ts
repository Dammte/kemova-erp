import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ListInventoryDto } from './dto/list-inventory.dto';
import {
  FUZZY_THRESHOLD,
  plain,
  plainSql,
  wordSimilarityFn,
} from '../clients/client-match';
import { fold, foldSql } from '../common/text-search';

export const INVENTORY_PAGE_SIZE = 50;

/** out: none left; low: under its minimum; ok: enough. */
export type StockStatus = 'out' | 'low' | 'ok';

export interface InventoryRow {
  id: string;
  sku: string;
  name: string;
  category: string | null;
  brand: string | null;
  /** The models it fits («Compatible»). */
  model: string | null;
  ubication: string | null;
  provider: string | null;
  stock: number;
  minimalStock: number;
  status: StockStatus;
  salesPrice: string | null;
  costPrice: string | null;
}

export interface InventoryPage {
  total: number;
  /**
   * Nothing had every word typed, so these are the closest spellings
   * («bateria iphon 13» → «Batería iPhone 13»).
   */
  fuzzy: boolean;
  page: number;
  pageSize: number;
  rows: InventoryRow[];
  /** For the filter chips; they ignore the chip filters themselves. */
  counts: {
    all: number;
    low: number;
    out: number;
    byCategory: Record<string, number>;
  };
  /**
   * Design R3 3.7, the line under the title: the whole inventory, whatever
   * is filtered. costValue is what the stock cost, «12.34».
   */
  summary: { parts: number; low: number; out: number; costValue: string };
  /** For the «Marca» and «Proveedor» menus. */
  brands: string[];
  providers: string[];
}

const STOCK = `coalesce(i.stock, 0)`;
const MIN = `coalesce(i."minimalStock", 0)`;
/** Out of stock, or under the minimum that was set. */
const LOW = `(${STOCK} <= 0 OR ${STOCK} < ${MIN})`;
/** What a search looks through, as one text for the close-spelling match. */
const PART_TEXT = plainSql(
  `i.name || ' ' || coalesce(i.model, '') || ' ' || coalesce(i.brand, '') || ' ' || i.sku`,
);
/** Most words a search looks at; the rest are ignored. */
const MAX_WORDS = 5;

/**
 * Design 3.4 «Repuestos»: the parts list with its filters. Stock is the
 * partners' only (decision 5), so there is no store scope here.
 */
@Injectable()
export class InventoryListService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async list(dto: ListInventoryDto): Promise<InventoryPage> {
    const params: unknown[] = [];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    // Search, brand and provider narrow everything, the chips included.
    const base: string[] = [`i."deletedAt" IS NULL`];
    if (dto.brand) base.push(`i.brand = ${p(dto.brand)}`);
    if (dto.provider) base.push(`i.provider = ${p(dto.provider)}`);
    // Every word in the SKU, name, model or brand, in any order and whatever
    // the accents; when none has them all, the closest spellings (Daniel,
    // 2026-12-03: typing mistakes should still find the part).
    let order = 'i.name, i.sku';
    let fuzzy = false;
    const q = dto.q?.trim().slice(0, 100);
    if (q) {
      // The words' values are dropped again if the close spelling is used.
      const mark = params.length;
      const words = [...new Set(fold(q).split(/\s+/).filter(Boolean))]
        .slice(0, MAX_WORDS)
        .map((w) => {
          const like = p(`%${w.replace(/[\\%_]/g, '\\$&')}%`);
          const bare = w.replace(/[^a-z0-9]/g, '');
          const fields = ['i.sku', 'i.name', 'i.model', 'i.brand'].map(
            (f) => `${foldSql(f)} LIKE ${like}`,
          );
          if (bare) fields.push(`${plainSql('i.sku')} LIKE ${p(`%${bare}%`)}`);
          return `(${fields.join(' OR ')})`;
        });
      const exact = `(${words.join(' AND ')})`;
      const [{ found }] = await this.db.query<{ found: boolean }[]>(
        `SELECT EXISTS (SELECT 1 FROM inventory i WHERE ${[...base, exact].join(' AND ')}) AS found`,
        params,
      );
      const similarity = found ? null : await wordSimilarityFn(this.db);
      const text = plain(q);
      if (similarity && text.replace(/[^a-z]/g, '').length >= 3) {
        params.length = mark;
        const score = `${similarity}(${p(text)}, ${PART_TEXT})`;
        base.push(`${score} >= ${p(FUZZY_THRESHOLD)}`);
        order = `${score} DESC, i.name, i.sku`;
        fuzzy = true;
      } else base.push(exact);
    }
    const where = base.join(' AND ');
    const baseParams = [...params];

    const chips: string[] = [];
    if (dto.category) chips.push(`i.category = ${p(dto.category)}`);
    if (dto.low) chips.push(LOW);
    if (dto.out) chips.push(`${STOCK} <= 0`);
    const listWhere = [where, ...chips].join(' AND ');

    const page = dto.page ?? 1;
    const [rows, [{ total }], counts, menus, [summary]] = await Promise.all([
      this.db.query<InventoryRow[]>(
        `SELECT i.id, i.sku, i.name, i.category, i.brand, i.model, i.ubication, i.provider,
                ${STOCK} AS stock, ${MIN} AS "minimalStock",
                CASE WHEN ${STOCK} <= 0 THEN 'out' WHEN ${STOCK} < ${MIN} THEN 'low' ELSE 'ok' END AS status,
                i."salesPrice"::numeric(12,2)::text AS "salesPrice",
                i."costPrice"::numeric(12,2)::text AS "costPrice"
           FROM inventory i
          WHERE ${listWhere}
          ORDER BY ${order}
          LIMIT ${INVENTORY_PAGE_SIZE} OFFSET ${(page - 1) * INVENTORY_PAGE_SIZE}`,
        params,
      ),
      this.db.query<{ total: number }[]>(
        `SELECT count(*)::int AS total FROM inventory i WHERE ${listWhere}`,
        params,
      ),
      this.db.query<
        { category: string | null; n: number; low: number; out: number }[]
      >(
        `SELECT i.category, count(*)::int AS n, count(*) FILTER (WHERE ${LOW})::int AS low,
                count(*) FILTER (WHERE ${STOCK} <= 0)::int AS out
           FROM inventory i WHERE ${where} GROUP BY i.category`,
        baseParams,
      ),
      this.db.query<{ brands: string[] | null; providers: string[] | null }[]>(
        `SELECT array_agg(DISTINCT i.brand ORDER BY i.brand) FILTER (WHERE i.brand <> '') AS brands,
                array_agg(DISTINCT i.provider ORDER BY i.provider) FILTER (WHERE i.provider <> '') AS providers
           FROM inventory i WHERE i."deletedAt" IS NULL`,
      ),
      this.db.query<InventoryPage['summary'][]>(
        `SELECT count(*)::int AS parts,
                count(*) FILTER (WHERE ${LOW})::int AS low,
                count(*) FILTER (WHERE ${STOCK} <= 0)::int AS out,
                coalesce(sum(greatest(${STOCK}, 0) * coalesce(i."costPrice", 0)), 0)::numeric(14,2)::text AS "costValue"
           FROM inventory i WHERE i."deletedAt" IS NULL`,
      ),
    ]);

    const byCategory: Record<string, number> = {};
    let all = 0;
    let low = 0;
    let out = 0;
    for (const c of counts) {
      all += c.n;
      low += c.low;
      out += c.out;
      if (c.category) byCategory[c.category] = c.n;
    }
    return {
      total,
      fuzzy,
      page,
      pageSize: INVENTORY_PAGE_SIZE,
      rows,
      counts: { all, low, out, byCategory },
      summary,
      brands: menus[0]?.brands ?? [],
      providers: menus[0]?.providers ?? [],
    };
  }
}
