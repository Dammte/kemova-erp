import { readFileSync } from 'fs';
import { join } from 'path';
import { catalogCsv, readCatalog, readCatalogPage } from './web-catalog';

const BASE = 'https://b2b.proveedor.test';
const html = readFileSync(
  join(__dirname, '../../../test/fixtures/prestashop/category.html'),
  'utf8',
);

/** A shop page with the given products, as the listing shows them. */
const listing = (names: string[], total: number) =>
  `<div id="js-product-list">${names
    .map(
      (n) =>
        `<article class="product-miniature"><h3 class="product-title"><a href="/p/${n}.html">${n}</a></h3><span class="price">10,00 €</span></article>`,
    )
    .join('')}</div><p>Mostrando de ${total} artículo(s)</p>`;

describe('reading the supplier price list', () => {
  it('reads the listing only, with the reference, the price shown, the price before the discount and the stock', () => {
    const page = readCatalogPage(html, `${BASE}/9536-repuestos?page=1`);
    expect(page.total).toBe(1203);
    expect(page.products).toEqual([
      {
        ref: 'PT0011',
        name: 'Pantalla iPhone 11 Incell FHD+',
        price: '16.1',
        basePrice: '16.95',
        available: 'En stock',
        url: `${BASE}/repuestos/601-pantalla-iphone-11-incell.html`,
      },
      {
        ref: null,
        name: 'Batería Motorola G34; "Premium"',
        price: '1034.5',
        basePrice: null,
        available: null,
        url: `${BASE}/repuestos/602-bateria-moto-g34.html`,
      },
    ]);
  });

  it('walks the pages at a pause, asking for the page size, until nothing new comes', async () => {
    const pages: Record<number, string[]> = {
      1: ['a', 'b'],
      2: ['c', 'b'],
      3: ['c'],
    };
    const asked: string[] = [];
    const pauses: number[] = [];
    const site = {
      page: (path: string) => {
        asked.push(path);
        const n = Number(/page=(\d+)/.exec(path)![1]);
        return Promise.resolve({
          url: `${BASE}${path}`,
          html: listing(pages[n] ?? [], 99),
        });
      },
    };
    const result = await readCatalog(site, '/9536-repuestos', {
      perPage: 2,
      delayMs: 1500,
      sleep: (ms) => {
        pauses.push(ms);
        return Promise.resolve();
      },
    });
    expect(result.products.map((p) => p.name)).toEqual(['a', 'b', 'c']);
    expect(asked).toEqual([
      '/9536-repuestos?page=1&resultsPerPage=2',
      '/9536-repuestos?page=2&resultsPerPage=2',
      '/9536-repuestos?page=3&resultsPerPage=2',
    ]);
    expect(pauses).toEqual([1500, 1500]);
  });

  it('stops once it has as many products as the shop says, and never past the page limit', async () => {
    const site = {
      page: (path: string) =>
        Promise.resolve({
          url: `${BASE}${path}`,
          html: listing([`x${/page=(\d+)/.exec(path)![1]}`], 2),
        }),
    };
    const sleep = () => Promise.resolve();
    expect(
      (await readCatalog(site, '/c?q=1', { sleep })).products,
    ).toHaveLength(2);
    expect(
      (await readCatalog(site, '/c', { sleep, maxPages: 1 })).products,
    ).toHaveLength(1);
  });

  it('writes a CSV for Excel and the pricing sheet', () => {
    const { products } = readCatalogPage(html, BASE);
    expect(catalogCsv(products, 21)).toBe(
      '\uFEFFref;nombre;precio;precio_base;iva;stock;url\r\n' +
        `PT0011;Pantalla iPhone 11 Incell FHD+;16,1;16,95;con;En stock;${BASE}/repuestos/601-pantalla-iphone-11-incell.html\r\n` +
        `;"Batería Motorola G34; ""Premium""";1034,5;;con;;${BASE}/repuestos/602-bateria-moto-g34.html\r\n`,
    );
  });
});
