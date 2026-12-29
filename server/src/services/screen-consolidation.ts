import type { ModelScreenType } from '../models/entities/model.entity';
import type { ServiceQuality } from './entities/service.entity';
import { isScreenRepair } from './screen-qualities';

/**
 * Plan to leave every model with the two screen qualities (Daniel,
 * 2026-12-28), without deleting anything: a rate is relabelled («oled» or
 * «original») or hidden («available» off), and the old values are kept in an
 * undo file. A model never loses its last offered screen price.
 */
export interface ScreenRate {
  id: string;
  quality: ServiceQuality | null;
  available: boolean;
  price: number;
}

export interface ScreenModel {
  id: string;
  brand: string;
  name: string;
  /** The model's own name when `name` carries the repair too. */
  baseName?: string;
  deviceType: string | null;
  screenType: ModelScreenType;
  /** The model's rates of the repair «Pantalla». */
  rates: ScreenRate[];
}

export type ScreenAction =
  | {
      kind: 'relabel';
      modelId: string;
      id: string;
      from: ServiceQuality | null;
      to: 'oled' | 'original';
    }
  | { kind: 'hide'; modelId: string; id: string; from: ServiceQuality | null }
  | {
      kind: 'screenType';
      modelId: string;
      from: ModelScreenType;
      to: ModelScreenType;
    };

export interface ScreenPlan {
  actions: ScreenAction[];
  /** Models left as they are because nothing can safely become Oled or Original. */
  review: { model: ScreenModel; reason: string }[];
  /** Old-quality rates left offered, so the model keeps a cheaper option. */
  kept: { model: ScreenModel; rate: ScreenRate }[];
}

/** The part qualities that can become «Oled» in a model, best first. */
const OLED_FROM: Record<ModelScreenType, ServiceQuality[]> = {
  // A soft OLED is the Oled; a hard OLED if there is no soft one. «compatible»
  // is an LCD/Incell on these models, so it is NOT an Oled.
  oled: ['oled_flexible', 'compatible_premium'],
  // The LCD is the first quality: the economic compatible one.
  lcd: ['compatible', 'compatible_premium'],
};
const ORIGINAL_FROM: ServiceQuality[] = [
  'service_pack',
  'original',
  'remanufacturada',
];

/** Apple models that are LCD from the factory. Android is never guessed. */
export function isLcdFromFactory(
  m: Pick<ScreenModel, 'brand' | 'name' | 'deviceType'>,
): boolean {
  if (m.brand.toLowerCase() !== 'apple') return false;
  const n = m.name.trim();
  if (/^iPad/i.test(n) || m.deviceType === 'tablet') return !/\bM4\b/i.test(n);
  return /^iPhone (5|5c|5s|6|6 Plus|6s|6s Plus|7|7 Plus|8|8 Plus|SE( \(\d{4}\))?|XR|11)$/i.test(
    n,
  );
}

export interface PlanOptions {
  /** Also hide the old-quality rates when a model ends with only one of the two. */
  hideAll?: boolean;
  /**
   * Daniel (2026-12-29): a «compatible» screen on a model with no Oled becomes
   * its Oled, so the word «compatible» is not offered on screens. It may be an
   * LCD or Incell on an OLED model: the script lists those for review.
   */
  compatibleAsOled?: boolean;
}

export function planScreens(
  models: ScreenModel[],
  opts: PlanOptions = {},
): ScreenPlan {
  const plan: ScreenPlan = { actions: [], review: [], kept: [] };
  const lcdDone = new Set<string>();
  for (const model of models) {
    const rates = model.rates.filter(
      (r) => r.available || r.quality === 'oled' || r.quality === 'original',
    );
    if (rates.length === 0) continue;
    let screenType = model.screenType;
    if (
      screenType === 'oled' &&
      isLcdFromFactory({ ...model, name: model.baseName ?? model.name })
    ) {
      screenType = 'lcd';
      if (!lcdDone.has(model.id))
        plan.actions.push({
          kind: 'screenType',
          modelId: model.id,
          from: 'oled',
          to: 'lcd',
        });
      lcdDone.add(model.id);
    }
    const offered = (q: ServiceQuality) =>
      rates.find((r) => r.quality === q && r.available);
    const pick = (list: ServiceQuality[]) => list.map(offered).find(Boolean);
    const hasOled = offered('oled');
    const hasOriginal = offered('original');
    const oled = hasOled
      ? undefined
      : (pick(OLED_FROM[screenType]) ??
        (opts.compatibleAsOled ? offered('compatible') : undefined));
    const original = hasOriginal ? undefined : pick(ORIGINAL_FROM);
    if (!hasOled && !oled && !hasOriginal && !original) {
      plan.review.push({
        model: { ...model, screenType },
        reason:
          'Solo tiene piezas «compatible» y no sé si son Oled: revisar a mano.',
      });
      continue;
    }
    if (oled)
      plan.actions.push({
        kind: 'relabel',
        modelId: model.id,
        id: oled.id,
        from: oled.quality,
        to: 'oled',
      });
    if (original)
      plan.actions.push({
        kind: 'relabel',
        modelId: model.id,
        id: original.id,
        from: original.quality,
        to: 'original',
      });
    const filled = Boolean(hasOled || oled) && Boolean(hasOriginal || original);
    const moved = new Set([oled?.id, original?.id]);
    for (const r of rates) {
      const legacy = r.quality !== 'oled' && r.quality !== 'original';
      if (!r.available || !legacy || moved.has(r.id)) continue;
      if (filled || opts.hideAll)
        plan.actions.push({
          kind: 'hide',
          modelId: model.id,
          id: r.id,
          from: r.quality,
        });
      else plan.kept.push({ model: { ...model, screenType }, rate: r });
    }
  }
  return plan;
}

/** Only the screen repair's rates matter to the plan. */
export const screenRatesOf = <T extends { category: string | null }>(
  rates: T[],
): T[] => rates.filter((r) => isScreenRepair(r.category));
