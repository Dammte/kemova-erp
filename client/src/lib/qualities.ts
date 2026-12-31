/**
 * Part qualities of a rate, from the cheapest to the best (tarifas
 * 2026-12-04). The server keeps the same list (SERVICE_QUALITIES).
 */
export const QUALITIES = [
  "compatible",
  "compatible_premium",
  "oled",
  "oled_flexible",
  "remanufacturada",
  "original",
  "service_pack",
] as const;

export type PartQuality = (typeof QUALITIES)[number];

/** As the counter says it to a customer. */
export const QUALITY_LABEL: Record<PartQuality, string> = {
  compatible: "Compatible",
  compatible_premium: "Compatible premium",
  oled: "Oled",
  oled_flexible: "OLED flexible",
  remanufacturada: "Original remanufacturada",
  original: "Original",
  service_pack: "Original Service Pack",
};

/** What each one is, for the owner choosing it. */
export const QUALITY_HINT: Record<PartQuality, string> = {
  compatible: "Pieza compatible económica (en pantallas OLED, LCD o Incell)",
  compatible_premium: "Compatible de gama alta (OLED rígido, batería premium)",
  oled: "Pantalla Oled no original (en modelos LCD de fábrica, la LCD)",
  oled_flexible: "OLED flexible (soft OLED), casi como la original",
  remanufacturada: "Panel original con cristal nuevo",
  original: "Pieza original del fabricante, normalmente de desmontaje",
  service_pack: "Original nueva del canal oficial del fabricante",
};

/** Position in the list, so rates sort from the cheapest quality. */
export const qualityRank = (q: string | null | undefined): number => {
  const i = QUALITIES.indexOf(q as PartQuality);
  return i < 0 ? -1 : i;
};

/** What a model's screen is from the factory; its first screen quality is named after it. */
export type ScreenType = "oled" | "lcd";

/**
 * «Compatible», or the raw value if an older client meets a new one. A screen
 * of the first quality is «LCD» on a model that is LCD from the factory. An
 * «original» rate with a notice reads «Original (remanufacturada)» (Daniel,
 * 2026-12-30): the quality stays «original», the store is told what it really is.
 */
export const qualityLabel = (q: string | null | undefined, screenType?: ScreenType | null, note?: string | null): string =>
  q === "oled" && screenType === "lcd"
    ? "LCD"
    : q === "original" && note?.trim()
      ? `Original (${note.trim()})`
      : q
        ? (QUALITY_LABEL[q as PartQuality] ?? q)
        : "";

/** Screens are offered in these two qualities only (Daniel, 2026-12-28). */
export const SCREEN_QUALITIES: PartQuality[] = ["oled", "original"];

/** «Pantalla» and «Pantalla + batería»: the repairs whose quality is limited to the two above. */
export const isScreenRepair = (category: string | null | undefined): boolean =>
  ["pantalla", "pantalla + bateria"].includes((category ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase());
