import { useEffect, useState } from "react";
import { sameName } from "@/components/catalog/catalog";
import { mainRank, type RateRow } from "@/components/rates/rates";
import { API_URL, apiFetch } from "@/lib/api";

/** Wait after the last keystroke in Marca/Modelo before asking for rates. */
export const RATES_DELAY_MS = 300;

/** A rate of the typed model, as Nueva orden offers it. */
export type ModelRate = Pick<RateRow, "id" | "name" | "price" | "quality" | "qualityNote" | "b2b">;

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
    // The B2B price is for a store on that model: the owner's rows carry a breakdown and have it there.
    .map(({ id, name, price, quality, b2b, breakdown }) => ({ id, name, price, quality, b2b: breakdown ? undefined : b2b }))
    // Screen and battery first (Daniel, 2026-12-10); the rest as the server sends them.
    .sort((a, b) => mainRank(a.name) - mainRank(b.name));
}

/** What each declared symptom is repaired with, as words of the rate's name. */
const FAULT_RATE_WORDS: Record<string, string[]> = {
  broken_screen: ["pantalla"],
  battery: ["bateria"],
  charging: ["carga", "conector"],
  camera: ["camara"],
  audio: ["altavoz", "auricular", "microfono", "sonido"],
  signal: ["antena", "senal", "sim"],
};

/**
 * The rates that fit the declared symptoms (Daniel, 2026-12-15: «no tiene
 * sentido mostrar todas sino la que más aplique a la avería»). The rest are not
 * lost: they wait behind «Ver otras tarifas». Without a matching symptom
 * nothing is recommended and everything stays in «otras».
 */
export function splitRatesByFault(
  rates: ModelRate[],
  faults: string[],
): { recommended: ModelRate[]; others: ModelRate[] } {
  const words = faults.flatMap((f) => FAULT_RATE_WORDS[f] ?? []);
  const fits = (r: ModelRate) => {
    const name = sameName(r.name);
    return words.some((w) => name.includes(w));
  };
  return { recommended: rates.filter(fits), others: rates.filter((r) => !fits(r)) };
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
