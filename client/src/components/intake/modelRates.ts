import { useEffect, useState } from "react";
import { sameName } from "@/components/catalog/catalog";
import { mainRank, type RateRow } from "@/components/rates/rates";
import { API_URL, apiFetch } from "@/lib/api";

/** Wait after the last keystroke in Marca/Modelo before asking for rates. */
export const RATES_DELAY_MS = 300;

/** A rate of the typed model, as Nueva orden offers it. */
export type ModelRate = Pick<RateRow, "id" | "name" | "price" | "quality">;

/**
 * The rates of exactly this model (Daniel, 2026-12-01: «sugerir las tarifas del
 * modelo con su precio»). The search matches words, so «iPhone 13» also brings
 * «iPhone 13 Pro»: only the same model name, and the same brand when both
 * have one, are kept.
 */
export function ratesOfModel(rows: RateRow[], brand: string, model: string): ModelRate[] {
  const key = sameName(model);
  const brandKey = sameName(brand);
  return rows
    .filter(
      (r) =>
        r.model &&
        sameName(r.model.name) === key &&
        (!brandKey || !r.model.brand || sameName(r.model.brand) === brandKey),
    )
    .map(({ id, name, price, quality }) => ({ id, name, price, quality }))
    // Screen and battery first (Daniel, 2026-12-10); the rest as the server sends them.
    .sort((a, b) => mainRank(a.name) - mainRank(b.name));
}

/** Loads the rates of the device's model while it is being typed or chosen. */
export function useModelRates(brand: string, model: string): ModelRate[] {
  const [rates, setRates] = useState<ModelRate[]>([]);
  useEffect(() => {
    const typed = model.trim();
    if (typed.length < 2) {
      setRates([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      apiFetch(`${API_URL}/services/rates?q=${encodeURIComponent(typed)}`, { signal: controller.signal })
        .then(async (res) => (res.ok ? ((await res.json()) as RateRow[]) : []))
        .then((rows) => !controller.signal.aborted && setRates(ratesOfModel(rows, brand, typed)))
        .catch(() => {
          // Rates are a shortcut; without them services are written by hand.
        });
    }, RATES_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [brand, model]);
  return rates;
}
