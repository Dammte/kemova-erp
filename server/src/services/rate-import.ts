import {
  SERVICE_QUALITIES,
  type ServiceQuality,
} from './entities/service.entity';
import { DEFAULT_SERVICES } from './default-services';
import { qualityAllowed, SCREEN_QUALITIES_MESSAGE } from './screen-qualities';
import type { ModelDeviceType } from '../models/entities/model.entity';

/**
 * «Importar tarifas» (tarifas 2026-12-04): a CSV with one rate per line,
 * separated by «;» as Spanish Excel saves it. The same columns «Exportar
 * tarifas» writes, so the current list can be saved, edited and loaded back.
 */
export const RATE_COLUMNS = [
  'marca',
  'modelo',
  'tipo',
  'reparacion',
  'calidad',
  'precio',
  'minutos',
  'tiempo',
  'nota',
  'orientativo',
  'ref_pieza',
  'coste_pieza',
  'disponible',
] as const;

export const MAX_IMPORT_ROWS = 20_000;

export interface RateLine {
  /** Line of the file, counting the header as 1. */
  line: number;
  brand: string;
  model: string;
  deviceType: ModelDeviceType;
  category: string;
  quality: ServiceQuality | null;
  /** With VAT, as the customer pays it. */
  price: number;
  labourMinutes: number | null;
  estimatedTime: string | null;
  note: string | null;
  /** «sí»: still a hypothetical price («Orientativo»). */
  estimated: boolean;
  /** The part the price is worked out from: supplier reference and cost before VAT. */
  partRef: string | null;
  partCost: number | null;
  /**
   * «sí» or «no»: whether the rate is offered. Empty or without the column,
   * a rate already in the list keeps what it has, so a rate turned off by
   * hand stays off (Daniel, 2026-12-06); a new one is offered.
   */
  available: boolean | null;
}

export interface LineProblem {
  line: number;
  message: string;
}

/** Lower case, no accents and no spaces: «Batería » and «bateria» match. */
export const keyOf = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '').toLowerCase();

const QUALITY_WORDS: Record<string, ServiceQuality> = {
  compatible: 'compatible',
  compatiblepremium: 'compatible_premium',
  premium: 'compatible_premium',
  oled: 'oled',
  lcd: 'oled',
  oledflexible: 'oled_flexible',
  softoled: 'oled_flexible',
  remanufacturada: 'remanufacturada',
  originalremanufacturada: 'remanufacturada',
  original: 'original',
  servicepack: 'service_pack',
  originalservicepack: 'service_pack',
};
for (const q of SERVICE_QUALITIES)
  QUALITY_WORDS[keyOf(q).replace(/_/g, '')] = q;

/** «OLED flexible», «oled_flexible» or empty (no quality); undefined if unknown. */
export function parseQuality(text: string): ServiceQuality | null | undefined {
  const k = keyOf(text).replace(/[_-]/g, '');
  if (!k) return null;
  return QUALITY_WORDS[k];
}

const YES_NO = new Map([
  ['si', true],
  ['true', true],
  ['1', true],
  ['x', true],
  ['no', false],
  ['false', false],
  ['0', false],
]);

