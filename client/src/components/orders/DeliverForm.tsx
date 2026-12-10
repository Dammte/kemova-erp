"use client";

import { useState } from "react";
import { ActionCard, ActionSection, SegmentedControl, SelectChips, SelectTiles } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { METHOD_TILES, type Method } from "./ChargeForm";
import type { OrderDetail } from "./orderDetail";
import styles from "./OrderPanel.module.css";

/** Design R5 5.3: the usual reasons for handing over with money owed. */
const OWED_REASONS = ["Paga al recoger otra", "Cliente de confianza", "Lo paga la tienda"] as const;

/** «Funda, cargador y caja» → ["Funda", "cargador", "caja"]: what the client left, one by one. */
export const accessoryList = (text: string | null | undefined): string[] =>
  (text ?? "")
    .split(/[,;·\n]|\s+y\s+/)
    .map((a) => a.trim())
    .filter(Boolean);

/**
 * Design R5 5.3 «Entregar»: the action card with the money block of «Cobrar».
 * Daniel, 2026-12-06 «entrega rápida»: no «Cliente conforme» tick, the reason
 * for handing over with money owed is optional, and an order still in
 * progress is delivered (and finished) straight away.
 */
export function DeliverForm({
  order,
  onDone,
  onCancel,
}: {
  order: OrderDetail;
  onDone: () => void;
  onCancel: () => void;
}) {
  const owed = Number(order.balance ?? 0);
  const paid = Number(order.amountPaid ?? 0);
  const total = Number(order.totalPrice ?? 0) || owed + paid;
  const accessories = accessoryList(order.accessories);
  // Same id on every retry: a charge that reached the server is not repeated.
  const [paymentId] = useState(() => crypto.randomUUID());
  const [mode, setMode] = useState<"charge" | "owe">("charge");
  const [method, setMethod] = useState<Method | null>(null);
  const [preset, setPreset] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [returned, setReturned] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const charging = owed > 0 && mode === "charge";
  const owedReason = (preset ?? reason).trim();
  // Design R5 A·07: the button says what is missing.
  const missing =
    charging && method === null
      ? "Elige la forma de pago"
      : returned.length < accessories.length
        ? "Marca los accesorios devueltos"
        : null;
  const label = charging
    ? `Cobrar ${formatEur(owed)} y entregar`
    : owed > 0
      ? `Entregar con ${formatEur(owed)} pendientes`
      : "Entregar";

  const submit = async () => {
    setSaving(true);
    setProblem(null);
    const send = (url: string, verb: string, body: object) =>
      apiFetch(url, {
        method: verb,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    try {
      if (charging) {
        const res = await send(`${API_URL}/service-orders/${order.id}/payments`, "POST", {
          id: paymentId,
          kind: "charge",
          amount: owed,
          method,
        });
        if (!res.ok) {
          setProblem(
            await errorMessage(res, "No se ha registrado el cobro. No devuelvas el equipo todavía: reintenta."),
          );
          return;
        }
      }
      const res = await send(`${API_URL}/service-orders/${order.id}`, "PATCH", {
        status: "entregado",
        ...(owed > 0 && mode === "owe" && owedReason ? { owedReason } : {}),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido entregar la orden."));
        return;
      }
      onDone();
    } catch {
      setProblem(
        charging
          ? "Se ha perdido la conexión. No cobres otra vez en el datáfono: reintenta y se apuntará el mismo cobro."
          : "No se ha podido entregar la orden. Comprueba la conexión.",
      );
    } finally {
      setSaving(false);
    }
  };

  const client = `${order.client.firstName} ${order.client.lastName ?? ""}`.trim();
  const device = [order.device?.brand, order.device?.model].filter(Boolean).join(" ");
  const [first, ...rest] = order.lines;
  const service = first && (rest.length ? `${first.description} +${rest.length}` : first.description);
  const share = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;

  return (
    <ActionCard
      title={`Entregar ${order.code}`}
      summary={[client, device, service].filter(Boolean).join(" · ")}
      effect={order.status !== "finalizado" ? "También queda como finalizada" : undefined}
      submitLabel={label}
      missing={missing}
      saving={saving}
      problem={problem}
      onSubmit={() => void submit()}
      onBack={onCancel}
    >
      {owed > 0 ? (
        <ActionSection>
          <div className={styles.owedBlock}>
            <p className={styles.owedLine}>
              <span>
                Pendiente <strong>{formatEur(owed)}</strong>
              </span>
              <span className={styles.muted}>
                Cobrado {formatEur(paid)} de {formatEur(total)}
              </span>
            </p>
            <span className={styles.owedBar} aria-hidden>
              <span style={{ width: `${share}%` }} />
            </span>
          </div>
          <SegmentedControl
            label="Cobro"
            value={mode}
            onChange={setMode}
            options={[
              { value: "charge", label: `Cobrar ahora ${formatEur(owed)}` },
              { value: "owe", label: "Entregar con saldo pendiente" },
            ]}
          />
          {mode === "charge" ? (
            <SelectTiles
              label="Forma de pago"
              name={`deliver-method-${order.id}`}
              className={styles.deliverTiles}
              options={METHOD_TILES}
              value={method}
              onChange={setMethod}
            />
          ) : (
            <>
              <SelectChips
                label="Motivo"
                labelNote="· opcional"
                options={OWED_REASONS.map((r) => ({ value: r, label: r }))}
                values={preset ? [preset] : []}
                onToggle={(r) => {
                  setPreset((p) => (p === r ? null : r));
                  setReason("");
                }}
              />
              <input
                className={styles.input}
                aria-label="Otro motivo"
                value={reason}
                maxLength={300}
                placeholder="Otro motivo · queda en el historial con tu nombre"
                onChange={(e) => {
                  setReason(e.target.value);
                  setPreset(null);
                }}
              />
              <p className={styles.muted}>Quedará «Debe {formatEur(owed)}» en la orden y en el Panel.</p>
            </>
          )}
        </ActionSection>
      ) : (
        <p className={styles.strong}>Pagado del todo.</p>
      )}

      {accessories.length > 0 && (
        <ActionSection>
          <SelectChips
            label="Devolver al cliente"
            labelNote="· marca lo que devuelves"
            options={accessories.map((a) => ({ value: a, label: a }))}
            values={returned}
            onToggle={(a) => setReturned((r) => (r.includes(a) ? r.filter((x) => x !== a) : [...r, a]))}
          />
        </ActionSection>
      )}

      {order.physicalCondition && <p className={styles.muted}>Estado de entrada: {order.physicalCondition}</p>}
    </ActionCard>
  );
}
