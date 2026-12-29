import {
  SERVICE_QUALITIES,
  type ServiceQuality,
} from './entities/service.entity';

/**
 * Screens come in two qualities only (Daniel, 2026-12-28): «oled» (shown as
 * «LCD» for a model that is LCD from the factory) and «original». The older
 * qualities stay in the database for rates already loaded, hidden, so the
 * change can be undone.
 */
export const SCREEN_QUALITIES = [
  'oled',
  'original',
] as const satisfies readonly ServiceQuality[];

export const LEGACY_SCREEN_QUALITIES = SERVICE_QUALITIES.filter(
  (q) => !(SCREEN_QUALITIES as readonly string[]).includes(q),
);

export const SCREEN_QUALITIES_MESSAGE =
  'En pantallas solo hay dos calidades: Oled (LCD en los modelos que son LCD de fábrica) y Original.';

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** «Pantalla» and «Pantalla + batería» (Daniel, 2026-12-29): the repairs whose quality is limited. */
export const isScreenRepair = (category: string | null | undefined): boolean =>
  ['pantalla', 'pantalla + bateria'].includes(fold(category ?? ''));

/** Whether a rate offered to customers may have this quality. */
export function qualityAllowed(
  category: string | null | undefined,
  quality: ServiceQuality | null,
): boolean {
  return (
    !isScreenRepair(category) ||
    quality === null ||
    (SCREEN_QUALITIES as readonly string[]).includes(quality)
  );
}