/** «149», «149,00», «1.149,50» or «149.5». */
export function parseEuros(text: string): number | null {
  let t = text.replace(/[€\s]/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Number(t);
}

/** One CSV line split by «;», with «"» quoting as Excel writes it. */
export function splitLine(line: string, sep = ';'): string[] {
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      out.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  out.push(cell.trim());
  return out;
}

/** The repair's usual service name: «Cambio de pantalla» for «Pantalla». */
export function repairName(category: string): string {
  const known = DEFAULT_SERVICES.find(
    (d) => keyOf(d.category) === keyOf(category),
  );
  return known?.name ?? category;
}

/** Reads the file; the lines with a problem say why and are not loaded. */
export function parseRates(text: string): {
  lines: RateLine[];
  problems: LineProblem[];
} {
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const problems: LineProblem[] = [];
  const header = splitLine(rows[0] ?? '').map(keyOf);
  const at = (name: (typeof RATE_COLUMNS)[number]) => header.indexOf(name);
  const missing = (['marca', 'modelo', 'reparacion', 'precio'] as const).filter(
    (c) => at(c) < 0,
  );
  if (missing.length) {
    return {
      lines: [],
      problems: [
        {
          line: 1,
          message: `Faltan columnas: ${missing.join(', ')}. La primera fila debe ser: ${RATE_COLUMNS.join(';')}`,
        },
      ],
    };
  }
  const lines: RateLine[] = [];
  for (let i = 1; i < rows.length; i++) {
    if (!rows[i].trim()) continue;
    const cells = splitLine(rows[i]);
    const get = (name: (typeof RATE_COLUMNS)[number]) =>
      at(name) < 0 ? '' : (cells[at(name)] ?? '').trim();
    const line = i + 1;
    const bad = (message: string) => problems.push({ line, message });
    const brand = get('marca');
    const model = get('modelo');
    const category = get('reparacion');
    if (!brand || !model || !category) {
      bad('Falta la marca, el modelo o la reparación');
      continue;
    }
    if (brand.length > 50 || model.length > 50 || category.length > 50) {
      bad('Marca, modelo o reparación de más de 50 letras');
      continue;
    }
    const quality = parseQuality(get('calidad'));
    if (quality === undefined) {
      bad(`Calidad desconocida: «${get('calidad')}»`);
      continue;
    }
    // Screens come in Oled (LCD) and Original only; the old qualities may
    // stay in a file only as a rate turned off («disponible» = no).
    if (
      !qualityAllowed(category, quality) &&
      keyOf(get('disponible')) !== 'no'
    ) {
      bad(`${SCREEN_QUALITIES_MESSAGE} Calidad: «${get('calidad')}»`);
      continue;
    }
    const price = parseEuros(get('precio'));
    if (price === null || price <= 0 || price > 5000) {
      bad(`Precio no válido: «${get('precio')}»`);
      continue;
    }
    const minutesText = get('minutos');
    const minutes = minutesText ? Number(minutesText) : null;
    if (
      minutes !== null &&
      (!Number.isInteger(minutes) || minutes < 0 || minutes > 600)
    ) {
      bad(`Minutos no válidos: «${minutesText}»`);
      continue;
    }
    const costText = get('coste_pieza');
    const partCost = costText ? parseEuros(costText) : null;
    if (costText && (partCost === null || partCost < 0 || partCost > 5000)) {
      bad(`Coste de la pieza no válido: «${costText}»`);
      continue;
    }
    const availableText = keyOf(get('disponible'));
    if (availableText && !YES_NO.has(availableText)) {
      bad(`Disponible no válido: «${get('disponible')}» (sí o no)`);
      continue;
    }
    const type = keyOf(get('tipo'));
    if (type && type !== 'movil' && type !== 'tablet') {
      bad(`Tipo no válido: «${get('tipo')}» (movil o tablet)`);
      continue;
    }
    lines.push({
      line,
      brand,
      model,
      deviceType: type === 'tablet' ? 'tablet' : 'movil',
      category,
      quality,
      price,
      labourMinutes: minutes,
      estimatedTime: get('tiempo').slice(0, 50) || null,
      note: get('nota').slice(0, 1000) || null,
      estimated: ['si', 'sí', 'true', '1', 'x'].includes(
        get('orientativo').toLowerCase(),
      ),
      partRef: get('ref_pieza').slice(0, 40) || null,
      partCost,
      available: availableText ? YES_NO.get(availableText)! : null,
    });
  }
  return { lines, problems };
}

/** A rate already in the price list, as the import compares it. */
export interface ExistingRate {
  id: string;
  modelId: string;
  category: string;
  quality: ServiceQuality | null;
  price: number;
  labourMinutes: number | null;
  estimatedTime: string | null;
  description: string | null;
  estimatedPrice: boolean;
  available: boolean;
  partRef?: string | null;
  partCost?: number | null;
  /** The owner typed the cost by hand: an import never overwrites it. */
  partCostManual?: boolean;
}

export interface PlannedChange {
  line: number;
  brand: string;
  model: string;
  repair: string;
  quality: ServiceQuality | null;
  /** Null for a new rate. */
  from: number | null;
  to: number;
}

export interface ImportPlan {
  newBrands: string[];
  /** brand key → models to create. */
  newModels: { brand: string; name: string; deviceType: ModelDeviceType }[];
  create: RateLine[];
  /** Existing rate id → the line that sets it. */
  update: { id: string; line: RateLine }[];
  unchanged: number;
  /** Estimated rates of a model and repair the file prices: no longer offered. */
  hide: string[];
  /** Rates set by hand that the file does not mention for that model and repair: kept. */
  kept: number;
  changes: PlannedChange[];
  problems: LineProblem[];
}

const same = (a: number | null, b: number | null) =>
  (a === null && b === null) ||
  (a !== null && b !== null && Math.abs(a - b) < 0.005);

/**
 * What loading the lines would do. Never deletes: an estimated rate the file
 * replaces is hidden; a rate set by hand is only changed if the file names it.
 */
export function planImport(
  lines: RateLine[],
  brands: { id: string; name: string }[],
  models: { id: string; brandId: string | null; name: string }[],
  existing: ExistingRate[],
): ImportPlan {
  const plan: ImportPlan = {
    newBrands: [],
    newModels: [],
    create: [],
    update: [],
    unchanged: 0,
    hide: [],
    kept: 0,
    changes: [],
    problems: [],
  };
  const brandId = new Map(brands.map((b) => [keyOf(b.name), b.id]));
  const modelId = new Map(
    models.map((m) => [`${m.brandId}|${keyOf(m.name)}`, m.id]),
  );
  const newBrandKeys = new Set<string>();
  const newModelKeys = new Set<string>();
  const rateKey = (model: string, category: string, quality: string | null) =>
    `${model}|${keyOf(category)}|${quality ?? ''}`;
  const byKey = new Map(
    existing.map((r) => [rateKey(r.modelId, r.category, r.quality), r]),
  );
  const claimed = new Set<string>();
  const seen = new Set<string>();
  const pairs = new Set<string>();

  for (const l of lines) {
    const bKey = keyOf(l.brand);
    const bId = brandId.get(bKey);
    if (!bId && !newBrandKeys.has(bKey)) {
      newBrandKeys.add(bKey);
      plan.newBrands.push(l.brand);
    }
    const mRef = bId ? modelId.get(`${bId}|${keyOf(l.model)}`) : undefined;
    // A model to create is known by brand and name until it has an id.
    const mKey = mRef ?? `new:${bKey}|${keyOf(l.model)}`;
    if (!mRef && !newModelKeys.has(mKey)) {
      newModelKeys.add(mKey);
      plan.newModels.push({
        brand: l.brand,
        name: l.model,
        deviceType: l.deviceType,
      });
    }
    const key = rateKey(mKey, l.category, l.quality);
    if (seen.has(key)) {
      plan.problems.push({
        line: l.line,
        message:
          'Repetida: el mismo modelo, reparación y calidad ya está más arriba',
      });
      continue;
    }
    seen.add(key);
    pairs.add(`${mKey}|${keyOf(l.category)}`);
    const change = (from: number | null): PlannedChange => ({
      line: l.line,
      brand: l.brand,
      model: l.model,
      repair: l.category,
      quality: l.quality,
      from,
      to: l.price,
    });
    // The same rate, or an estimated one without quality that becomes this one.
    let found = byKey.get(key);
    if (!found && l.quality) {
      const plain = byKey.get(rateKey(mKey, l.category, null));
      if (plain?.estimatedPrice && !claimed.has(plain.id)) found = plain;
    }
    if (!found || claimed.has(found.id)) {
      plan.create.push(l);
      plan.changes.push(change(null));
      continue;
    }
    claimed.add(found.id);
    const unchanged =
      same(found.price, l.price) &&
      found.quality === l.quality &&
      found.estimatedPrice === l.estimated &&
      (l.available === null || found.available === l.available) &&
      (l.labourMinutes === null || found.labourMinutes === l.labourMinutes) &&
      (l.estimatedTime === null || found.estimatedTime === l.estimatedTime) &&
      (l.note === null || found.description === l.note) &&
      (found.partCostManual ||
        ((l.partRef === null || found.partRef === l.partRef) &&
          (l.partCost === null || same(found.partCost ?? null, l.partCost))));
    if (unchanged) plan.unchanged++;
    else {
      plan.update.push({ id: found.id, line: l });
      if (!same(found.price, l.price)) plan.changes.push(change(found.price));
    }
  }

  for (const r of existing) {
    if (claimed.has(r.id) || !pairs.has(`${r.modelId}|${keyOf(r.category)}`))
      continue;
    if (r.estimatedPrice && r.available) plan.hide.push(r.id);
    else if (!r.estimatedPrice) plan.kept++;
  }
  return plan;
}

/** «Exportar tarifas»: the same columns, so the file can be loaded back. */
export function ratesCsv(
  rows: {
    brand: string;
    model: string;
    deviceType: string | null;
    category: string;
    quality: string | null;
    price: number;
    labourMinutes: number | null;
    estimatedTime: string | null;
    description: string | null;
    estimated: boolean;
    partRef?: string | null;
    partCost?: number | null;
    available?: boolean;
  }[],
): string {
  const cell = (v: string | number | null) => {
    const s = v === null ? '' : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const money = (n: number) => n.toFixed(2).replace('.', ',');
  const lines = rows.map((r) =>
    [
      r.brand,
      r.model,
      r.deviceType === 'tablet' ? 'tablet' : 'movil',
      r.category,
      r.quality ?? '',
      money(r.price),
      r.labourMinutes,
      r.estimatedTime,
      r.description,
      r.estimated ? 'sí' : '',
      r.partRef ?? null,
      r.partCost != null ? money(r.partCost) : null,
      r.available === false ? 'no' : 'sí',
    ]
      .map(cell)
      .join(';'),
  );
  // The BOM makes Excel read the accents right.
  return `\uFEFF${RATE_COLUMNS.join(';')}\n${lines.join('\n')}\n`;
}
