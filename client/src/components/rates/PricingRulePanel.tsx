"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button, MoneyInput, TextField } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import type { PricingRule } from "./pricing";
import styles from "./Rates.module.css";

const URL_RULE = `${API_URL}/services/pricing`;

/** A whole percentage typed in a field, or null when it is not one. */
const pct = (s: string) => (/^\d{1,3}$/.test(s.trim()) ? Number(s) : null);

/**
 * Owner only: the rule behind the suggested prices, and how many rates are
 * under the minimum margin. Folded away: it changes rarely.
 */
export function PricingRulePanel({ lowCount }: { lowCount: number }) {
  const [rule, setRule] = useState<PricingRule | null>(null);
  const [form, setForm] = useState({ labour: null as number | null, markup: "", min: "", fixed: 0 as number | null });
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    apiFetch(URL_RULE)
      .then((res) => (res.ok ? (res.json() as Promise<PricingRule>) : null))
      .catch(() => null)
      .then((r) => {
        if (!live || typeof r?.labourPerHour !== "number") return;
        setRule(r);
        setForm({
          labour: r.labourPerHour,
          markup: String(r.partMarkupPct),
          min: String(r.minMarginPct),
          fixed: r.fixedCostPerRepair ?? 0,
        });
      });
    return () => {
      live = false;
    };
  }, []);

  const markup = pct(form.markup);
  const min = pct(form.min);
  const missing =
    form.labour === null
      ? "Falta la mano de obra."
      : markup === null
        ? "Falta el margen sobre la pieza."
        : min === null || min > 95
          ? "El margen mínimo va de 0 a 95 %."
          : form.fixed !== null && form.fixed > 500
            ? "Los gastos por reparación van de 0 a 500 €."
            : null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (missing || saving) return;
    setSaving(true);
    setNote(null);
    setProblem(null);
    try {
      const res = await apiFetch(URL_RULE, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          labourPerHour: form.labour,
          partMarkupPct: markup,
          minMarginPct: min,
          fixedCostPerRepair: form.fixed ?? 0,
        }),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido guardar la regla."));
        return;
      }
      setRule((await res.json()) as PricingRule);
      setNote("Guardado. Los márgenes se recalculan al recargar las tarifas.");
    } catch {
      setProblem("No se ha podido guardar. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className={styles.rule}>
      <summary>
        Precio sugerido y margen
        {lowCount > 0 && (
          <span className={styles.low}>
            {" "}
            · {lowCount} {lowCount === 1 ? "tarifa" : "tarifas"} con margen bajo
          </span>
        )}
      </summary>
      {!rule ? (
        <p className={styles.muted}>Cargando la regla…</p>
      ) : (
        <form className={styles.ruleForm} onSubmit={save} aria-label="Regla del precio sugerido">
          <p className={styles.muted}>
            Precio sugerido = (coste de la pieza + {markup ?? "…"} % + minutos de trabajo × mano de obra) + IVA, redondeado
            hacia arriba a un precio acabado en 9. Solo se sugiere al editar una tarifa: nunca cambia precios sola.
          </p>
          <div className={styles.editorGrid}>
            <MoneyInput
              label="Mano de obra por hora · sin IVA"
              value={form.labour}
              onChange={(labour) => setForm({ ...form, labour })}
            />
            <TextField
              label="Margen sobre la pieza · %"
              inputMode="numeric"
              value={form.markup}
              onChange={(e) => setForm({ ...form, markup: e.target.value })}
            />
            <TextField
              label="Margen mínimo · %"
              hint="Por debajo, la tarifa se marca con «margen bajo»."
              inputMode="numeric"
              value={form.min}
              onChange={(e) => setForm({ ...form, min: e.target.value })}
            />
            <MoneyInput
              label="Consumibles y gastos fijos por reparación · sin IVA"
              hint="Solo para el desglose de cada precio: no cambia ningún precio."
              value={form.fixed}
              onChange={(fixed) => setForm({ ...form, fixed })}
            />
          </div>
          {problem && (
            <p className={styles.error} role="alert">
              {problem}
            </p>
          )}
          {note && (
            <p className={styles.muted} role="status">
              {note}
            </p>
          )}
          <p className={styles.copyRow}>
            <Button type="submit" size="sm" variant="primary" loading={saving} loadingText="Guardando…" disabledReason={missing ?? undefined}>
              Guardar la regla
            </Button>
          </p>
        </form>
      )}
    </details>
  );
}
