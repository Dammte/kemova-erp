"use client";

import { useState } from "react";
import { ActionCard, ActionSection, Button, SegmentedControl, SelectChips } from "@/components/ui";
import { formatEur } from "@/lib/format";
import { PartsPicker, shortParts, type UsedPart } from "./PartsPicker";
import styles from "./OrderPanel.module.css";

/** The server's ORDER_TESTS, in the order the technician runs them. */
export const TESTS = [
  ["touch", "Táctil"],
  ["cameras", "Cámaras"],
  ["charging", "Carga"],
  ["audio", "Audio"],
  ["biometrics", "Face ID / huella"],
  ["network", "Red"],
] as const;
type Test = (typeof TESTS)[number][0];
type Result = "repaired" | "not_repaired";

/** The PATCH that finishes an order; the work done is printed on the delivery receipt. */
export function finishPayload(
  workDone: string,
  tests: Test[],
  result: Result,
  reason: string,
  used: UsedPart[] = [],
) {
  return {
    status: "finalizado" as const,
    // Optional (Daniel, 2026-12-06): an empty box clears it.
    workDone: workDone.trim() || null,
    testsDone: TESTS.map(([t]) => t).filter((t) => tests.includes(t)),
    result,
    notRepairedReason: result === "not_repaired" ? reason.trim() : null,
    // Taken out of stock by the server in the same step as finishing.
    ...(used.length ? { parts: used.map((u) => ({ inventoryId: u.part.id, quantity: u.quantity })) } : {}),
  };
}

/** Design R5 B·5.1: the usual reasons, one tap; «Otro» asks for the text. */
export const REASONS = ["No tiene arreglo", "El cliente no acepta", "Sin pieza disponible", "Otro"] as const;
type Reason = (typeof REASONS)[number];

/** Notes the technician writes most, added with a tap. */
const NOTE_TEMPLATES = ["Sustituida la pantalla", "Probado táctil y Face ID", "Datos conservados"];

/**
 * Design R5 B·5.1 «Finalizar»: the action card, in the order the technician
 * works: result, parts, tests, and the note for the receipt (optional and
 * folded). Used in the order's panel and in the list's «Finalizar» dialog.
 */
