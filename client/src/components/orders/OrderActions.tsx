"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Banknote,
  Check,
  MoreHorizontal,
  PackageCheck,
  PackageOpen,
  PackagePlus,
  PhoneIncoming,
  Printer,
  RotateCcw,
  Send,
  Trash2,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui";
import { useAuth } from "@/components/auth/AuthProvider";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { DeliverForm } from "./DeliverForm";
import { CancelForm } from "./CancelForm";
import { awayReason, finishBlocked, type OrderDetail, type OrderPayment } from "./orderDetail";
import { FinishForm } from "./FinishForm";
import { FAULT_LABEL } from "./orderListModel";
import { netPaid, panelBar, type PanelAction } from "./orderActionsModel";
import { PartOrderForm, PartOrderList, usePartOrders } from "./PartOrderSection";
import { refundable } from "./RefundForm";
import styles from "./OrderPanel.module.css";

type Step = "idle" | "finish" | "deliver" | "cancel" | "part" | "reject" | "reopen" | "delete";

/**
 * Design R5 B·5.4: the order's action bar. One primary action for its
 * status, up to two secondary ones and the rest under «Más», with «Eliminar
 * orden…» last and in red. An action card (Finalizar, Entregar, Pedir pieza…)
 * takes the bar's place while it is open; never a modal over the panel.
 */
