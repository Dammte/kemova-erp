"use client";

import { useState, type FocusEvent, type KeyboardEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, MoneyInput, TextField } from "@/components/ui";
import { formatEur } from "@/lib/format";
import { METHODS } from "@/components/orders/ChargeForm";
import { EMPTY_DRAFT, QUICK_SERVICES, draftReady, linesTotal, newLine, orderTotal, totalAdjustment, type IntakeState } from "./intake";
import { splitRatesByFault, type ModelRate } from "./modelRates";
import styles from "./Intake.module.css";

import { qualityLabel } from "@/lib/qualities";

type Money = Pick<IntakeState, "lines" | "draft" | "deposit" | "method" | "agreedTotal">;

const focus = (name: string) =>
  requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[name="${name}"]`)?.focus());

/**
 * Block "Servicios y precio": one row to write a service and its amount,
 * «Añadir» puts it on the list below, where a mistake is removed with one
 * tap. Suggestions only write the text. The total is the list's sum.
 * Leaving the row with a service written adds it, so a forgotten «Añadir»
 * does not lose it.
 */
export function ServicePicker({
  value,
  suggested = [],
  model = "",
  rates = [],
  faults = [],
  onChange,
}: {
  value: Money;
  /** Jobs the declared symptoms point to: shown first and marked. */
  suggested?: string[];
  /** The device's model, to title its rates. */
  model?: string;
  /** The price list's rates for that model: a tap adds the line with its price. */
  rates?: ModelRate[];
  /** The declared symptoms: they choose which rates are recommended. */
  faults?: string[];
  onChange: (patch: Partial<Money>) => void;
}) {
  const { lines, draft } = value;
  const ready = draftReady(draft);
  /** Said once a service went on the list without pressing «Añadir». */
  const [autoAdded, setAutoAdded] = useState<string | null>(null);

  // An amount that could not be read keeps its message instead of becoming 0.
  const unreadPrice = () =>
    draft.price === null && Boolean(document.querySelector<HTMLInputElement>('[name="service-price"]')?.value.trim());
  const put = () => onChange({ lines: [...lines, newLine(draft.description, draft.price ?? 0)], draft: EMPTY_DRAFT, agreedTotal: null });
  const add = () => {
    if (!ready) return focus("service-entry");
    if (unreadPrice()) return focus("service-price");
    put();
    setAutoAdded(null);
    focus("service-entry");
  };
  // Focus going to another part of the form (or anywhere else) adds what was written.
  const onLeave = (e: FocusEvent<HTMLDivElement>) => {
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    if (!ready || unreadPrice()) return;
    put();
    setAutoAdded(draft.description.trim());
  };
  // Enter adds the service instead of sending the whole form.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      add();
    }
  };
  const suggest = (name: string) => {
    onChange({ draft: { ...draft, description: name } });
    focus("service-price");
  };

  const total = orderTotal(value);
  // Compatible and original share a name: the line says which one was quoted.
  const rateText = (r: ModelRate) => (r.quality ? `${r.name.trim()} (${qualityLabel(r.quality, null, r.qualityNote).toLowerCase()})` : r.name.trim());
  const added = (r: ModelRate) => lines.some((l) => l.description === rateText(r));
  const addRate = (r: ModelRate) => {
    if (!added(r)) onChange({ lines: [...lines, newLine(rateText(r), Number(r.price), r.id)], agreedTotal: null });
  };
  const { recommended, others } = splitRatesByFault(rates, faults);
  const rateChip = (r: ModelRate) => (
    <button
      key={r.id}
      type="button"
      className={`${styles.chip} ${styles.rateChip}`}
      aria-pressed={added(r)}
      title={added(r) ? "Ya está en la orden" : "Añadir con este precio"}
      onClick={() => addRate(r)}
    >
      {r.name}
      {r.quality && <span className={styles.muted}> · {qualityLabel(r.quality, null, r.qualityNote).toLowerCase()}</span>}
      <strong>{formatEur(Number(r.price))}</strong>
      {r.b2b && (
        <span className={styles.muted} title="Lo que te factura Kemova (con IVA) y tu margen al precio recomendado">
          {" "}
          · B2B {formatEur(r.b2b.gross)} · margen {formatEur(r.b2b.storeMargin)}
        </span>
      )}
    </button>
  );

  return (
    <>
      <div className={styles.entryRow} onKeyDown={onKey} onBlur={onLeave}>
        <TextField
          name="service-entry"
          label="Servicio"
          placeholder="Qué se va a hacer"
          maxLength={150}
          value={draft.description}
          onChange={(e) => {
            setAutoAdded(null);
            onChange({ draft: { ...draft, description: e.target.value } });
          }}
        />
        <MoneyInput
          name="service-price"
          label="Importe"
          placeholder="0,00"
          value={draft.price}
          onChange={(price) => onChange({ draft: { ...draft, price } })}
        />
        {/* Always enabled: a reason under it would push it out of line with the fields. */}
        <Button variant="secondary" className={styles.entryAdd} icon={<Plus size={16} aria-hidden />} onClick={add}>
          Añadir
        </Button>
      </div>
      {autoAdded && (
        <p className={styles.muted} role="status">
          «{autoAdded}» se ha añadido a la lista.
        </p>
      )}

      {rates.length > 0 && (
        <div className={styles.group}>
          <span className={styles.muted} id="model-rates">
            {recommended.length > 0 ? `Tarifa recomendada de ${model.trim()}` : `Tarifas de ${model.trim()}`}
          </span>
          {recommended.length > 0 && (
            <div className={styles.chips} role="group" aria-labelledby="model-rates">
              {recommended.map(rateChip)}
            </div>
          )}
          {others.length > 0 && (
            <details className={styles.billing} open={recommended.length === 0 ? undefined : false}>
              <summary className={styles.moreSummary}>
                {recommended.length > 0 ? `Ver otras tarifas (${others.length})` : `Ver tarifas (${others.length})`}
              </summary>
              <div className={styles.chips} role="group" aria-label="Otras tarifas del modelo">
                {others.map(rateChip)}
              </div>
            </details>
          )}
        </div>
      )}

      <div className={styles.group}>
        <span className={styles.muted} id="service-suggestions">
          Sugerencias
        </span>
        <div className={styles.chips} role="group" aria-labelledby="service-suggestions">
          {[...suggested, ...QUICK_SERVICES.filter((n) => !suggested.includes(n))].map((name) => (
            <button
              key={name}
              type="button"
              className={`${styles.chip} ${suggested.includes(name) ? styles.suggested : ""}`}
              title={suggested.includes(name) ? "Sugerido por la avería" : undefined}
              onClick={() => suggest(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>

      {lines.length > 0 ? (
        <ul className={styles.lines} aria-label="Servicios añadidos">
          {lines.map((l) => (
            <li key={l.key}>
              <span>{l.description}</span>
              <span className={styles.lineEnd}>
                {formatEur(l.price)}
                <button
                  type="button"
                  className={styles.remove}
                  aria-label={`Quitar ${l.description}`}
                  onClick={() => onChange({ lines: lines.filter((x) => x.key !== l.key), agreedTotal: null })}
                >
                  <Trash2 size={16} aria-hidden />
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>
          Sin servicios todavía. Puedes crear la orden solo con la avería y presupuestar después.
        </p>
      )}

      <MoneyInput
        name="total"
        label="Total de la orden"
        hint={totalHint(value)}
        value={total}
        onChange={(v) => onChange({ agreedTotal: v === null || v === linesTotal(value) ? null : v })}
      />

      <MoneyInput
        name="deposit"
        label="Anticipo · opcional"
        hint="Lo que el cliente paga ahora, al dejar el equipo."
        error={value.deposit && value.deposit > total ? `El anticipo no puede superar el total (${formatEur(total)}).` : undefined}
        value={value.deposit}
        onChange={(v) => onChange({ deposit: v || null, ...(v ? {} : { method: null }) })}
      />

      {Boolean(value.deposit) && (
        <fieldset className={styles.group} data-field="method">
          <legend className={styles.label}>Forma de pago</legend>
          <div className={styles.chips}>
            {METHODS.map(([m, text]) => (
              <label key={m} className={styles.chip}>
                <input type="radio" name="deposit-method" checked={value.method === m} onChange={() => onChange({ method: m })} />
                {text}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );
}

/**
 * Under «Total de la orden»: only the final price matters (Daniel, 2026-12-15),
 * so a changed total is no longer explained as an adjustment or a discount.
 */
export function totalHint(s: Pick<IntakeState, "lines" | "agreedTotal">): string {
  if (totalAdjustment(s) !== 0) return "Puedes cambiarlo.";
  return s.lines.length ? "La suma de los servicios. Puedes cambiarlo." : "Puedes escribirlo aunque no haya servicios.";
}
