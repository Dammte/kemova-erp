"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Banknote, Check, Trash2, MoreHorizontal, PackageCheck, PackageOpen, PackagePlus, PhoneIncoming, RotateCcw, Send } from "lucide-react";
import { Button } from "@/components/ui";
import { useAuth } from "@/components/auth/AuthProvider";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { DeliverForm } from "./DeliverForm";
import { CancelForm } from "./CancelForm";
import { awayReason, finishBlocked, type OrderDetail, type OrderPayment } from "./orderDetail";
import { FinishForm } from "./FinishForm";
import { FAULT_LABEL } from "./orderListModel";
import { PartOrderForm, PartOrderList, usePartOrders } from "./PartOrderSection";
import styles from "./OrderPanel.module.css";

/**
 * Design R3 3.3: the panel's main action for the order's status, «Cobrar» as
 * the second one while money is owed, and the rest under «⋯». Other moves
 * stay in the list's status menu.
 */
export function OrderActions({
  order,
  payments,
  onChanged,
  onCharge,
  onNotify,
  notified = true,
  menu,
  onDeleted,
  startDelivery = false,
}: {
  order: OrderDetail;
  payments: OrderPayment[];
  onChanged: () => void;
  /** Opens the charge form; offered while something is owed. */
  onCharge?: () => void;
  /** Opens the notice form; a finished order not notified yet leads with it. */
  onNotify?: () => void;
  /** Whether the client was told since the order was finished. */
  notified?: boolean;
  /** Links that go first under «⋯» (printing, the quote). */
  menu?: ReactNode;
  /** After the order went to the trash: leave it, it can no longer be read. */
  onDeleted?: () => void;
  /** Opened from «Entregado…» in the list: straight to the delivery. */
  startDelivery?: boolean;
}) {
  const { user } = useAuth();
  const [step, setStep] = useState<
    "idle" | "finish" | "deliver" | "cancel" | "part" | "reject" | "reopen" | "delete"
  >(startDelivery ? "deliver" : "idle");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Parts are ordered from the partners' stock (decision 5).
  const partner = user?.role === "SUPER_ADMIN";
  const [partsSeen, setPartsSeen] = useState(0);
  const ordered = usePartOrders(order.id, partner, `${order.status}:${partsSeen}`);
  const partsChanged = () => {
    setPartsSeen((n) => n + 1);
    onChanged();
  };

  const patch = async (body: object): Promise<boolean> => {
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido guardar el cambio."));
        return false;
      }
      onChanged();
      return true;
    } catch {
      setProblem("No se ha podido guardar el cambio. Comprueba la conexión.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  /** Daniel, 2026-12-06: the owner deletes an order; it waits in Papelera. */
  const remove = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${order.id}`, { method: "DELETE" });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido eliminar la orden."));
        return;
      }
      setStep("idle");
      (onDeleted ?? onChanged)();
    } catch {
      setProblem("No se ha podido eliminar la orden. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };
  const confirmDelete = (
    <div className={styles.actionRow}>
      <p className={styles.hint}>
        La orden {order.code} va a la Papelera: deja de verse en las listas y se puede restaurar desde allí. Si tiene
        cobros, devuélvelos antes.
      </p>
      <Button variant="danger" icon={<Trash2 size={16} aria-hidden />} loading={saving} onClick={() => void remove()}>
        Eliminar orden
      </Button>
      <Button variant="ghost" onClick={() => setStep("idle")}>
        No eliminar
      </Button>
    </div>
  );
  const deleteItem = partner && (
    <button type="button" className={`${styles.menuItem} ${styles.menuDanger}`} onClick={() => setStep("delete")}>
      Eliminar orden…
    </button>
  );

  const resume = (label: string, icon: ReactNode, hint: string) => (
    <>
      <p className={styles.hint}>{hint}</p>
      <Button variant="primary" icon={icon} loading={saving} onClick={() => patch({ status: "en_progreso" })}>
        {label}
      </Button>
    </>
  );

  let body: ReactNode;
  const { status } = order;
  const away = awayReason(order);
  if (status === "pendiente_cliente") {
    body = resume("Cliente respondió", <PhoneIncoming size={16} aria-hidden />, "La orden vuelve a «En progreso».");
  } else if (status === "pendiente_piezas" && ordered?.length) {
    const waiting = ordered.some((p) => !p.receivedAt);
    body = (
      <>
        <PartOrderList rows={ordered} onReceived={partsChanged} />
        {waiting ? (
          <p className={styles.hint}>Al marcarla recibida se suma al stock.</p>
        ) : (
          resume("Volver a En progreso", <PackageCheck size={16} aria-hidden />, "Pieza recibida: la reparación puede seguir.")
        )}
      </>
    );
  } else if (status === "pendiente_piezas") {
    body = resume("Pieza recibida", <PackageCheck size={16} aria-hidden />, "La orden vuelve a «En progreso».");
  } else if (status === "en_progreso") {
    // A partner store's device away at the workshop is finished there.
    const blocked = finishBlocked(order.location, user?.role);
    body = blocked ? (
      <Button variant="primary" icon={<Check size={16} aria-hidden />} disabledReason={blocked}>
        Finalizar…
      </Button>
    ) :
      step === "finish" ? (
        <FinishForm
          framed
          code={order.code}
          summary={[`${order.client.firstName} ${order.client.lastName ?? ""}`.trim(), [order.device?.brand, order.device?.model].filter(Boolean).join(" ")]
            .filter(Boolean)
            .join(" · ")}
          money={{ total: Number(order.totalPrice ?? 0), paid: Number(order.amountPaid ?? 0) }}
          reported={order.reportedFaults.map((f) => FAULT_LABEL[f] ?? f).join(", ") || null}
          initialWork={order.workDone ?? ""}
          saving={saving}
          withParts={user?.role === "SUPER_ADMIN"}
          onCancel={() => setStep("idle")}
          onSubmit={(payload) => patch(payload)}
          onSubmitAndDeliver={
            away
              ? undefined
              : async (payload) => {
                  if (await patch(payload)) setStep("deliver");
                }
          }
        />
      ) : (
        <Button variant="primary" icon={<Check size={16} aria-hidden />} onClick={() => setStep("finish")}>
          Finalizar…
        </Button>
      );
  } else if (status === "finalizado") {
    // A partner store's device must be back at the store before telling the client or handing it over.
    body = away ? (
      <Button variant="primary" icon={<PackageOpen size={16} aria-hidden />} disabledReason={away}>
        Entregar…
      </Button>
    ) :
      step === "deliver" ? (
        <DeliverForm order={order} onCancel={() => setStep("idle")} onDone={onChanged} />
      ) : !notified && onNotify ? (
        <>
          <Button variant="primary" icon={<Send size={16} aria-hidden />} onClick={onNotify}>
            Avisar al cliente
          </Button>
          <Button icon={<PackageOpen size={16} aria-hidden />} onClick={() => setStep("deliver")}>
            Entregar…
          </Button>
        </>
      ) : (
        <Button variant="primary" icon={<PackageOpen size={16} aria-hidden />} onClick={() => setStep("deliver")}>
          Entregar…
        </Button>
      );
  } else {
    // Delivered or cancelled: read only; printing is what is left to do.
    return (
      <section className={styles.next} aria-label="Acciones de la orden">
        <p className={styles.readOnly}>
          {status === "entregado" ? "Entregada" : "Cancelada"} · solo lectura
        </p>
        {step === "delete" ? (
          confirmDelete
        ) : step === "reopen" ? (
          // Daniel, 2026-12-01: the stores reopen their own closed orders too.
          <div className={styles.actionRow}>
            <p className={styles.hint}>
              {status === "entregado"
                ? "Vuelve a «En progreso»: se borran las fechas de finalizada y entregada y su comisión."
                : "Vuelve a «En progreso» y se borra el motivo de cancelación."}
            </p>
            <Button
              variant="primary"
              icon={<RotateCcw size={16} aria-hidden />}
              loading={saving}
              onClick={async () => {
                if (await patch({ status: "en_progreso" })) setStep("idle");
              }}
            >
              Reabrir orden
            </Button>
            <Button variant="ghost" onClick={() => setStep("idle")}>
              No reabrir
            </Button>
          </div>
        ) : (
          <div className={styles.actionRow}>
            {onCharge && Number(order.balance) > 0 && status !== "cancelado" && (
              <Button variant="primary" icon={<Banknote size={16} aria-hidden />} onClick={onCharge}>
                Cobrar
              </Button>
            )}
            <MoreMenu>
              {menu}
              <button type="button" className={styles.menuItem} onClick={() => setStep("reopen")}>
                Reabrir orden…
              </button>
              {deleteItem}
            </MoreMenu>
          </div>
        )}
        {problem && (
          <p className={styles.error} role="alert">
            {problem}
          </p>
        )}
      </section>
    );
  }
  const canOrderPart = partner && (status === "en_progreso" || status === "pendiente_piezas");
  if (step === "delete") {
    body = confirmDelete;
  } else if (step === "deliver" && status !== "finalizado") {
    // Daniel, 2026-12-06 «entrega rápida»: an open order is delivered (and
    // finished) in one step, once its device is back at its store.
    body = away ? (
      <p className={styles.hint}>{away}</p>
    ) : (
      <DeliverForm order={order} onCancel={() => setStep("idle")} onDone={onChanged} />
    );
  } else if (step === "cancel") {
    body = <CancelForm order={order} payments={payments} onCancel={() => setStep("idle")} onDone={onChanged} />;
  } else if (step === "reject") {
    body = (
      <ReasonForm
        label="Por qué no procede la garantía"
        placeholder="Golpe en la pantalla nueva"
        submit="Marcar «no procede»"
        saving={saving}
        onCancel={() => setStep("idle")}
        onSubmit={async (reason) => {
          if (await patch({ warrantyRejectedReason: reason })) setStep("idle");
        }}
      />
    );
  } else if (step === "part") {
    body = (
      <PartOrderForm
        orderId={order.id}
        device={order.device}
        movesStatus={status !== "pendiente_piezas"}
        onCancel={() => setStep("idle")}
        onDone={() => {
          setStep("idle");
          partsChanged();
        }}
      />
    );
  } else if (step === "idle") {
    // A delivered order is not cancelled: its money goes back with a refund.
    const owed = Number(order.balance) > 0;
    const row = (
      <div className={styles.actionRow}>
        {body}
        {/* Daniel, 2026-12-01: used on many orders, so a button rather than inside «⋯». */}
        {canOrderPart && (
          <Button icon={<PackagePlus size={16} aria-hidden />} onClick={() => setStep("part")}>
            {ordered?.length ? "Pedir otra pieza…" : "Pedir pieza…"}
          </Button>
        )}
        {status !== "finalizado" && (
          <Button
            icon={<PackageOpen size={16} aria-hidden />}
            disabledReason={away ?? undefined}
            onClick={() => setStep("deliver")}
          >
            Entregar…
          </Button>
        )}
        {onCharge && owed && (
          <Button icon={<Banknote size={16} aria-hidden />} onClick={onCharge}>
            Cobrar
          </Button>
        )}
        <MoreMenu>
          {menu}
          {/* Design R2 «Garantía no procede»: the claim is not covered, the work is charged as usual. */}
          {order.warrantyOfId &&
            (order.warrantyRejectedReason ? (
              <button type="button" className={styles.menuItem} onClick={() => void patch({ warrantyRejectedReason: null })}>
                La garantía sí procede
              </button>
            ) : (
              <button type="button" className={styles.menuItem} onClick={() => setStep("reject")}>
                Garantía no procede…
              </button>
            ))}
          <button type="button" className={`${styles.menuItem} ${styles.menuDanger}`} onClick={() => setStep("cancel")}>
            Cancelar orden…
          </button>
          {deleteItem}
        </MoreMenu>
      </div>
    );
    body = row;
  }

  return (
    <section className={styles.next} aria-label="Siguiente paso">
      {body}
      {problem && (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}

/** A short form that only asks for a required reason. */
function ReasonForm({
  label,
  placeholder,
  submit,
  saving,
  onSubmit,
  onCancel,
}: {
  label: string;
  placeholder: string;
  submit: string;
  saving: boolean;
  onSubmit: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim() && !saving) onSubmit(reason.trim());
  };
  return (
    <form
      className={styles.finish}
      onSubmit={send}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
      aria-label={submit}
    >
      <label className={styles.label} htmlFor="reason-form">
        {label}
      </label>
      <input
        id="reason-form"
        className={styles.input}
        value={reason}
        maxLength={300}
        autoFocus
        placeholder={placeholder}
        onChange={(e) => setReason(e.target.value)}
      />
      <p className={styles.actions}>
        <Button
          type="submit"
          variant="primary"
          loading={saving}
          disabledReason={reason.trim() ? undefined : "Escribe el motivo."}
        >
          {submit}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Volver
        </Button>
      </p>
    </form>
  );
}

/** «⋯»: the order's less frequent actions. Esc and a click outside close it. */
function MoreMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [open]);
  return (
    <div
      className={styles.more}
      ref={wrap}
      onKeyDown={(e) => {
        // Esc closes the menu, not the panel.
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <Button
        variant="secondary"
        aria-label="Más acciones"
        aria-expanded={open}
        aria-controls={id}
        icon={<MoreHorizontal size={16} aria-hidden />}
        onClick={() => setOpen((o) => !o)}
      />
      <div id={id} className={styles.menu} hidden={!open} onClick={() => setOpen(false)}>
        {children}
      </div>
    </div>
  );
}
