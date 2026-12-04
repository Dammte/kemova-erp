import { load } from 'cheerio';
import { parseMoney } from './web-reader';

/**
 * Daniel, 2026-12-04: the supplier's whole price list, to price Kemova's
 * repairs. It is read from the shop's category pages, the same pages a person
 * browses: only GETs, at a slow pace, and nothing is ever sent to the shop.
 */
export interface CatalogProduct {
  ref: string | null;
  name: string;
  /** The price the shop shows to this account (its discount applied), with VAT: «16.1». */
  price: string;
  /** The price before the account's discount, when the shop shows it. */
  basePrice: string | null;
  available: string | null;
  url: string;
}

export interface CatalogPage {
  products: CatalogProduct[];
  /** «Mostrando 1-12 de 12199 artículo(s)» → 12199. */
  total: number | null;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** One listing page of a PrestaShop 1.7 shop («classic»-like themes). */
export function readCatalogPage(html: string, pageUrl: string): CatalogPage {
  const $ = load(html);
  const products: CatalogProduct[] = [];
  // The listing only: shops repeat featured products in side blocks.
  const scope = $('#js-product-list').length
    ? '#js-product-list .product-miniature'
    : '.product-miniature';
  $(scope).each((_, card) => {
    const row = $(card);
    const link = row.find('.product-title a').first();
    const name = clean(link.text());
    const href = link.attr('href');
    const price = parseMoney(clean(row.find('.price').first().text()) || null);
    if (!name || !href || !price) return;
    let url: string;
    try {
      url = new URL(href, pageUrl).toString();
    } catch {
      return;
    }
    const ref =
      clean(row.find('.pl_reference strong, .product-reference').first().text())
        .replace(/^Referencia:\s*/i, '')
        .slice(0, 40) || null;
    const base = parseMoney(
      clean(row.find('.regular-price').first().text()) || null,
    );
    products.push({
      ref,
      name: name.slice(0, 200),
      price,
      basePrice: base && Number(base) > Number(price) ? base : null,
      available:
        clean(
          row.find('.pl-availability, .product-availability').first().text(),
        )
          .replace(/^\W+/, '')
          .slice(0, 60) || null,
      url,
    });
  });
  const shown = /de\s+([\d.]+)\s+art[íi]culo/i.exec(clean($('body').text()));
  return {
    products,
    total: shown ? Number(shown[1].replace(/\./g, '')) : null,
  };
}

/** What the reader needs from a logged-in session: a page by its path. */
export interface CatalogSite {
  page(path: string): Promise<{ url: string; html: string }>;
}

export interface CatalogOptions {
  /** Products per page asked for (PrestaShop's resultsPerPage). */
  perPage?: number;
  /** Pause between pages, to read at a person's pace. */
  delayMs?: number;
  /** Never more pages than this, whatever the shop says. */
  maxPages?: number;
  onPage?: (page: number, found: number, total: number | null) => void;
  sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Reads a category page after page until it ends. Duplicates (by link) are kept once. */
export async function readCatalog(
  site: CatalogSite,
  categoryPath: string,
  options: CatalogOptions = {},
): Promise<{ products: CatalogProduct[]; total: number | null }> {
  const perPage = options.perPage ?? 48;
  const delayMs = options.delayMs ?? 2000;
  const maxPages = options.maxPages ?? 2000;
  const sleep = options.sleep ?? wait;
  const seen = new Map<string, CatalogProduct>();
  let total: number | null = null;
  for (let n = 1; n <= maxPages; n++) {
    if (n > 1) await sleep(delayMs);
    const sep = categoryPath.includes('?') ? '&' : '?';
    const { url, html } = await site.page(
      `${categoryPath}${sep}page=${n}&resultsPerPage=${perPage}`,
    );
    const read = readCatalogPage(html, url);
    total = read.total ?? total;
    let added = 0;
    for (const p of read.products) {
      if (!seen.has(p.url)) {
        seen.set(p.url, p);
        added++;
      }
    }
    options.onPage?.(n, seen.size, total);
    // The shop repeats its last page past the end: stop when nothing is new.
    if (!added || (total !== null && seen.size >= total)) break;
  }
  return { products: [...seen.values()], total };
}

const csvCell = (v: string | null) => {
  const s = v ?? '';
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** «ref;nombre;precio;precio_base;iva;stock;url», for Excel (BOM) and the pricing sheet. */
export function catalogCsv(products: CatalogProduct[], vatPct: number): string {
  const head = 'ref;nombre;precio;precio_base;iva;stock;url';
  const money = (v: string | null) => (v ? v.replace('.', ',') : '');
  const rows = products.map((p) =>
    [
      csvCell(p.ref),
      csvCell(p.name),
      money(p.price),
      money(p.basePrice),
      vatPct ? 'con' : 'sin',
      csvCell(p.available),
      csvCell(p.url),
    ].join(';'),
  );
  return `\uFEFF${[head, ...rows].join('\r\n')}\r\n`;
}
