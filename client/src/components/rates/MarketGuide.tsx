"use client";

import { MoneyInput } from "@/components/ui";
import { formatEur } from "@/lib/format";
import styles from "./Rates.module.css";

/** How much to trust the market price of a rate (public information only). */
export type MarketEvidence = "comparable" | "orientativa" | "insuficiente";

export const EVIDENCE_LABEL: Record<MarketEvidence, string> = {
  comparable: "Comparable",
  orientativa: "Orientativa",
  insuficiente: "Insuficiente",
};

/** What the public market charges for a rate, with VAT (Daniel, 2026-12-28). */
export interface MarketForm {
  min: number | null;
  max: number | null;
  median: number | null;
  evidence: MarketEvidence | null;
  /** AAAA-MM-DD of the last time it was looked at. */
  checkedAt: string | null;
}

export const EMPTY_MARKET: MarketForm = { min: null, max: null, median: null, evidence: null, checkedAt: null };

/** GET /api/services/:id (owner only): the market columns, decimals as strings. */
export function marketFrom(s: {
  marketMin?: string | null;
  marketMax?: string | null;
  marketMedian?: string | null;
  marketEvidence?: MarketEvidence | null;
  marketCheckedAt?: string | null;
}): MarketForm {
  const n = (v: string | null | undefined) => (v == null ? null : Number(v));
  return {
    min: n(s.marketMin),
    max: n(s.marketMax),
    median: n(s.marketMedian),
    evidence: s.marketEvidence ?? null,
    checkedAt: s.marketCheckedAt ?? null,
  };
}

/** The PATCH body for the market columns. */
export const marketBody = (m: MarketForm) => ({
  marketMin: m.min,
  marketMax: m.max,
  marketMedian: m.median,
  marketEvidence: m.evidence,
  marketCheckedAt: m.checkedAt,
});

export const hasMarket = (m: MarketForm) => m.min !== null || m.max !== null || m.median !== null;

/** The most the public market is seen to charge: its maximum, else its median. */
const ceilingOf = (m: MarketForm) => m.max ?? m.median;

/** Day shown as «15/12/2026». */
const dayText = (iso: string) => iso.split("-").reverse().join("/");

export interface MarketVerdict {
  tone: "ok" | "warn" | "low";
  text: string;
}

/**
 * Where the price stands against the market, as a guide and never a block:
 * above the highest public price is a warning; above the median by more
 * than a sixth is a note; otherwise it is in line.
 */
export function marketVerdict(price: number, m: MarketForm): MarketVerdict | null {
  if (!hasMarket(m) || !(price > 0)) return null;
  const ceiling = ceilingOf(m);
  if (ceiling !== null && price > ceiling) {
    return { tone: "low", text: `${formatEur(price - ceiling)} por encima del precio más alto del mercado` };
  }
  if (m.median !== null && price > m.median * (1 + 1 / 6)) {
    return { tone: "warn", text: `${formatEur(price - m.median)} por encima de la mediana del mercado` };
  }
  if (m.min !== null && price < m.min) {
    return { tone: "warn", text: `${formatEur(m.min - price)} por debajo del precio más bajo del mercado` };
  }
  return { tone: "ok", text: "En línea con el mercado" };
}

/** «Mercado: 49–65 € · mediana 51,50 € · orientativa · revisado 15/12/2026». */
export function marketSummary(m: MarketForm): string {
  const parts: string[] = [];
  if (m.min !== null && m.max !== null) parts.push(`${formatEur(m.min)} – ${formatEur(m.max)}`);
  else if (m.min !== null) parts.push(`desde ${formatEur(m.min)}`);
  else if (m.max !== null) parts.push(`hasta ${formatEur(m.max)}`);
  if (m.median !== null) parts.push(`mediana ${formatEur(m.median)}`);
  if (m.evidence) parts.push(EVIDENCE_LABEL[m.evidence].toLowerCase());
  if (m.checkedAt) parts.push(`revisado ${dayText(m.checkedAt)}`);
  return parts.join(" · ");
}

/**
 * Owner only: the public market price of a rate as a guide to keep Kemova's
 * price close to the competition's. Where there is none it says so.
 */
export function MarketGuide({
  price,
  suggested,
  value,
  onChange,
  onUse,
}: {
  price: number;
  suggested: number | null;
  value: MarketForm;
  onChange: (next: MarketForm) => void;
  onUse: (price: number) => void;
}) {
  const verdict = marketVerdict(price, value);
  const ceiling = ceilingOf(value);
  const set = (patch: Partial<MarketForm>) =>
    onChange({ ...value, ...patch, checkedAt: new Date().toISOString().slice(0, 10) });
  return (
    <div className={styles.market} aria-label="Precio de mercado">
      {hasMarket(value) ? (
        <>
          <span>
            <strong>Mercado</strong> (con IVA, información pública): {marketSummary(value)}
          </span>
          {value.evidence === "insuficiente" && (
            <span className={styles.muted}>Referencia débil: pocas fuentes o precios «desde».</span>
          )}
          {verdict && <span className={verdict.tone === "ok" ? styles.stock : styles.low}>{verdict.text}</span>}
          {suggested !== null && ceiling !== null && suggested > ceiling && (
            <span className={styles.low}>
              El recomendado ({formatEur(suggested)}) supera el mercado: te quedarías más caro que la competencia.
            </span>
          )}
          {value.median !== null && price !== Math.round(value.median) && (
            <button type="button" className={styles.edit} onClick={() => onUse(Math.round(value.median ?? 0))}>
              Usar la mediana ({formatEur(Math.round(value.median))})
            </button>
          )}
        </>
      ) : (
        <span className={styles.muted}>
          Sin referencia de mercado para esta tarifa: no hay precios públicos revisados. Puedes anotarla debajo.
        </span>
      )}
      <details>
        <summary className={styles.edit}>{hasMarket(value) ? "Corregir el mercado" : "Anotar el mercado"}</summary>
        <div className={styles.editorGrid}>
          <MoneyInput label="Mercado: mínimo" value={value.min} onChange={(v) => set({ min: v })} />
          <MoneyInput label="Mercado: máximo" value={value.max} onChange={(v) => set({ max: v })} />
          <MoneyInput label="Mercado: mediana" value={value.median} onChange={(v) => set({ median: v })} />
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Fiabilidad del mercado</span>
            <select
              className={styles.select}
              value={value.evidence ?? ""}
              onChange={(e) => set({ evidence: (e.target.value || null) as MarketEvidence | null })}
            >
              <option value="">Sin indicar</option>
              {(Object.keys(EVIDENCE_LABEL) as MarketEvidence[]).map((k) => (
                <option key={k} value={k}>
                  {EVIDENCE_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </details>
    </div>
  );
}
