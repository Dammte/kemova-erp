"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Banknote, CalendarClock, FileText, MapPin, MessageCircle, Phone, Printer, Send, Tag, Undo2 } from "lucide-react";
import { Button } from "@/components/ui";
import { useAuth } from "@/components/auth/AuthProvider";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import {
  CONTACT_LABEL,
  DEVICE_TYPE_LABEL,
  LOCATION_LABEL,
  METHOD_LABEL,
  WORKSHOP_LABEL,
  appointmentFields,
  appointmentLabel,
  canQuote,
  canSetWorkshop,
  formatDateTime,
  shopDays,
  whatsappHref,
  type OrderDetail,
  type OrderNote,
  type OrderPayment,
  type WorkshopStatus,
} from "./orderDetail";
import { FAULT_LABEL } from "./orderListModel";
import { AppointmentFields } from "@/components/intake/AppointmentFields";
import { EMPTY_APPOINTMENT, appointmentIso, type AppointmentDraft } from "@/components/intake/intake";
import type { OrderNotice } from "@/components/notices/notices";
import { whatsappLink } from "@/components/quotes/quotes";
import { NoticeForm, useStatusMessage } from "./NoticeForm";
import { ChargeForm, type Charged } from "./ChargeForm";
import { RefundForm, refundable } from "./RefundForm";
import { OrderNotes } from "./OrderNotes";
import { B2bBlock } from "./B2bBlock";
import { CommissionBlock } from "./CommissionBlock";
import styles from "./OrderPanel.module.css";

/**
 * The blocks of an order, shared by the side panel and the full page
 * (design R3: «panel y ficha comparten cabecera y acciones»).
 */

export interface LoadedOrder {
  order: OrderDetail;
  payments: OrderPayment[];
  notes: OrderNote[];
  notices: OrderNotice[];
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await apiFetch(url, { signal });
  if (!res.ok) throw Object.assign(new Error(String(res.status)), { status: res.status });
  return (await res.json()) as T;
}

/** The order with its payments, notes and notices; `retry` reloads it. */
export function useOrder(id: string) {
  const [data, setData] = useState<LoadedOrder | null>(null);
  const [error, setError] = useState<"missing" | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const base = `${API_URL}/service-orders/${id}`;
    setError(null);
    Promise.all([
      getJson<OrderDetail>(base, controller.signal),
      getJson<OrderPayment[]>(`${base}/payments`, controller.signal),
      getJson<OrderNote[]>(`${base}/sticky-notes`, controller.signal),
      // The notices only add to the history: the order still opens without them.
      getJson<OrderNotice[]>(`${base}/notices`, controller.signal).catch(() => []),
    ])
      .then(([order, payments, notes, notices]) =>
        setData({ order, payments, notes, notices: Array.isArray(notices) ? notices : [] }),
      )
      .catch((e: { status?: number }) => {
        if (controller.signal.aborted) return;
        // Another store's order answers 404 too: the server never confirms it exists.
        setError(e.status === 404 ? "missing" : "failed");
      });
    return () => controller.abort();
  }, [id, attempt]);

  return { data, error, retry: () => setAttempt((n) => n + 1) };
}

/** Design R2 «Tiendas aliadas»: where a partner store's device is, apart from its status. */
export function LocationBadge({ order }: { order: OrderDetail }) {
  if (!order.location) return null;
  return (
    <span className={styles.location} aria-label={`Ubicación: ${LOCATION_LABEL[order.location]}`}>
      <MapPin size={12} aria-hidden />
      {LOCATION_LABEL[order.location]}
    </span>
  );
}

/**
 * The workshop's own status of a partner store's order. The workshop changes
 * it here; a store reads it. The order status, the store's, does not change.
 */
