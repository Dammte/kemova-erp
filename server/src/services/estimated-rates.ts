/**
 * «Tarifas orientativas» (Daniel, 2026-12-04): a starting price for the usual
 * repairs of every model in the catalogue, so the counter has a reference
 * from day one. The prices are hypothetical, by the model's range, VAT
 * included; each one is marked «Orientativo» until the owner sets its price.
 */

/** How expensive a model's parts are, roughly. */
export type Tier = 'budget' | 'mid' | 'high' | 'premium';

export interface EstimatedRepair {
  category: string;
  name: string;
  description: string;
  labourMinutes: number;
  estimatedTime: string;
  /** The part quality, when the price depends on it. */
  quality: 'compatible' | null;
  price: Record<Tier, number>;
}

/** The repairs priced for every phone, in the categories of the price list. */
export const PHONE_REPAIRS: readonly EstimatedRepair[] = [
  {
    category: 'Pantalla',
    name: 'Cambio de pantalla',
    description: 'Pantalla y táctil compatibles',
    labourMinutes: 45,
    estimatedTime: '1-2 h',
    quality: 'compatible',
    price: { budget: 69, mid: 99, high: 149, premium: 249 },
  },
  {
    category: 'Batería',
    name: 'Cambio de batería',
    description: 'Sustitución de la batería',
    labourMinutes: 30,
    estimatedTime: '1 h',
    quality: null,
    price: { budget: 45, mid: 55, high: 69, premium: 89 },
  },
  {
    category: 'Conector de carga',
    name: 'Cambio de conector de carga',
    description: 'Sustitución del conector o la placa de carga',
    labourMinutes: 45,
    estimatedTime: '1-2 h',
    quality: null,
    price: { budget: 45, mid: 55, high: 69, premium: 89 },
  },
  {
    category: 'Cámara trasera',
    name: 'Cambio de cámara trasera',
    description: 'Sustitución de la cámara trasera',
    labourMinutes: 40,
    estimatedTime: '1 h',
    quality: null,
    price: { budget: 49, mid: 69, high: 99, premium: 149 },
  },
  {
    category: 'Tapa trasera',
    name: 'Cambio de tapa trasera',
    description: 'Sustitución de la tapa trasera',
    labourMinutes: 45,
    estimatedTime: '1-2 h',
    quality: null,
    price: { budget: 35, mid: 49, high: 79, premium: 119 },
  },
];

/** Tablets: the screen (glass and touch) and the battery. */
export const TABLET_REPAIRS: readonly EstimatedRepair[] = [
  {
    category: 'Pantalla',
    name: 'Cambio de pantalla',
    description: 'Cristal táctil o pantalla completa, según el modelo',
    labourMinutes: 60,
    estimatedTime: '24-48 h',
    quality: 'compatible',
    price: { budget: 79, mid: 119, high: 179, premium: 299 },
  },
  {
    category: 'Batería',
    name: 'Cambio de batería',
    description: 'Sustitución de la batería',
    labourMinutes: 60,
    estimatedTime: '24-48 h',
    quality: null,
    price: { budget: 69, mid: 79, high: 99, premium: 129 },
  },
];

const has = (name: string, re: RegExp) => re.test(name);

/** Whether a model is a tablet, by its type or, when unset, its name. */
export function isTablet(name: string, deviceType: string | null): boolean {
  if (deviceType) return deviceType === 'tablet';
  return /\bipad\b|\btab\b|\bpad\b|tablet/i.test(name);
}

/**
 * The range of a model from its brand and name. A rough guess, good enough
 * for a starting price: foldables and «Pro Max / Ultra» at the top, numbered
 * flagships next, then the upper mid range, and the rest as entry level.
 */
export function tierOf(brand: string, name: string, tablet: boolean): Tier {
  const n = name.toLowerCase();
  const b = brand.toLowerCase();
  if (tablet) {
    if (has(n, /ipad pro|tab s\d+ ultra/)) return 'premium';
    if (has(n, /ipad air|tab s\d+(?!.*(fe|lite))/)) return 'high';
    if (has(n, /ipad|tab s\d+ fe|matepad pro|^pad \d|pad \d+ pro/))
      return 'mid';
    return 'budget';
  }
  if (has(n, /fold|flip|razr|pro max|ultra|magic v|porsche|\bair$|s25 edge/))
    return 'premium';
  if (b === 'apple') {
    const v = Number(/iphone (\d+)/.exec(n)?.[1] ?? 0);
    if (v >= 14 && has(n, /pro/)) return 'premium';
    if (v >= 11) return 'high';
    if (has(n, /iphone x|xs|xr/)) return 'mid';
    return 'mid';
  }
  if (b === 'samsung') {
    if (has(n, /galaxy s\d+ fe/)) return 'mid';
    if (has(n, /galaxy (s\d+|note)/)) return 'high';
    if (has(n, /galaxy a(5|7)\d/)) return 'mid';
    return 'budget';
  }
  if (b === 'xiaomi') {
    if (has(n, /redmi note \d+ pro|poco (x|f)\d/)) return 'mid';
    if (has(n, /redmi|poco/)) return 'budget';
    if (has(n, /lite|\d+t\b(?! pro)/)) return 'mid';
    return 'high';
  }
  if (b === 'google') return has(n, /\d+a\b/) ? 'mid' : 'high';
  if (b === 'oneplus') return has(n, /nord/) ? 'mid' : 'high';
  if (b === 'huawei') {
    if (has(n, /lite|nova/)) return 'mid';
    return has(n, /\b(p|mate) ?\d+|pura/) ? 'high' : 'budget';
  }
  if (b === 'motorola') return has(n, /edge/) ? 'mid' : 'budget';
  if (b === 'oppo') {
    if (has(n, /find x/)) return has(n, /lite/) ? 'mid' : 'high';
    if (has(n, /reno/)) return 'mid';
    return 'budget';
  }
  if (b === 'realme') return has(n, /\bgt\b|pro\+/) ? 'mid' : 'budget';
  if (b === 'honor') {
    if (has(n, /magic\d? pro/)) return 'high';
    return has(n, /\b\d{2,3}\b/) ? 'mid' : 'budget';
  }
  return 'mid';
}

/** The estimated rates of one model. */
export function estimatesFor(model: {
  brand: string;
  name: string;
  deviceType: string | null;
}): { repair: EstimatedRepair; price: number }[] {
  const tablet = isTablet(model.name, model.deviceType);
  if (!tablet && model.deviceType && model.deviceType !== 'movil') return [];
  const tier = tierOf(model.brand, model.name, tablet);
  return (tablet ? TABLET_REPAIRS : PHONE_REPAIRS).map((repair) => ({
    repair,
    price: repair.price[tier],
  }));
}
