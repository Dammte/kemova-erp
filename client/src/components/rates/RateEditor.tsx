"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button, MoneyInput, Switch, TextField } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { VAT, marginOf, marginText, partCost, suggestB2b, suggestPrice, type PartCosts, type PricingRule } from "./pricing";
import { EMPTY_MARKET, MarketGuide, marketBody, marketFrom, type MarketForm } from "./MarketGuide";
import styles from "./Rates.module.css";

import { QUALITIES, SCREEN_QUALITIES, isScreenRepair, qualityLabel, type PartQuality, type ScreenType } from "@/lib/qualities";

type Quality = PartQuality | null;

/** GET /api/services/:id, the fields the editor changes. */
interface ServiceDetail {
  id: string;
  name: string;
  category: string | null;
  price: string;
  estimatedTime: string | null;
  modelId: string | null;
  quality: Quality;
  /** A notice next to the quality that the store reads, e.g. «remanufacturada». */
  qualityNote?: string | null;
  inventoryId: string | null;
  labourMinutes: number | null;
  /** Owner only: public market prices, decimals as strings. */
  marketMin?: string | null;
  marketMax?: string | null;
  marketMedian?: string | null;
  marketEvidence?: MarketForm["evidence"];
  marketCheckedAt?: string | null;
  /** Owner only: the part this rate was priced with, before VAT. */
  partRef?: string | null;
  partCost?: string | null;
  /** The owner typed the cost: it wins over the stock part's. */
  partCostManual?: boolean;
  /** Owner only: what Kemova invoices a B2B store, before VAT. */
  b2bPrice?: string | null;
  /** Whether the stores on the B2B model see this rate. */
  b2bVisible?: boolean;
}
interface Option {
  id: string;
  label: string;
  /** What the model's screen is from the factory. */
  screenType?: ScreenType;
}
interface PartOption extends Option {
  /** Cost of one unit before VAT, when known. */
  cost: { cost: number; today: boolean } | null;
}

/**
 * The qualities to offer: screens only have Oled (LCD on a model that is LCD
 * from the factory) and Original; the old one a rate still has stays visible
 * so it can be changed, never chosen again (Daniel, 2026-12-28).
 */
export function qualityChoices(category: string | null, current: Quality, screenType?: ScreenType): [Quality, string][] {
  const label = (q: PartQuality) => qualityLabel(q, screenType);
  if (!isScreenRepair(category)) return [[null, "Sin calidad"], ...QUALITIES.filter((q) => q !== "oled").map((q) => [q, label(q)] as [Quality, string])];
  const old = current && !SCREEN_QUALITIES.includes(current) ? ([[current, `${label(current)} (antigua)`]] as [Quality, string][]) : [];
  return [[null, "Sin calidad"], ...SCREEN_QUALITIES.map((q) => [q, label(q)] as [Quality, string]), ...old];
}

async function getJson<T>(url: string): Promise<T> {
  const res = await apiFetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as T;
}

/** GET /api/services/catalog, what the editor reads of it. */
interface GeneralMinutes {
  id: string;
  category: string | null;
  labourMinutes?: number | null;
  model: object | null;
}

/**
 * The bench minutes of the general service (no model) of the same repair, so
 * a model's rate gets a suggested price without typing them again.
 */
export function generalMinutes(
  catalog: GeneralMinutes[],
  rate: { id: string; category: string | null; modelId: string | null },
): number | null {
  const category = rate.category?.trim().toLowerCase();
  if (!category || !rate.modelId) return null;
  const match = catalog.find(
    (s) => s.id !== rate.id && !s.model && s.labourMinutes != null && s.category?.trim().toLowerCase() === category,
  );
  return match?.labourMinutes ?? null;
}