export function WorkshopBadge({ order, onChanged }: { order: OrderDetail; onChanged?: () => void }) {
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const editable = user?.role === "SUPER_ADMIN" && onChanged && canSetWorkshop(order.location);
  if (!editable) {
    if (!order.workshopStatus) return null;
    return (
      <span className={styles.location} aria-label={`Estado del taller: ${WORKSHOP_LABEL[order.workshopStatus]}`}>
        Taller: {WORKSHOP_LABEL[order.workshopStatus]}
      </span>
    );
  }
  const change = async (status: WorkshopStatus) => {
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${order.id}/workshop-status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) setProblem(await errorMessage(res, "No se ha podido cambiar el estado del taller."));
      else onChanged();
    } catch {
      setProblem("No se ha podido cambiar. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <span className={styles.location}>
      <label>
        Taller:{" "}
        <select
          className={styles.workshopSelect}
          aria-label="Estado del taller"
          value={order.workshopStatus ?? ""}
          disabled={saving}
          onChange={(e) => void change(e.target.value as WorkshopStatus)}
        >
          {!order.workshopStatus && <option value="">—</option>}
          {(Object.keys(WORKSHOP_LABEL) as WorkshopStatus[]).map((s) => (
            <option key={s} value={s}>
              {WORKSHOP_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      {problem && (
        <span role="alert" className={styles.error}>
          {problem}
        </span>
      )}
    </span>
  );
}

/**
 * A nearby partner store brings its devices by hand: the workshop marks one
 * received, and once done, handed back ready to deliver. No shipment needed.
 */
export function HandoverButton({ order, onChanged }: { order: OrderDetail; onChanged?: () => void }) {
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const closed = order.status === "cancelado" || order.status === "entregado";
  const to = order.location === "at_store" ? "workshop" : order.location === "at_workshop" ? "store" : null;
  if (user?.role !== "SUPER_ADMIN" || !onChanged || closed || !to) return null;
  const hand = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${order.id}/handover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to }),
      });
      if (!res.ok) setProblem(await errorMessage(res, "No se ha podido registrar la entrega."));
      else onChanged();
    } catch {
      setProblem("No se ha podido registrar. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <span className={styles.location}>
      <Button variant="secondary" size="sm" loading={saving} onClick={() => void hand()}>
        {to === "workshop" ? "Recibido en el taller" : "Devuelto a la tienda"}
      </Button>
      {problem && (
        <span role="alert" className={styles.error}>
          {problem}
        </span>
      )}
    </span>
  );
}

/** «3 días en taller · entrada 29/11/2026 09:57». */
export function headline(order: OrderDetail): string {
  const days = shopDays(order);
  const entry = `entrada ${formatDateTime(order.createdAt)}`;
  if (days === null) return entry;
  const what = order.status === "finalizado" ? "sin recoger" : "en taller";
  return `${days} ${days === 1 ? "día" : "días"} ${what} · ${entry}`;
}

/** An ISO time as the value of a datetime-local input, in this computer's time. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * The headline with its entry date, which the order's own store or the
 * administrator can move back to type in orders from earlier days.
 */
