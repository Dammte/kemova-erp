import { sameName, type DeviceType } from "@/components/catalog/catalog";

/** GET /api/brands and /api/models, as the intake reads them. */
export interface KnownBrand {
  id: string;
  name: string;
}
export interface KnownModel {
  id: string;
  name: string;
  brandId?: string | null;
  deviceType?: DeviceType | null;
  active?: boolean;
}

/**
 * First words that name a model line of one brand, for a model the catalogue
 * does not have yet: «iphone 17» is an Apple, «redmi 15» a Xiaomi.
 */
const LINES: [RegExp, string][] = [
  [/^(iphone|ipad)/, "Apple"],
  [/^galaxy/, "Samsung"],
  [/^(redmi|poco|mi(\s|\d|$))/, "Xiaomi"],
  [/^pixel/, "Google"],
  [/^(moto|razr|edge)/, "Motorola"],
  [/^(reno|find\s?x)/, "OPPO"],
  [/^nord/, "OnePlus"],
  [/^(mate|pura|nova|p\s?smart|p\d)/, "Huawei"],
  [/^magic/, "Honor"],
  [/^narzo/, "realme"],
];

/** Edits (insert, delete, change one character) from one key to the other. */
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/** What the single «Modelo» field means: the brand, found or not, and the model. */
export interface SplitName {
  brand: string;
  model: string;
}

/**
 * Design R2 3.8 at intake: suggest the catalogue's names, propose the model's
 * device type, and warn before a look-alike («iphone 13») becomes a duplicate.
 */
export class ModelMatch {
  constructor(
    private readonly brands: KnownBrand[],
    private readonly models: KnownModel[],
  ) {}

  private brandOf(typed: string): KnownBrand | undefined {
    const key = sameName(typed);
    return key ? this.brands.find((b) => sameName(b.name) === key) : undefined;
  }

  private modelsOf(brand: string): KnownModel[] {
    const b = this.brandOf(brand);
    return b ? this.models.filter((m) => m.brandId === b.id) : [];
  }

  /** Brand names to pick from, each once even if the catalogue repeats one. */
  brandNames(): string[] {
    return [...new Set(this.brands.map((b) => b.name))]
      .sort((a, b) => a.localeCompare(b, "es"));
  }

  /** The brand's models still in use, to pick from. */
  modelNames(brand: string): string[] {
    return this.modelsOf(brand)
      .filter((m) => m.active !== false)
      .map((m) => m.name)
      .sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
  }

  /** The catalogue's spelling of a brand typed differently, if any. */
  brandLookalike(typed: string): string | null {
    const b = this.brandOf(typed);
    return b && b.name !== typed.trim() ? b.name : null;
  }

  private modelOf(brand: string, typed: string): KnownModel | undefined {
    const key = sameName(typed);
    if (!key) return undefined;
    const same = this.modelsOf(brand).filter((m) => sameName(m.name) === key);
    // When duplicates exist, the one still in use wins.
    return same.find((m) => m.active !== false) ?? same[0];
  }

  /** The catalogue's spelling of a model typed differently, if any. */
  modelLookalike(brand: string, typed: string): string | null {
    const m = this.modelOf(brand, typed);
    return m && m.name !== typed.trim() ? m.name : null;
  }

  /** The catalogue's models still in use, each with its brand's name. */
  private named(): { full: string; brand: string; model: KnownModel }[] {
    if (this.namedCache) return this.namedCache;
    const brandName = new Map(this.brands.map((b) => [b.id, b.name]));
    this.namedCache = this.models
      .filter((m) => m.active !== false && m.brandId && brandName.has(m.brandId))
      .map((m) => {
        const brand = brandName.get(m.brandId as string) as string;
        return { full: `${brand} ${m.name}`, brand, model: m };
      });
    return this.namedCache;
  }
  private namedCache?: { full: string; brand: string; model: KnownModel }[];

  /**
   * «Brand Model» names that hold every word typed, the closest first:
   * «14 pro» suggests «Apple iPhone 14 Pro» and «Apple iPhone 14 Pro Max».
   */
  suggest(typed: string, limit = 20): string[] {
    const words = typed.split(/\s+/).map(sameName).filter(Boolean);
    if (words.length === 0) return [];
    const key = sameName(typed);
    return this.named()
      .map((n) => ({ full: n.full, key: sameName(n.full), model: sameName(n.model.name) }))
      .filter((n) => words.every((w) => n.key.includes(w)))
      .sort(
        (a, b) =>
          Number(!(a.model.startsWith(key) || a.key.startsWith(key))) -
            Number(!(b.model.startsWith(key) || b.key.startsWith(key))) ||
          a.key.length - b.key.length ||
          a.full.localeCompare(b.full, "es", { numeric: true }),
      )
      .slice(0, limit)
      .map((n) => n.full);
  }

  /** The catalogue's model written exactly so, with or without its brand in front. */
  private exact(typed: string) {
    const key = sameName(typed);
    if (!key) return undefined;
    return this.named().find((n) => sameName(n.full) === key || sameName(n.model.name) === key);
  }

  /** The brand a first word names, as the catalogue spells it. */
  private leadingBrand(text: string): { brand: string; rest: string } | null {
    const [first, ...rest] = text.split(/\s+/);
    const b = this.brandOf(first);
    return b ? { brand: b.name, rest: rest.join(" ") } : null;
  }

  /**
   * One «Modelo» field read as brand and model (Daniel, 2026-12-02):
   * «Samsung Galaxy S23» and «galaxy s23» are both Samsung «Galaxy S23»-like.
   * The brand is empty when nothing tells it, so the form asks for it.
   */
  split(typed: string): SplitName {
    const text = typed.trim().replace(/\s+/g, " ");
    if (!text) return { brand: "", model: "" };
    const lead = this.leadingBrand(text);
    const found = this.exact(text);
    if (found) return { brand: found.brand, model: lead && sameName(lead.brand) === sameName(found.brand) ? lead.rest : text };
    if (lead) return { brand: lead.brand, model: lead.rest };
    const line = LINES.find(([re]) => re.test(text.toLowerCase()));
    if (line) return { brand: this.brandOf(line[1])?.name ?? line[1], model: text };
    return { brand: "", model: text };
  }

  /**
   * The catalogue's full name for what was typed, when it is written
   * differently or one or two letters off: «iphone 14 pro mx» offers
   * «Apple iPhone 14 Pro Max». Nothing when the model part is already exact,
   * or when two models are equally close.
   */
  correction(typed: string): string | null {
    const text = typed.trim();
    if (!text) return null;
    const { model } = this.split(text);
    const found = this.exact(text);
    if (found) return found.model.name === model ? null : found.full;
    const key = sameName(text);
    if (key.length < 5) return null;
    const most = key.length < 8 ? 1 : 2;
    let best: string | null = null;
    let bestAt = most + 1;
    let tie = false;
    for (const n of this.named()) {
      const d = Math.min(distance(key, sameName(n.full)), distance(key, sameName(n.model.name)));
      if (d < bestAt) [best, bestAt, tie] = [n.full, d, false];
      else if (d === bestAt && n.full !== best) tie = true;
    }
    return tie ? null : best;
  }

  /** The device type the catalogue proposes for this model. */
  typeOf(brand: string, model: string): DeviceType | null {
    return this.modelOf(brand, model)?.deviceType ?? null;
  }
}