/** Models as "Samsung Galaxy A54", sorted, for the select. */
export function modelOptions(
  models: { id: string; name: string; brandId?: string | null; active?: boolean; screenType?: ScreenType }[],
  brands: { id: string; name: string }[],
  /** Kept even if withdrawn: the model the rate already has. */
  current: string | null = null,
): Option[] {
  const brand = new Map(brands.map((b) => [b.id, b.name]));
  return models
    // Design R2 3.8: a withdrawn model is not offered any more.
    .filter((m) => m.active !== false || m.id === current)
    .map((m) => ({ id: m.id, screenType: m.screenType, label: [m.brandId ? brand.get(m.brandId) : null, m.name].filter(Boolean).join(" ") }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
}

/**
 * Partners only: the price, time, model, quality and part of one rate, so the
 * price list can group it by model and say whether the part is in stock.
 */
const round2 = (n: number) => Math.round(n * 100) / 100;

export function RateEditor({ id, onSaved, onCancel }: { id: string; onSaved: () => void; onCancel: () => void }) {
  const [form, setForm] = useState<ServiceDetail | null>(null);
  const [models, setModels] = useState<Option[]>([]);
  const [parts, setParts] = useState<PartOption[]>([]);
  const [rule, setRule] = useState<PricingRule | null>(null);
  const [general, setGeneral] = useState<GeneralMinutes[]>([]);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [market, setMarket] = useState<MarketForm>(EMPTY_MARKET);
  const [marketTouched, setMarketTouched] = useState(false);
  // The part's cost as the owner reads it on RPHONE, VAT included (null: not typed by hand).
  const [handCost, setHandCost] = useState<number | null>(null);
  const [partRef, setPartRef] = useState("");
  // The B2B price, before VAT (null: none set).
  const [b2b, setB2b] = useState<number | null>(null);
  // Whether a store on the B2B model sees this rate (the owner always does).
  const [b2bVisible, setB2bVisible] = useState(true);

  useEffect(() => {
    let live = true;
    Promise.all([
      getJson<ServiceDetail>(`${API_URL}/services/${id}`),
      getJson<{ id: string; name: string; brandId?: string | null; active?: boolean; screenType?: ScreenType }[]>(`${API_URL}/models`),
      getJson<{ id: string; name: string }[]>(`${API_URL}/brands`),
      getJson<({ id: string; sku: string; name: string } & PartCosts)[]>(`${API_URL}/inventory`).catch(
        () => [],
      ),
      // Without the rule the editor still works, just without a suggestion.
      getJson<PricingRule>(`${API_URL}/services/pricing`).catch(() => null),
      // The bench minutes of the general services, for rates that have none.
      getJson<GeneralMinutes[]>(`${API_URL}/services/catalog`).catch(() => []),
    ])
      .then(([service, m, b, inv, r, catalog]) => {
        if (!live) return;
        setForm({ ...service, labourMinutes: service.labourMinutes ?? null });
        setMarket(marketFrom(service));
        const stored = service.partCost != null ? Number(service.partCost) : null;
        setHandCost(service.partCostManual && stored !== null ? round2(stored * (1 + VAT)) : null);
        setPartRef(service.partRef ?? "");
        setB2b(service.b2bPrice != null ? Number(service.b2bPrice) : null);
        setB2bVisible(service.b2bVisible !== false);
        setModels(modelOptions(m, b, service.modelId));
        setRule(r);
        setGeneral(catalog);
        setParts(
          inv
            .map((p) => ({
              id: p.id,
              label: `${p.name} · ${p.sku}`,
              cost: partCost(p),
            }))
            .sort((x, y) => x.label.localeCompare(y.label, "es")),
        );
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [id]);

  if (failed) return <p className={styles.error}>No se ha podido abrir la tarifa para editarla.</p>;
  if (!form) return <p className={styles.muted}>Cargando la tarifa…</p>;

  const set = (patch: Partial<ServiceDetail>) => setForm({ ...form, ...patch });
  const price = Number(form.price);
  const minutesOk = form.labourMinutes === null || (Number.isInteger(form.labourMinutes) && form.labourMinutes >= 0 && form.labourMinutes <= 1440);
  const missing = !form.name.trim()
    ? "Falta el nombre."
    : !(price >= 0)
      ? "Falta el precio."
      : !minutesOk
        ? "Los minutos de trabajo van de 0 a 1440."
        : null;
  // «Coste y margen»: the part's cost gives a suggestion and the margin.
  const partCostNow = parts.find((p) => p.id === form.inventoryId)?.cost ?? null;
  const storedNet = form.partCost != null ? Number(form.partCost) : null;
  // The hand-typed cost wins, then the stock part's, then the one the rate came with.
  const handNet = handCost !== null ? round2(handCost / (1 + VAT)) : null;
  const cost = handNet ?? partCostNow?.cost ?? storedNet;
  const costFrom = handNet !== null ? "escrito a mano" : partCostNow ? (partCostNow.today ? "precio del proveedor hoy" : "coste medio de compra") : "el de la tarifa";
  // What the saved rate already says, to offer going back to the stock part's cost.
  const canUseStock = partCostNow !== null || storedNet !== null;
  const fallback = form.labourMinutes === null ? generalMinutes(general, form) : null;
  const suggested = rule && cost !== null ? suggestPrice(cost, form.labourMinutes ?? fallback, rule) : null;
  const margin = rule && cost !== null && price > 0 ? marginOf(price, cost, rule) : null;
  // The store's margin on the B2B model: the recommended price without VAT minus the B2B price.
  const b2bSuggested = cost !== null ? suggestB2b(cost) : null;
  const storeMargin = b2b !== null && price > 0 ? round2(price / (1 + VAT) - b2b) : null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (missing || saving) return;
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/services/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          category: form.category?.trim() || undefined,
          price,
          estimatedTime: form.estimatedTime?.trim() || undefined,
          modelId: form.modelId,
          quality: form.quality,
          qualityNote: form.quality === "original" ? form.qualityNote?.trim() || null : null,
          inventoryId: form.inventoryId,
          labourMinutes: form.labourMinutes,
          ...(marketTouched ? marketBody(market) : {}),
          partRef: partRef.trim() || null,
          b2bPrice: b2b,
          b2bVisible,
          ...(handNet !== null
            ? { partCost: handNet, partCostManual: true }
            : form.partCostManual
              ? { partCostManual: false }
              : {}),
        }),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido guardar la tarifa."));
        return;
      }
      onSaved();
    } catch {
      setProblem("No se ha podido guardar la tarifa. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className={styles.editor} onSubmit={save} aria-label={`Editar ${form.name}`}>
      <div className={styles.editorGrid}>
        <TextField label="Nombre" value={form.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} />
        <TextField
          label="Reparación"
          hint="Agrupa la tarifa en Tarifas, p. ej. «Cambio de pantalla»."
          value={form.category ?? ""}
          maxLength={50}
          onChange={(e) => set({ category: e.target.value })}
        />
        <MoneyInput label="Precio" value={Number.isFinite(price) ? price : null} onChange={(v) => set({ price: String(v ?? "") })} />
        <TextField
          label="Tiempo estimado"
          value={form.estimatedTime ?? ""}
          maxLength={50}
          placeholder="1-2 h"
          onChange={(e) => set({ estimatedTime: e.target.value })}
        />
        <label className={styles.field}>
          <span className={styles.fieldLabel}>Modelo</span>
          <select
            className={styles.select}
            value={form.modelId ?? ""}
            onChange={(e) => set({ modelId: e.target.value || null })}
          >
            <option value="">General (sin modelo)</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>Pieza de inventario</span>
          <select
            className={styles.select}
            value={form.inventoryId ?? ""}
            onChange={(e) => set({ inventoryId: e.target.value || null })}
          >
            <option value="">Ninguna</option>
            {parts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <TextField
          label="Minutos de trabajo"
          hint={fallback !== null ? `Vacío: ${fallback} min, los del servicio general.` : "Para el precio sugerido."}
          inputMode="numeric"
          placeholder={fallback !== null ? String(fallback) : undefined}
          value={form.labourMinutes === null ? "" : String(form.labourMinutes)}
          onChange={(e) => {
            const v = e.target.value.trim();
            set({ labourMinutes: v === "" ? null : /^\d+$/.test(v) ? Number(v) : NaN });
          }}
        />
        <TextField
          label="Referencia de la pieza"
          hint="La del proveedor, p. ej. PT3416."
          value={partRef}
          maxLength={40}
          onChange={(e) => setPartRef(e.target.value)}
        />
        <div>
          <MoneyInput
            label="Coste de la pieza (con IVA)"
            hint={
              handCost === null
                ? "Escríbelo tal como sale en RPHONE (IVA y tu 5 % ya incluidos) si el que usa la tarifa está mal."
                : `Se guarda sin IVA: ${formatEur(handNet ?? 0)}.`
            }
            placeholder={cost !== null ? String(round2(cost * (1 + VAT))).replace(".", ",") : undefined}
            value={handCost}
            onChange={setHandCost}
          />
          {handCost !== null && canUseStock && (
            <button type="button" className={styles.edit} onClick={() => setHandCost(null)}>
              Volver al coste anterior
            </button>
          )}
        </div>
        {rule && (
          <p className={styles.pricing} aria-label="Precio sugerido">
            {cost === null ? (
              <span className={styles.muted}>Escribe el coste de la pieza (o enlaza una con coste) para ver el precio recomendado y el margen.</span>
            ) : (
              <>
                <span className={styles.muted}>
                  Pieza {formatEur(cost)} sin IVA · {formatEur(round2(cost * (1 + VAT)))} con IVA ({costFrom})
                </span>
                {suggested !== null && (
                  <span>
                    Recomendado <strong>{formatEur(suggested)}</strong>{" "}
                    {suggested !== price && (
                      <button type="button" className={styles.edit} onClick={() => set({ price: String(suggested) })}>
                        Usar
                      </button>
                    )}
                    {suggested === price && <span className={styles.muted}>(el precio puesto)</span>}
                  </span>
                )}
                {margin && (
                  <span className={margin.low ? styles.low : styles.stock}>
                    {marginText(margin)}
                    {margin.low && ` · bajo el mínimo del ${rule.minMarginPct} %`}
                  </span>
                )}
              </>
            )}
          </p>
        )}
        <div>
          <MoneyInput
            label="Precio B2B (sin IVA)"
            hint={
              b2b === null
                ? "Lo que facturas a una tienda en modo B2B. Vacío: la tarifa no tiene precio B2B."
                : `Factura con IVA: ${formatEur(round2(b2b * (1 + VAT)))}.${
                    cost !== null ? ` Te queda tras la pieza ${formatEur(round2(b2b - cost))}.` : ""
                  }`
            }
            value={b2b}
            onChange={setB2b}
          />
          {b2bSuggested !== null && b2b !== b2bSuggested && (
            <p className={styles.muted}>
              Sugerido: <strong>{formatEur(b2bSuggested)}</strong> (pieza más 20 € de una hora de trabajo, sin IVA){" "}
              <button type="button" className={styles.edit} onClick={() => setB2b(b2bSuggested)}>
                Usar el sugerido
              </button>
            </p>
          )}
          {storeMargin !== null && (
            <p className={storeMargin < 0 ? styles.low : styles.muted} role={storeMargin < 0 ? "alert" : undefined}>
              {storeMargin < 0
                ? `Con este B2B la tienda perdería ${formatEur(-storeMargin)} al precio recomendado.`
                : `Margen de la tienda al precio recomendado: ${formatEur(storeMargin)}.`}
            </p>
          )}
        </div>
        <Switch
          label="Visible para tiendas B2B"
          help="Apagado: las tiendas en modo B2B no ven esta tarifa ni pueden usarla. Tú la ves siempre, y las tiendas de comisión también."
          checked={b2bVisible}
          onChange={setB2bVisible}
        />
        <MarketGuide
          price={price}
          suggested={suggested}
          value={market}
          onChange={(m) => {
            setMarket(m);
            setMarketTouched(true);
          }}
          onUse={(p) => set({ price: String(p) })}
        />
      </div>
      <fieldset className={styles.qualities}>
        <legend className={styles.fieldLabel}>Calidad de la pieza</legend>
        <div className={styles.chips}>
          {qualityChoices(form.category, form.quality, models.find((m) => m.id === form.modelId)?.screenType).map(([q, label]) => (
            <label key={label} className={styles.chip}>
              <input type="radio" name={`quality-${id}`} checked={form.quality === q} onChange={() => set({ quality: q })} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {form.quality === "original" && (
        <TextField
          label="Aviso junto a «Original»"
          hint="Lo lee la tienda: «remanufacturada» muestra «Original (remanufacturada)». Déjalo vacío si la pieza es original sin más."
          value={form.qualityNote ?? ""}
          maxLength={30}
          onChange={(e) => set({ qualityNote: e.target.value })}
        />
      )}
      {problem && (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      )}
      <p className={styles.copyRow}>
        <Button type="submit" variant="primary" size="sm" loading={saving} loadingText="Guardando…" disabledReason={missing ?? undefined}>
          Guardar
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </p>
    </form>
  );
}