export function EntryDate({
  order,
  canEdit,
  onChanged,
}: {
  order: OrderDetail;
  canEdit: boolean;
  onChanged?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const open = () => {
    setValue(toLocalInput(order.createdAt));
    setProblem(null);
    setEditing(true);
  };
  const save = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${order.id}/received-at`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // The input is this computer's local time; the server gets UTC.
        body: JSON.stringify({ receivedAt: new Date(value).toISOString() }),
      });
      if (!res.ok) setProblem(await errorMessage(res, "No se ha podido cambiar la fecha."));
      else {
        setEditing(false);
        onChanged?.();
      }
    } catch {
      setProblem("No se ha podido cambiar. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };
  if (!editing) {
    return (
      <p className={styles.sub}>
        {headline(order)}
        {canEdit && onChanged && (
          <>
            {" "}
            <Button variant="ghost" size="sm" onClick={open}>
              Cambiar fecha
            </Button>
          </>
        )}
      </p>
    );
  }
  return (
    <div className={styles.sub}>
      <label>
        Fecha de entrada{" "}
        <input
          type="datetime-local"
          value={value}
          max={toLocalInput(new Date().toISOString())}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>{" "}
      <Button variant="primary" size="sm" loading={saving} disabledReason={value ? undefined : "Elige una fecha."} onClick={() => void save()}>
        Guardar
      </Button>{" "}
      <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
        Cancelar
      </Button>
      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * Daniel, 2026-12-18: the finish and delivery moments are the click's by
 * default, but can be corrected when the work was recorded later. The
 * workshop moves the finish date; the order's own store the delivery date.
 */
export function WorkDates({
  order,
  canEdit,
  onChanged,
}: {
  order: OrderDetail;
  canEdit: boolean;
  onChanged?: () => void;
}) {
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [finished, setFinished] = useState("");
  const [delivered, setDelivered] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!order.finishedAt) return null;
  const mayFinish = user?.role === "SUPER_ADMIN";
  const mayDeliver = Boolean(order.deliveredAt);
  const now = toLocalInput(new Date().toISOString());
  const open = () => {
    setFinished(toLocalInput(order.finishedAt!));
    setDelivered(order.deliveredAt ? toLocalInput(order.deliveredAt) : "");
    setProblem(null);
    setEditing(true);
  };
  const save = async () => {
    const body: { finishedAt?: string; deliveredAt?: string } = {};
    if (mayFinish && finished && toLocalInput(order.finishedAt!) !== finished) {
      body.finishedAt = new Date(finished).toISOString();
    }
    if (mayDeliver && delivered && toLocalInput(order.deliveredAt!) !== delivered) {
      body.deliveredAt = new Date(delivered).toISOString();
    }
    if (!body.finishedAt && !body.deliveredAt) {
      setEditing(false);
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${order.id}/work-dates`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) setProblem(await errorMessage(res, "No se han podido cambiar las fechas."));
      else {
        setEditing(false);
        onChanged?.();
      }
    } catch {
      setProblem("No se han podido cambiar. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };
  if (!editing) {
    return (
      <p className={styles.sub}>
        Finalizada {formatDateTime(order.finishedAt)}
        {order.deliveredAt && ` · Entregada ${formatDateTime(order.deliveredAt)}`}
        {canEdit && onChanged && (mayFinish || mayDeliver) && (
          <>
            {" "}
            <Button variant="ghost" size="sm" onClick={open}>
              Cambiar fechas
            </Button>
          </>
        )}
      </p>
    );
  }
  return (
    <div className={styles.sub}>
      {mayFinish && (
        <label>
          Fecha de fin{" "}
          <input type="datetime-local" value={finished} max={now} onChange={(e) => setFinished(e.target.value)} />
        </label>
      )}{" "}
      {mayDeliver && (
        <label>
          Fecha de entrega{" "}
          <input type="datetime-local" value={delivered} max={now} onChange={(e) => setDelivered(e.target.value)} />
        </label>
      )}{" "}
      <Button variant="primary" size="sm" loading={saving} onClick={() => void save()}>
        Guardar
      </Button>{" "}
      <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
        Cancelar
      </Button>
      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
    </div>
  );
}

export function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={styles.message} role="alert">
      <p className={styles.messageTitle}>{title}</p>
      <p>{children}</p>
    </div>
  );
}

export function Card({
  title,
  children,
  className,
  action,
}: {
  title: string;
  children: ReactNode;
  className?: string;
  /** A button beside the title, such as «Editar». */
  action?: ReactNode;
}) {
  return (
    <section className={`${styles.card} ${className ?? ""}`}>
      {action ? (
        <div className={styles.blockHead}>
          <h3 className={styles.cardTitle}>{title}</h3>
          {action}
        </div>
      ) : (
        <h3 className={styles.cardTitle}>{title}</h3>
      )}
      {children}
    </section>
  );
}

/** Printing and the quote: the first links under «⋯». */
export function MenuLinks({ order }: { order: OrderDetail }) {
  return (
    <>
      <Link href={`/ordenes/${order.id}/resguardo`} className={styles.menuItem}>
        <Printer size={14} aria-hidden />
        Imprimir resguardo
      </Link>
      <Link href={`/ordenes/${order.id}/resguardo?formato=etiqueta`} className={styles.menuItem}>
        <Tag size={14} aria-hidden />
        Imprimir etiqueta
      </Link>
      {order.quote ? (
        <Link href={`/presupuestos?presupuesto=${order.quote.id}`} className={styles.menuItem}>
          <FileText size={14} aria-hidden />
          Presupuesto {order.quote.code}
        </Link>
      ) : (
        canQuote(order) && (
          <Link href={`/presupuestos?presupuesto=nuevo&orden=${order.id}`} className={styles.menuItem}>
            <FileText size={14} aria-hidden />
            Hacer presupuesto
          </Link>
        )
      )}
    </>
  );
}

/**
 * WhatsApp with the text for the order's status already written (the same one
 * «Enviar aviso» suggests); the bare chat while the texts load or if they fail.
 * Nothing is noted on the order: that is what «Enviar aviso» is for.
 */
