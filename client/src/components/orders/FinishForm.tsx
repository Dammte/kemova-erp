"use client";

import { useState } from "react";
import { ActionCard, ActionSection, Button, Switch } from "@/components/ui";
import { formatEur } from "@/lib/format";
import { PartsPicker, type UsedPart } from "./PartsPicker";
import styles from "./OrderPanel.module.css";

/**
 * The PATCH that finishes an order. Daniel, 2026-12-13: finishing means
 * repaired (what is not repaired is cancelled), so there is no result to pick
 * and the server records it; the work done is optional and only printed on
 * the receipt when asked for.
 */
export function finishPayload(workDone: string, onReceipt: boolean, used: UsedPart[] = []) {
  const work = workDone.trim() || null;
  return {
    status: "finalizado" as const,
    workDone: work,
    workDoneOnReceipt: Boolean(work) && onReceipt,
    // Taken out of stock by the server in the same step as finishing.
    ...(used.length ? { parts: used.map((u) => ({ inventoryId: u.part.id, quantity: u.quantity })) } : {}),
  };
}

/** Notes the technician writes most, added with a tap. */
const NOTE_TEMPLATES = ["Sustituida la pantalla", "Probado táctil y Face ID", "Datos conservados"];

/**
 * Design R5 B·5.1 «Finalizar», simplified (Daniel, 2026-12-13): only the
 * parts used and the work done, both optional. Used in the order's panel and
 * in the list's «Finalizar» dialog.
 */
export function FinishForm({
  code,
  summary,
  money,
  initialWork,
  initialOnReceipt = false,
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
  /** Whether the work already prints on the receipt (an order reopened). */
  initialOnReceipt?: boolean;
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
  const [onReceipt, setOnReceipt] = useState(initialOnReceipt);
  const [used, setUsed] = useState<UsedPart[]>([]);

  const payload = () => finishPayload(work, onReceipt, used);
  const owed = money ? money.total - money.paid : 0;

  return (
    <ActionCard
      bare={!framed}
      title={code ? `Finalizar ${code}` : "Finalizar orden"}
      summary={summary}
      submitLabel="Finalizar orden"
      saving={saving}
      onSubmit={() => onSubmit(payload())}
      onBack={onCancel}
      extraActions={
        onSubmitAndDeliver && (
          <Button loading={saving} onClick={() => onSubmitAndDeliver(payload())}>
            Finalizar y entregar…
          </Button>
        )
      }
    >
      {reported && <p className={styles.muted}>Avería declarada: {reported}</p>}

      {withParts && (
        <ActionSection>
          <PartsPicker used={used} onChange={setUsed} />
        </ActionSection>
      )}

      <ActionSection>
        <label className={styles.label} htmlFor="finish-work">
          Trabajo realizado <span className={styles.muted}>· opcional</span>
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
        </p>
        {work.trim() && (
          <Switch label="Mostrar en el ticket de entrega" checked={onReceipt} onChange={setOnReceipt} />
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