export function OrderActions({
  order,
  payments,
  onChanged,
  onCharge,
  onRefund,
  onNotify,
  menu,
  onDeleted,
  startDelivery = false,
}: {
  order: OrderDetail;
  payments: OrderPayment[];
  onChanged: () => void;
  /** Opens the charge form; offered while something is owed. */
  onCharge?: () => void;
  /** Opens the refund form; offered while a charge can be given back. */
  onRefund?: () => void;
  /** Opens the notice form (the client has a phone). */
  onNotify?: () => void;
  /** Printing and quote links, under «Más». */
  menu?: ReactNode;
  /** After the order went to the trash: leave it, it can no longer be read. */
  onDeleted?: () => void;
  /** Opened from «Entregado…» in the list: straight to the delivery. */
  startDelivery?: boolean;
}) {
  const { user } = useAuth();
  const [step, setStep] = useState<Step>(startDelivery ? "deliver" : "idle");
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

  const { status } = order;
  const away = awayReason(order);
  const open = status === "en_progreso" || status === "pendiente_cliente" || status === "pendiente_piezas";
  const closed = status === "entregado" || status === "cancelado";
  const partsWaiting = Boolean(ordered?.some((p) => !p.receivedAt));
  const partsIn = status === "pendiente_piezas" && Boolean(ordered?.length) && !partsWaiting;
  const close = () => setStep("idle");

  // The action cards: each one takes the bar's place while open.
  let card: ReactNode = null;
  if (step === "finish" && open) {
    card = (
      <FinishForm
        framed
        code={order.code}
        summary={[
          `${order.client.firstName} ${order.client.lastName ?? ""}`.trim(),
          [order.device?.brand, order.device?.model].filter(Boolean).join(" "),
        ]
          .filter(Boolean)
          .join(" · ")}
        money={{ total: Number(order.totalPrice ?? 0), paid: Number(order.amountPaid ?? 0) }}
        reported={order.reportedFaults.map((f) => FAULT_LABEL[f] ?? f).join(", ") || null}
        initialWork={order.workDone ?? ""}
        initialOnReceipt={order.workDoneOnReceipt ?? false}
        saving={saving}
        withParts={partner}
        onCancel={close}
        onSubmit={(payload) => patch(payload)}
        onSubmitAndDeliver={
          away
            ? undefined
            : async (payload) => {
                if (await patch(payload)) setStep("deliver");
              }
        }
      />
    );
  } else if (step === "deliver" && !closed) {
    // Daniel, 2026-12-06 «entrega rápida»: an open order is delivered (and
    // finished) in one step, once its device is back at its store.
    card = away ? (
      <p className={styles.hint}>{away}</p>
    ) : (
      <DeliverForm order={order} onCancel={close} onDone={onChanged} />
    );
  } else if (step === "cancel") {
    card = <CancelForm order={order} payments={payments} onCancel={close} onDone={onChanged} />;
  } else if (step === "reject") {
    card = (
      <ReasonForm
        label="Por qué no procede la garantía"
        placeholder="Golpe en la pantalla nueva"
        submit="Marcar «no procede»"
        saving={saving}
        onCancel={close}
        onSubmit={async (reason) => {
          if (await patch({ warrantyRejectedReason: reason })) close();
        }}
      />
    );
  } else if (step === "part") {
    card = (
      <PartOrderForm
        orderId={order.id}
        device={order.device}
        movesStatus={status !== "pendiente_piezas"}
        onCancel={close}
        onDone={() => {
          close();
          partsChanged();
        }}
      />
    );
  } else if (step === "reopen") {
    // Daniel, 2026-12-12: a partner store undoes a delivery (back to
    // «Finalizado»); only the workshop reopens a delivered order for real.
    const undoing = !partner && Boolean(order.location) && status === "entregado";
    const target = undoing ? "finalizado" : "en_progreso";
    card = (
      <div className={styles.actionRow}>
        <p className={styles.hint}>
          {undoing
            ? "Vuelve a «Finalizado»: se borra la fecha de entrega. La finalización y la factura no cambian."
            : status === "entregado"
              ? "Vuelve a «En progreso»: se borran las fechas de finalizada y entregada y su comisión."
              : status === "cancelado"
                ? "Vuelve a «En progreso» y se borra el motivo de cancelación."
                : "Vuelve a «En progreso» para seguir con la reparación."}
        </p>
        <Button
          variant="primary"
          icon={<RotateCcw size={16} aria-hidden />}
          loading={saving}
          onClick={async () => {
            if (await patch({ status: target })) close();
          }}
        >
          {undoing ? "Deshacer entrega" : "Reabrir orden"}
        </Button>
        <Button variant="ghost" onClick={close}>
          Volver
        </Button>
      </div>
    );
  } else if (step === "delete") {
    // Design R5 B «Eliminar en línea»: says why it cannot go yet, with the way out.
    const kept = netPaid(payments);
    card =
      kept > 0 ? (
        <div className={styles.actionRow} role="group" aria-label={`Eliminar ${order.code}`}>
          <p className={styles.hint}>
            <strong>No se puede eliminar ahora.</strong> Tiene {formatEur(kept)} cobrados: devuélvelos antes de
            eliminarla, o cancélala.
          </p>
          {onRefund && refundable(payments).length > 0 && (
            <Button
              icon={<Undo2 size={16} aria-hidden />}
              onClick={() => {
                close();
                onRefund();
              }}
            >
              Devolver cobro…
            </Button>
          )}
          <Button variant="ghost" onClick={close}>
            Volver
          </Button>
        </div>
      ) : (
        <div className={styles.actionRow} role="group" aria-label={`Eliminar ${order.code}`}>
          <p className={styles.hint}>
            La orden {order.code} irá a la Papelera: deja de verse en las listas y se puede restaurar desde allí.
          </p>
          <Button
            variant="danger"
            icon={<Trash2 size={16} aria-hidden />}
            loading={saving}
            onClick={() => void remove()}
          >
            Eliminar orden
          </Button>
          <Button variant="ghost" onClick={close}>
            Volver
          </Button>
        </div>
      );
  }

  const available = (a: PanelAction): boolean => {
    switch (a) {
      // Daniel, 2026-12-10: the workshop finishes; a partner store delivers
      // what the workshop finished.
      case "finish":
        return open && partner;
      case "deliver":
        return partner ? !closed : status === "finalizado";
      case "charge":
        return Boolean(onCharge) && Number(order.balance) > 0 && status !== "cancelado";
      case "notify":
        // A store's finished device must be back before the client is told to come.
        return Boolean(onNotify) && status !== "cancelado" && !(status === "finalizado" && away);
      case "part":
        return partner && (status === "en_progreso" || status === "pendiente_piezas");
      case "resume":
        return status === "pendiente_cliente" || (status === "pendiente_piezas" && !partsWaiting);
      case "refund":
        return Boolean(onRefund) && refundable(payments).length > 0;
      case "reopen":
        // Daniel, 2026-12-12: a partner store does not reopen what was finished
        // or delivered (server storeStatusProblem); a cancelled one it does.
        return (
          (status === "finalizado" || closed) &&
          (partner || !order.location || status === "cancelado" || status === "entregado")
        );
      case "warranty":
        return Boolean(order.warrantyOfId) && !closed;
      case "cancel":
        // Daniel, 2026-12-12: a store cancels only while it holds the device
        // and the workshop has not finished it.
        return !closed && (partner || !order.location || (status !== "finalizado" && !away));
      case "print":
        return status === "entregado";
      case "links":
        return Boolean(menu);
      case "delete":
        return partner;
    }
  };
  const bar = panelBar(status, available, { partsIn });

  const finishReason = finishBlocked(order.location, user?.role);
  const resumeLabel =
    status === "pendiente_cliente" ? "Cliente respondió" : partsIn ? "Volver a En progreso" : "Pieza recibida";
  const button = (a: PanelAction, primary: boolean): ReactNode => {
    const variant = primary ? "primary" : "secondary";
    switch (a) {
      case "finish":
        return (
          <Button
            key={a}
            variant={variant}
            icon={<Check size={16} aria-hidden />}
            disabledReason={finishReason ?? undefined}
            onClick={() => setStep("finish")}
          >
            Finalizar…
          </Button>
        );
      case "deliver":
        return (
          <Button
            key={a}
            variant={variant}
            icon={<PackageOpen size={16} aria-hidden />}
            disabledReason={away ?? undefined}
            onClick={() => setStep("deliver")}
          >
            Entregar…
          </Button>
        );
      case "charge":
        return (
          <Button key={a} variant={variant} icon={<Banknote size={16} aria-hidden />} onClick={onCharge}>
            Cobrar
          </Button>
        );
      case "notify":
        return (
          <Button key={a} variant={variant} icon={<Send size={16} aria-hidden />} onClick={onNotify}>
            Avisar al cliente
          </Button>
        );
      case "part":
        return (
          <Button
            key={a}
            variant={variant}
            icon={<PackagePlus size={16} aria-hidden />}
            onClick={() => setStep("part")}
          >
            {ordered?.length ? "Pedir otra pieza…" : "Pedir pieza…"}
          </Button>
        );
      case "resume":
        return (
          <Button
            key={a}
            variant={variant}
            icon={
              status === "pendiente_cliente" ? (
                <PhoneIncoming size={16} aria-hidden />
              ) : (
                <PackageCheck size={16} aria-hidden />
              )
            }
            loading={saving}
            onClick={() => void patch({ status: "en_progreso" })}
          >
            {resumeLabel}
          </Button>
        );
      case "refund":
        return (
          <Button key={a} variant={variant} icon={<Undo2 size={16} aria-hidden />} onClick={onRefund}>
            Devolver cobro…
          </Button>
        );
      case "reopen":
        return (
          <Button
            key={a}
            variant={variant}
            icon={<RotateCcw size={16} aria-hidden />}
            onClick={() => setStep("reopen")}
          >
            {!partner && order.location && status === "entregado" ? "Deshacer entrega…" : "Reabrir orden…"}
          </Button>
        );
      case "print":
        return (
          <Link
            key={a}
            href={`/ordenes/${order.id}/resguardo`}
            className={primary ? styles.primaryLink : styles.secondaryLink}
          >
            <Printer size={16} aria-hidden />
            Imprimir resguardo
          </Link>
        );
      default:
        return null;
    }
  };

  const menuItem = (a: PanelAction): ReactNode => {
    switch (a) {
      case "links":
        return (
          <span key={a} className={styles.menuGroup}>
            {menu}
          </span>
        );
      case "warranty":
        // Design R2 «Garantía no procede»: the claim is not covered, the work is charged as usual.
        return order.warrantyRejectedReason ? (
          <button
            key={a}
            type="button"
            className={styles.menuItem}
            onClick={() => void patch({ warrantyRejectedReason: null })}
          >
            La garantía sí procede
          </button>
        ) : (
          <button key={a} type="button" className={styles.menuItem} onClick={() => setStep("reject")}>
            Garantía no procede…
          </button>
        );
      case "cancel":
        return (
          <button key={a} type="button" className={styles.menuItem} onClick={() => setStep("cancel")}>
            Cancelar orden…
          </button>
        );
      case "delete":
        return (
          <button
            key={a}
            type="button"
            className={`${styles.menuItem} ${styles.menuDanger}`}
            onClick={() => setStep("delete")}
          >
            Eliminar orden…
          </button>
        );
      default: {
        const label = MENU_LABEL[a];
        const run: Record<string, () => void> = {
          finish: () => setStep("finish"),
          deliver: () => setStep("deliver"),
          charge: () => onCharge?.(),
          notify: () => onNotify?.(),
          part: () => setStep("part"),
          resume: () => void patch({ status: "en_progreso" }),
          refund: () => onRefund?.(),
          reopen: () => setStep("reopen"),
        };
        const blocked = (a === "finish" && finishReason) || (a === "deliver" && away) || null;
        return (
          <button
            key={a}
            type="button"
            className={styles.menuItem}
            aria-disabled={blocked ? true : undefined}
            title={blocked ?? undefined}
            onClick={() => {
              if (!blocked) run[a]?.();
            }}
          >
            {a === "part" && ordered?.length ? "Pedir otra pieza…" : a === "resume" ? resumeLabel : label}
          </button>
        );
      }
    }
  };

  return (
    <section className={styles.next} aria-label="Acciones de la orden">
      {closed && step === "idle" && (
        <p className={styles.readOnly}>{status === "entregado" ? "Entregada" : "Cancelada"} · solo lectura</p>
      )}
      {status === "pendiente_piezas" && ordered && ordered.length > 0 && step === "idle" && (
        <>
          <PartOrderList rows={ordered} onReceived={partsChanged} />
          <p className={styles.hint}>
            {partsWaiting ? "Al marcarla recibida se suma al stock." : "Pieza recibida: la reparación puede seguir."}
          </p>
        </>
      )}
      {card ?? (
        <div className={styles.actionRow}>
          {bar.primary && button(bar.primary, true)}
          {bar.secondary.map((a) => button(a, false))}
          {bar.more.length > 0 && <MoreMenu>{bar.more.map(menuItem)}</MoreMenu>}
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

const MENU_LABEL: Partial<Record<PanelAction, string>> = {
  finish: "Finalizar…",
  deliver: "Entregar…",
  charge: "Cobrar",
  notify: "Avisar al cliente",
  part: "Pedir pieza…",
  refund: "Devolver cobro…",
  reopen: "Reabrir orden…",
};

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
      >
        Más
      </Button>
      <div id={id} className={styles.menu} hidden={!open} onClick={() => setOpen(false)}>
        {children}
      </div>
    </div>
  );
}