function StatusWhatsApp({ order, phone }: { order: OrderDetail; phone: string }) {
  const message = useStatusMessage(order);
  const href = (message && whatsappLink(phone, message)) || whatsappHref(phone);
  return (
    <a href={href} target="_blank" rel="noreferrer" className={`${styles.action} ${styles.whatsapp}`}>
      <MessageCircle size={14} aria-hidden />
      WhatsApp
    </a>
  );
}

export function ClientCard({
  order,
  children,
  action,
}: {
  order: OrderDetail;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const { client } = order;
  const name = [client.firstName, client.lastName].filter(Boolean).join(" ");
  return (
    <Card title="Cliente" action={action}>
      <p className={`${styles.strong} ${styles.clip}`} title={name}>
        {name}
      </p>
      {client.phoneNumber ? (
        <p>
          {client.phoneNumber}
          <span className={styles.muted}> · {CONTACT_LABEL[client.preferredContact]}</span>
        </p>
      ) : (
        <p className={styles.muted}>Sin teléfono</p>
      )}
      {(client.email || client.dni) && (
        <p className={`${styles.muted} ${styles.clip}`}>
          {[client.email, client.dni && `${client.dniType} ${client.dni}`].filter(Boolean).join(" · ")}
        </p>
      )}
      {client.phoneNumber && (
        <p className={styles.actions}>
          <a href={`tel:${client.phoneNumber.replace(/\s/g, "")}`} className={styles.action}>
            <Phone size={14} aria-hidden />
            Llamar
          </a>
          <StatusWhatsApp order={order} phone={client.phoneNumber} />
        </p>
      )}
      {children}
    </Card>
  );
}

export function DeviceCard({
  order,
  fullImei = false,
  action,
}: {
  order: OrderDetail;
  fullImei?: boolean;
  action?: ReactNode;
}) {
  const { device } = order;
  return (
    <Card title="Equipo" action={device ? action : undefined}>
      {device ? (
        <>
          <p className={styles.strong}>
            {[DEVICE_TYPE_LABEL[device.type] ?? device.type, `${device.brand} ${device.model}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {device.imei && (
            <p className={styles.mono} title={device.imei}>
              IMEI {fullImei ? device.imei : `…${device.imei.slice(-6)}`}
            </p>
          )}
          {device.unlockSecretType && (
            <div className={styles.unlock}>
              <span className={styles.muted}>
                {device.unlockSecretType === "PATTERN" ? "Patrón" : "Código"} · facilitado
              </span>
              <UnlockSecret deviceId={device.id} />
            </div>
          )}
        </>
      ) : (
        <p className={styles.muted}>Sin dispositivo.</p>
      )}
    </Card>
  );
}

export function MoneyTotals({ order }: { order: OrderDetail }) {
  return (
    <dl className={styles.totals}>
      <div>
        <dt>Total</dt>
        <dd>{formatEur(order.totalPrice)}</dd>
      </div>
      <div>
        <dt>Cobrado</dt>
        <dd>{formatEur(order.amountPaid)}</dd>
      </div>
      <div className={Number(order.balance ?? 0) > 0 ? styles.owed : ""}>
        <dt>Pendiente</dt>
        <dd>{formatEur(order.balance)}</dd>
      </div>
    </dl>
  );
}

/** The fault stands out: the technician reads it before anything. */
export function FaultBlock({ order, action }: { order: OrderDetail; action?: ReactNode }) {
  const faults = order.reportedFaults.map((f) => FAULT_LABEL[f] ?? f);
  const title = (
    <h3 className={styles.faultTitle}>
      <AlertTriangle size={14} aria-hidden />
      Avería declarada
    </h3>
  );
  return (
    <section className={styles.fault}>
      {action ? (
        <div className={styles.blockHead}>
          {title}
          {action}
        </div>
      ) : (
        title
      )}
      <p className={styles.faultText}>{faults.length ? faults.join(" · ") : "Sin indicar"}</p>
      {order.faultNotes && <p>«{order.faultNotes}»</p>}
      {(order.physicalCondition || order.accessories) && (
        <p className={styles.faultMeta}>
          {[
            order.physicalCondition && `Estado: ${order.physicalCondition}`,
            order.accessories && `Entrega: ${order.accessories}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {order.observations && <p className={styles.faultMeta}>Observaciones: {order.observations}</p>}
    </section>
  );
}

const OPEN_STATUSES = ["en_progreso", "pendiente_cliente", "pendiente_piezas"];

/**
 * Daniel, 2026-12-06: when the client is expected. Shown while the order is
 * open and has one, or waits on the client (to add one); the Panel lists the
 * day's appointments.
 */
export function AppointmentBlock({ order, onChanged }: { order: OrderDetail; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<AppointmentDraft>(EMPTY_APPOINTMENT);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const open = OPEN_STATUSES.includes(order.status);
  if (!open || (!order.appointmentAt && order.status !== "pendiente_cliente")) return null;

  const save = async (body: { appointmentAt: string | null; appointmentNote: string | null }) => {
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido guardar la cita."));
        return;
      }
      setEditing(false);
      onChanged();
    } catch {
      setProblem("No se ha podido guardar la cita. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };
  const at = appointmentIso(draft);
  const startEditing = () => {
    setDraft(appointmentFields(order.appointmentAt, order.appointmentNote));
    setProblem(null);
    setEditing(true);
  };

  return (
    <section className={styles.appointment} aria-label="Cita con el cliente">
      <div className={styles.blockHead}>
        <h3 className={styles.appointmentTitle}>
          <CalendarClock size={14} aria-hidden />
          Cita con el cliente
        </h3>
        {!editing && (
          <div className={styles.appointmentActions}>
            <Button size="sm" variant="ghost" onClick={startEditing}>
              {order.appointmentAt ? "Cambiar" : "Añadir cita"}
            </Button>
            {order.appointmentAt && (
              <Button
                size="sm"
                variant="ghost"
                loading={saving}
                onClick={() => void save({ appointmentAt: null, appointmentNote: null })}
              >
                Quitar
              </Button>
            )}
          </div>
        )}
      </div>
      {editing ? (
        <>
          <AppointmentFields value={draft} onChange={setDraft} />
          <div className={styles.appointmentActions}>
            <Button
              size="sm"
              variant="primary"
              loading={saving}
              disabledReason={at ? undefined : "Indica el día"}
              onClick={() => void save({ appointmentAt: at, appointmentNote: draft.note.trim() || null })}
            >
              Guardar cita
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              No cambiar
            </Button>
          </div>
        </>
      ) : order.appointmentAt ? (
        <>
          <p className={styles.appointmentWhen}>{appointmentLabel(order.appointmentAt)}</p>
          {order.appointmentNote && <p>{order.appointmentNote}</p>}
        </>
      ) : (
        <p className={styles.faultMeta}>Sin cita. Si el cliente dice cuándo viene, apúntalo y sale en el Panel ese día.</p>
      )}
      {problem && (
        <span role="alert" className={styles.error}>
          {problem}
        </span>
      )}
    </section>
  );
}

/** An important note must not hide behind a tab or below the fold. */
export function FlaggedNotes({ notes }: { notes: OrderNote[] }) {
  const flagged = notes.filter((n) => n.type !== "normal");
  if (!flagged.length) return null;
  return (
    <ul className={styles.flagged} aria-label="Notas importantes">
      {flagged.map((n) => (
        <li key={n.id} className={n.type === "urgent" ? styles.urgent : undefined}>
          {n.content}
        </li>
      ))}
    </ul>
  );
}

/** Services and parts with the total, the cancel reason and the work done. */
export function WorkBlock({ order }: { order: OrderDetail }) {
  return (
    <>
      {order.cancelReason && order.status === "cancelado" && (
        <p className={styles.cancelReason}>
          <span className={styles.muted}>Motivo de cancelación · </span>
          {order.cancelReason}
        </p>
      )}
      {order.lines.length === 0 ? (
        <p className={styles.muted}>Sin servicios todavía.</p>
      ) : (
        <ul className={`${styles.lines} ${styles.box}`} aria-label="Servicios y piezas">
          {order.lines.map((l) => (
            <li key={l.id}>
              <span>
                {l.description}
                {l.quantity > 1 && <span className={styles.muted}> × {l.quantity}</span>}
              </span>
              <span className={styles.amount}>{formatEur(Number(l.unitPrice) * l.quantity)}</span>
            </li>
          ))}
          <li className={styles.lineTotal}>
            <span>Total</span>
            <span className={styles.amount}>{formatEur(order.totalPrice)}</span>
          </li>
        </ul>
      )}
      {order.workDone ? (
        <div className={styles.work}>
          <h4 className={styles.subTitle}>Trabajo realizado</h4>
          <p>{order.workDone}</p>
        </div>
      ) : (
        order.status !== "cancelado" &&
        !order.finishedAt && (
          <p className={styles.muted}>Sin trabajo realizado todavía · opcional, se escribe al finalizar.</p>
        )
      )}
    </>
  );
}

export type MoneyStep = "idle" | "charge" | "refund";

/** The charges and refunds, with the forms to add one. */
export function PaymentsBlock({
  order,
  payments,
  money,
  onMoney,
  onChanged,
  onCharged,
  onChangePrice,
}: {
  order: OrderDetail;
  payments: OrderPayment[];
  money: MoneyStep;
  onMoney: (step: MoneyStep) => void;
  onChanged: () => void;
  /** A charge was saved; the payment dialog shows it instead of closing the form. */
  onCharged?: (charged: Charged) => void;
  /** Opens the lines in place; without it, the charge form links to the order's page. */
  onChangePrice?: (() => void) | null;
}) {
  const { user } = useAuth();
  const pending = Number(order.balance ?? 0);
  // Another store's order: its payments are that store's to record.
  const foreign = user?.role === "STORE_ADMIN" && !!order.storeId && order.storeId !== user.storeId;
  const signed = (p: OrderPayment) => (p.kind === "refund" ? -1 : 1) * Number(p.amount);
  return (
    <>
      {payments.length === 0 ? (
        <p className={styles.muted}>Sin cobros todavía.</p>
      ) : (
        <ul className={styles.payments}>
          {payments.map((p) => (
            <li key={p.id}>
              <span>
                {formatDateTime(p.createdAt)}
                <span className={styles.muted}>
                  {" · "}
                  {p.kind === "refund" ? "Devolución · " : ""}
                  {METHOD_LABEL[p.method]}
                  {p.createdBy ? ` · ${p.createdBy.fullName}` : ""}
                  {p.note ? ` · ${p.note}` : ""}
                </span>
              </span>
              <span className={`${styles.amount} ${signed(p) < 0 ? styles.negative : ""}`}>
                {formatEur(signed(p))}
              </span>
            </li>
          ))}
        </ul>
      )}
      {money === "charge" ? (
        <ChargeForm
          orderId={order.id}
          pending={pending}
          onChangePrice={onChangePrice}
          onCancel={() => onMoney("idle")}
          onDone={(charged) => {
            onMoney("idle");
            onChanged();
            onCharged?.(charged);
          }}
        />
      ) : money === "refund" ? (
        <RefundForm
          orderId={order.id}
          payments={payments}
          pending={pending}
          partner={user?.role === "SUPER_ADMIN"}
          onCancel={() => onMoney("idle")}
          onDone={onChanged}
        />
      ) : foreign ? null : (
        <p className={styles.actions}>
          {order.status !== "cancelado" && (
            <Button
              icon={<Banknote size={16} aria-hidden />}
              onClick={() => onMoney("charge")}
              disabledReason={pending > 0 ? undefined : "Esta orden ya está pagada."}
            >
              Registrar cobro
            </Button>
          )}
          {/* Design R2: with nothing charged, the action is not offered. */}
          {refundable(payments).length > 0 && (
            <Button variant="ghost" icon={<Undo2 size={16} aria-hidden />} onClick={() => onMoney("refund")}>
              Devolver cobro…
            </Button>
          )}
        </p>
      )}
      <CommissionBlock order={order} onChanged={onChanged} />
      <B2bBlock order={order} onChanged={onChanged} />
    </>
  );
}

/** The notices to the client and the internal notes. */
export function NotesBlock({
  order,
  notes,
  noticing,
  onNoticing,
  onChanged,
  readOnly = false,
}: {
  order: OrderDetail;
  notes: OrderNote[];
  /** An order another store only lets this one see: nothing to send or add. */
  readOnly?: boolean;
  noticing: boolean;
  onNoticing: (open: boolean) => void;
  onChanged: () => void;
}) {
  const [sent, setSent] = useState<string | null>(null);
  const { client } = order;
  return (
    <>
      <h4 className={styles.subTitle}>Avisos al cliente</h4>
      {sent && <p role="status">{sent}</p>}
      {readOnly ? null : client.phoneNumber && noticing ? (
        <NoticeForm
          order={order}
          phone={client.phoneNumber}
          onCancel={() => onNoticing(false)}
          onDone={(message) => {
            onNoticing(false);
            setSent(message);
            onChanged();
          }}
        />
      ) : (
        <p className={styles.actions}>
          <Button
            size="sm"
            icon={<Send size={14} aria-hidden />}
            disabledReason={client.phoneNumber ? undefined : "El cliente no tiene teléfono"}
            onClick={() => {
              setSent(null);
              onNoticing(true);
            }}
          >
            Enviar aviso
          </Button>
          {!client.phoneNumber && (
            <Link href={`/clientes?cliente=${client.id}`} className={styles.action}>
              Añadir
            </Link>
          )}
        </p>
      )}
      <h4 className={styles.subTitle}>Notas internas</h4>
      <OrderNotes orderId={order.id} initial={notes} readOnly={readOnly} />
    </>
  );
}

export type HistoryKind = "estado" | "cobro" | "aviso" | "edicion";

export interface HistoryEntry {
  id: string;
  kind: HistoryKind;
  text: string;
  at: string;
  by?: string;
  body?: string;
}

const EDIT_ACTIONS = new Set(["updated", "piezas_usadas", "pieza_recibida"]);

/** The order's history with the notices and, when given, the payments; newest first. */
export function historyEntries(order: OrderDetail, notices: OrderNotice[], payments: OrderPayment[] = []): HistoryEntry[] {
  return [
    ...order.serviceHistory.map((h) => ({
      id: h.id,
      kind: (EDIT_ACTIONS.has(h.action) ? "edicion" : "estado") as HistoryKind,
      text: h.description || h.action,
      at: h.performedAt,
    })),
    ...notices.map((n) => ({
      id: `notice-${n.id}`,
      kind: "aviso" as const,
      text: `Aviso «${n.name}» por WhatsApp`,
      at: n.sentAt,
      by: n.sentBy?.fullName,
      body: n.body,
    })),
    ...payments.map((p) => ({
      id: `payment-${p.id}`,
      kind: "cobro" as const,
      text: `${p.kind === "refund" ? "Devolución" : "Cobro"} ${formatEur(Number(p.amount))} · ${METHOD_LABEL[p.method]}${p.note ? ` · ${p.note}` : ""}`,
      at: p.createdAt,
      by: p.createdBy?.fullName,
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function HistoryList({ entries }: { entries: HistoryEntry[] }) {
  if (!entries.length) return <p className={styles.muted}>Nada en el historial con este filtro.</p>;
  return (
    <ol className={styles.history}>
      {entries.map((h) => (
        <li key={h.id}>
          <p>{h.text}</p>
          <p className={styles.muted}>{[h.by, formatDateTime(h.at)].filter(Boolean).join(" · ")}</p>
          {h.body && (
            <details>
              <summary className={styles.muted}>Ver texto</summary>
              <p className={styles.sentText}>{h.body}</p>
            </details>
          )}
        </li>
      ))}
    </ol>
  );
}

/**
 * The unlock code or pattern, shown as soon as the order opens (Daniel,
 * 2026-12-01: whoever is signed in may see it). It stays encrypted at rest.
 */
export function UnlockSecret({ deviceId }: { deviceId: string }) {
  const [value, setValue] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setValue(null);
    setProblem(null);
    apiFetch(`${API_URL}/devices/${deviceId}/unlock-secret`)
      .then(async (res) => {
        if (!live) return;
        if (!res.ok) setProblem(await errorMessage(res, "No se ha podido cargar el código."));
        else setValue(((await res.json()) as { value: string }).value);
      })
      .catch(() => live && setProblem("Comprueba la conexión."));
    return () => {
      live = false;
    };
  }, [deviceId]);

  return (
    <span className={styles.secret}>
      <span className={styles.mono}>{value ?? (problem ? "—" : "…")}</span>
      {problem && <span className={styles.hint}>{problem}</span>}
    </span>
  );
}