export function FinishForm({
  code,
  summary,
  money,
  initialWork,
  saving,
  withParts,
  framed = false,
  reported,
  onCancel,
  onSubmit,
  onSubmitAndDeliver,
}: {
  /** «MP-0142», for the title «Finalizar MP-0142». */
  code?: string;
  /** Client · device, under the title. */
  summary?: string;
  /** What is owed, shown at the end of the card. */
  money?: { total: number; paid: number };
  initialWork: string;
  /** In the order's panel it is a card of its own; a dialog already frames it. */
  framed?: boolean;
  /** What the customer reported, to have it in view while finishing. */
  reported?: string | null;
  saving: boolean;
  /** Only the partners see and use stock. */
  withParts: boolean;
  onCancel: () => void;
  onSubmit: (payload: ReturnType<typeof finishPayload>) => void;
  /**
   * Daniel, 2026-12-06: the customer is waiting at the counter, so finish
   * and go straight on to the delivery (its payment and receipt).
   */
  onSubmitAndDeliver?: (payload: ReturnType<typeof finishPayload>) => void;
}) {
  const [work, setWork] = useState(initialWork);
  const [noteOpen, setNoteOpen] = useState(Boolean(initialWork.trim()));
  const [tests, setTests] = useState<Test[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [reason, setReason] = useState<Reason | null>(null);
  const [otherReason, setOtherReason] = useState("");
  const [used, setUsed] = useState<UsedPart[]>([]);

  const reasonText = reason === "Otro" ? otherReason.trim() : (reason ?? "");
  // Design R5 A·07: the button says what is missing.
  const missing = !result
    ? "Elige el resultado"
    : result === "not_repaired" && !reasonText
      ? reason === "Otro"
        ? "Escribe el motivo"
        : "Elige el motivo"
      : shortParts(used).length
        ? "Corrige las piezas sin stock"
        : null;

  const payload = () => finishPayload(work, tests, result ?? "repaired", reasonText, used);
  const toggle = (t: Test) => setTests((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]));
  const all = tests.length === TESTS.length;
  const owed = money ? money.total - money.paid : 0;

  return (
    <ActionCard
      bare={!framed}
      title={code ? `Finalizar ${code}` : "Finalizar orden"}
      summary={summary}
      submitLabel="Finalizar orden"
      missing={missing}
      saving={saving}
      onSubmit={() => onSubmit(payload())}
      onBack={onCancel}
      extraActions={
        onSubmitAndDeliver &&
        !missing && (
          <Button loading={saving} onClick={() => onSubmitAndDeliver(payload())}>
            Finalizar y entregar…
          </Button>
        )
      }
    >
      {reported && <p className={styles.muted}>Avería declarada: {reported}</p>}

      <ActionSection>
        <SegmentedControl
          label="Resultado"
          options={[
            { value: "repaired", label: "Reparado" },
            { value: "not_repaired", label: "No reparado" },
          ]}
          value={result}
          onChange={setResult}
        />
        {result === "not_repaired" && (
          <>
            <SegmentedControl
              label="Motivo"
              labelNote="· sale en el aviso al cliente"
              options={REASONS.map((r) => ({ value: r, label: r }))}
              value={reason}
              onChange={setReason}
            />
            {reason === "Otro" && (
              <input
                className={styles.input}
                aria-label="Por qué no se repara"
                value={otherReason}
                maxLength={300}
                autoFocus
                onChange={(e) => setOtherReason(e.target.value)}
              />
            )}
          </>
        )}
      </ActionSection>

      {withParts && (
        <ActionSection>
          <PartsPicker used={used} onChange={setUsed} />
          {used.length === 0 && <p className={styles.muted}>Sin repuestos · el stock no cambia.</p>}
        </ActionSection>
      )}

      <ActionSection>
        <SelectChips
          label="Pruebas hechas"
          labelNote={`· ${tests.length} de ${TESTS.length}`}
          options={TESTS.map(([value, label]) => ({ value, label }))}
          values={tests}
          onToggle={toggle}
        />
        <p className={styles.actions}>
          <Button variant="ghost" size="sm" onClick={() => setTests(all ? [] : TESTS.map(([t]) => t))}>
            {all ? "Desmarcar todas" : "Marcar todas"}
          </Button>
        </p>
      </ActionSection>

      <ActionSection>
        {noteOpen ? (
          <>
            <label className={styles.label} htmlFor="finish-work">
              Trabajo realizado <span className={styles.muted}>· opcional, sale en el resguardo de entrega</span>
            </label>
            <textarea
              id="finish-work"
              className={styles.textarea}
              value={work}
              maxLength={1000}
              rows={3}
              onChange={(e) => setWork(e.target.value)}
            />
            <p className={styles.actions}>
              {NOTE_TEMPLATES.map((t) => (
                <Button
                  key={t}
                  variant="ghost"
                  size="sm"
                  onClick={() => setWork((w) => (w.trim() ? `${w.trim().replace(/\.?$/, ".")} ${t}.` : `${t}.`))}
                >
                  + {t}
                </Button>
              ))}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setWork("");
                  setNoteOpen(false);
                }}
              >
                Quitar nota
              </Button>
            </p>
          </>
        ) : (
          <p className={styles.actions}>
            <Button variant="ghost" size="sm" onClick={() => setNoteOpen(true)}>
              Añadir nota para el resguardo
            </Button>
          </p>
        )}
      </ActionSection>

      {money && money.total > 0 && (
        <p className={styles.muted}>
          Total {formatEur(money.total)} · Cobrado {formatEur(money.paid)}
          {owed > 0 && <> · Pendiente {formatEur(owed)}</>}
        </p>
      )}
    </ActionCard>
  );
}
