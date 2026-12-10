"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, ChevronRight, Phone, Plus } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { BackupReminder } from "@/components/backup/BackupReminder";
import { PickupReminders } from "@/components/notices/PickupReminders";
import { whatsappHref } from "@/components/orders/orderDetail";
import { Button, KpiGrid, KpiTile, Page, PageHeader, Select } from "@/components/ui";
import { API_URL, apiFetch } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { ago, appointmentWhen, expiresIn, longDate, sentOn, versusLastWeek, type TodaySummary } from "./today";
import styles from "./Today.module.css";

interface StoreOption {
  id: string;
  name: string;
  isActive?: boolean;
}

const order = (id: string) => `/ordenes?orden=${id}`;

/**
 * Design 3.1 «Hoy»: what needs doing today, read in ten seconds. Each figure
 * leads to its list; each row is dealt with from here. No VAT or invoicing.
 */
export function TodayPage() {
  const { user } = useAuth();
  const isPartner = user?.role === "SUPER_ADMIN";
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [storeId, setStoreId] = useState("");
  const [data, setData] = useState<TodaySummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isPartner) return;
    apiFetch(`${API_URL}/stores`)
      .then(async (res) => (res.ok ? ((await res.json()) as StoreOption[]) : []))
      .then((list) => setStores(list.filter((s) => s.isActive !== false)))
      .catch(() => undefined);
  }, [isPartner]);

  useEffect(() => {
    let live = true;
    setFailed(false);
    apiFetch(`${API_URL}/today${storeId ? `?storeId=${storeId}` : ""}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        if (live) setData((await res.json()) as TodaySummary);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [storeId, attempt]);

  const c = data?.counts;
  const storeName = stores.find((s) => s.id === storeId)?.name ?? "Todas las tiendas";
  const showStores = isPartner && stores.length > 1;
  // A store's note marked read leaves its card at once; the next load confirms it.
  const reviewed = (id: number) =>
    setData((d) =>
      d?.storeNotes
        ? {
            ...d,
            storeNotes: { total: d.storeNotes.total - 1, rows: d.storeNotes.rows.filter((r) => r.id !== id) },
          }
        : d,
    );
  const cards = data ? todayCards(data, isPartner, reviewed) : [];
  return (
    <Page label="Hoy">
      <PageHeader
        title="Hoy"
        meta={data ? `${longDate(data.date)}${showStores ? ` · ${storeName}` : ""}` : undefined}
        controls={
          showStores && (
            <Select
              label="Tienda"
              hideLabel
              className={styles.store}
              options={[
                { value: "", label: "Todas las tiendas" },
                ...stores.map((s) => ({ value: s.id, label: s.name })),
              ]}
              value={storeId}
              onChange={setStoreId}
            />
          )
        }
        primary={
          <Link href="/ordenes/nueva" className={styles.primaryLink}>
            <Plus size={16} aria-hidden />
            Nueva orden
          </Link>
        }
      />

      {failed && (
        <div role="alert" className={styles.error}>
          No se ha podido cargar el panel.{" "}
          <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>
            Reintentar
          </Button>
        </div>
      )}
      {!data && !failed && <p className={styles.muted}>Cargando…</p>}

      {data && c && (
        <>
          <KpiGrid label="Cifras de hoy">
            <KpiTile
              label="Recibidas hoy"
              value={c.received}
              sub={versusLastWeek(c.received, c.receivedLastWeek, data.date)}
              href="/ordenes?tab=all"
            />
            <KpiTile
              label="En progreso"
              href="/ordenes?tab=en_progreso"
              value={c.inProgress}
              sub={c.inProgressUrgent ? `${c.inProgressUrgent} con prioridad alta o urgente` : "Ninguna urgente"}
            />
            <KpiTile
              label="Pendientes de piezas"
              href="/ordenes?tab=pendiente_piezas"
              value={c.waitingParts}
              sub={c.waitingPartsLate ? `${c.waitingPartsLate} con más de 7 días` : "Ninguna retrasada"}
              alert={c.waitingPartsLate > 0}
            />
            <KpiTile
              label="Listas para recoger"
              href="/ordenes?tab=finalizado"
              value={c.ready}
              sub={c.readyNotNotified ? `${c.readyNotNotified} sin aviso enviado` : "Todas avisadas"}
              alert={c.readyNotNotified > 0}
            />
            {/* Design R3: the day's takings are for the partner; a store sees what it is owed. */}
            {isPartner && (
              <KpiTile
                label="Cobrado hoy"
                value={formatEur(c.collectedToday)}
                sub="Cobros menos devoluciones"
                href="/dinero"
              />
            )}
            <KpiTile
              label="Pendiente de cobro"
              value={formatEur(c.pendingBalance)}
              sub="En órdenes abiertas y entregadas"
              href="/ordenes?vista=debt"
            />
          </KpiGrid>

          {isPartner && <BackupReminder />}

          <PickupReminders />

          {cards.length === 0 ? (
            <p className={styles.allDone}>
              <CheckCircle2 size={18} aria-hidden className={styles.ok} />
              Todo al día. No hay nada pendiente para hoy.
            </p>
          ) : (
            <div className={styles.cards}>
              {cards.map((card) => (
                <Card key={card.title} {...card} />
              ))}
            </div>
          )}
        </>
      )}
    </Page>
  );
}

interface RowData {
  key: string;
  /** Line 1, in bold: when it happens or how long it has been. */
  when: string;
  code: string;
  /** Line 2: who and what, never cut. */
  who: string;
  /** Line 3, optional, in grey. */
  note?: string | null;
  /** The whole row leads here. */
  href?: string;
  action?: ReactNode;
  late?: boolean;
}

interface CardData {
  title: string;
  total: number;
  rows: RowData[];
  more?: { label: string; href: string };
  /** Only the partner sees it: «solo tú». */
  ownerOnly?: boolean;
}

const who = (clientName: string, model: string | null, ...more: string[]) =>
  [clientName, model, ...more].filter(Boolean).join(" · ");

const orderLink = (id: string, label: string) => (
  <Link href={order(id)} className={styles.action}>
    {label}
  </Link>
);

/**
 * Design R5 5.6: the cards in the order the day is dealt with. Empty ones are
 * left out, so the grid only shows what needs doing.
 */
function todayCards(
  data: TodaySummary,
  isPartner: boolean,
  onReviewed: (id: number) => void = () => {},
): CardData[] {
  const cards: CardData[] = [];
  // Daniel, 2026-12-10: a store's note asking for attention must not go unnoticed.
  if (data.storeNotes) {
    cards.push({
      title: "Notas de tiendas por leer",
      total: data.storeNotes.total,
      ownerOnly: true,
      rows: data.storeNotes.rows.map((r) => ({
        key: `note-${r.id}`,
        when: `${r.type === "urgent" ? "Urgente" : "Importante"} · ${ago(daysSince(r.createdAt))}`,
        code: r.code,
        who: [r.store, r.author].filter(Boolean).join(" · "),
        note: r.content,
        href: order(r.orderId),
        late: r.type === "urgent",
        action: <MarkRead orderId={r.orderId} noteId={r.id} onDone={() => onReviewed(r.id)} />,
      })),
    });
  }
  const appointments = data.appointments;
  if (appointments) {
    cards.push({
      title: "Citas de hoy y mañana",
      total: appointments.total,
      more: { label: "Ver todas las citas", href: "/ordenes?tab=pendiente_cliente" },
      rows: appointments.rows.map((r) => {
        const late = r.dayOffset < 0;
        return {
          key: r.id,
          when: appointmentWhen(r.at, r.dayOffset),
          code: r.code,
          who: who(r.clientName, r.model),
          note: r.note,
          href: order(r.id),
          late,
          // A missed appointment is chased on WhatsApp; the others open the order.
          action:
            late && r.phone ? (
              <a href={whatsappHref(r.phone)} target="_blank" rel="noreferrer" className={styles.action}>
                Avisar
              </a>
            ) : (
              orderLink(r.id, "Ver orden")
            ),
        };
      }),
    });
  }
  cards.push(
    {
      title: "Para avisar",
      total: data.toNotify.total,
      more: { label: `Ver las ${data.toNotify.total} en Órdenes`, href: "/ordenes?tab=finalizado" },
      rows: data.toNotify.rows.map((r) => ({
        key: r.id,
        when: `Finalizada ${ago(r.days)}`,
        code: r.code,
        who: who(r.clientName, r.model),
        note: "Sin aviso enviado",
        href: order(r.id),
        action: orderLink(r.id, "Avisar"),
      })),
    },
    {
      title: "Sin recoger > 30 días",
      total: data.uncollected.total,
      more: { label: `Ver las ${data.uncollected.total} en Órdenes`, href: "/ordenes?tab=finalizado" },
      rows: data.uncollected.rows.map((r) => ({
        key: r.id,
        when: `${r.days} días`,
        code: r.code,
        who: who(r.clientName, r.model, Number(r.balance) > 0 ? `debe ${formatEur(r.balance)}` : "pagado"),
        note: r.notices ? `${r.notices} ${r.notices === 1 ? "aviso enviado" : "avisos enviados"}` : "Sin avisos",
        href: order(r.id),
        late: true,
        action: r.phone ? (
          <a href={`tel:${r.phone.replace(/\s/g, "")}`} className={styles.action}>
            <Phone size={14} aria-hidden />
            Llamar
          </a>
        ) : (
          orderLink(r.id, "Ver orden")
        ),
      })),
    },
    {
      title: "Esperando pieza > 7 días",
      total: data.lateParts.total,
      more: { label: "Ver en Órdenes", href: "/ordenes?tab=pendiente_piezas" },
      rows: data.lateParts.rows.map((r) => ({
        key: r.id,
        when: `${r.days} días esperando`,
        code: r.code,
        who: who(r.clientName, r.model),
        href: order(r.id),
        late: true,
        action: orderLink(r.id, "Ver orden"),
      })),
    },
    {
      title: "Presupuestos por caducar",
      total: data.expiringQuotes.total,
      more: { label: "Ver presupuestos", href: "/presupuestos" },
      rows: data.expiringQuotes.rows.map((r) => ({
        key: r.id,
        when: expiresIn(r.daysLeft),
        code: r.code,
        who: r.clientName,
        href: `/presupuestos?presupuesto=${r.id}`,
        late: r.daysLeft <= 1,
        action: (
          <Link href={`/presupuestos?presupuesto=${r.id}`} className={styles.action}>
            Ver presupuesto
          </Link>
        ),
      })),
    },
  );
  // Envíos is hidden from the stores for now (Daniel, 2026-12-03).
  if (isPartner && data.incoming) {
    cards.push({
      title: "Por recibir de tiendas",
      total: data.incoming.total,
      ownerOnly: true,
      more: { label: "Ver envíos", href: "/envios?estado=sent" },
      rows: data.incoming.rows.map((r) => ({
        key: r.id,
        when: sentOn(r.sentAt),
        code: r.code,
        who: `${r.fromStore} · ${r.devices} ${r.devices === 1 ? "equipo" : "equipos"}`,
        href: `/envios?envio=${r.id}`,
        action: (
          <Link href={`/envios?envio=${r.id}`} className={styles.action}>
            Recibir
          </Link>
        ),
      })),
    });
  }
  if (data.supplierOrders) {
    cards.push({
      title: "Pedidos al proveedor por recibir",
      total: data.supplierOrders.total,
      ownerOnly: true,
      more: { label: "Ver pedidos", href: "/proveedores/pedidos?estado=PENDIENTE" },
      rows: data.supplierOrders.rows.map((r) => ({
        key: r.id,
        when: r.supplierStatus ?? "Pendiente de revisar",
        code: r.reference,
        who: [r.supplier, `${r.lines} ${r.lines === 1 ? "línea" : "líneas"}`, r.amount ? formatEur(r.amount) : ""]
          .filter(Boolean)
          .join(" · "),
        href: `/proveedores/pedidos?pedido=${r.id}`,
        action: (
          <Link href={`/proveedores/pedidos?pedido=${r.id}`} className={styles.action}>
            Revisar y recibir
          </Link>
        ),
      })),
    });
  }
  if (data.lowStock) {
    cards.push({
      title: "Stock bajo",
      total: data.lowStock.total,
      ownerOnly: true,
      more: { label: "Ver en Inventario", href: "/inventario?bajo=1" },
      rows: data.lowStock.rows.map((r) => ({
        key: r.id,
        when: r.stock <= 0 ? "Agotado" : `Quedan ${r.stock}`,
        code: r.sku,
        who: `${r.name} · mínimo ${r.minimalStock}`,
        late: r.stock <= 0,
      })),
    });
  }
  return cards.filter((card) => card.total > 0);
}

/** Whole days since a moment, for «hoy», «ayer», «hace 3 días». */
const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));

/** Marks a store's note as read, so it leaves «Hoy». */
function MarkRead({ orderId, noteId, onDone }: { orderId: string; noteId: number; onDone: () => void }) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const read = async () => {
    setSaving(true);
    setFailed(false);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${orderId}/sticky-notes/${noteId}/review`, {
        method: "POST",
      });
      if (!res.ok) throw new Error(String(res.status));
      onDone();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Button size="sm" variant="secondary" loading={saving} loadingText="Guardando…" onClick={read}>
      {failed ? "Reintentar" : "Leída"}
    </Button>
  );
}

function Card({ title, total, rows, more, ownerOnly }: CardData) {
  const id = `card-${title.replace(/\W+/g, "-")}`;
  return (
    <section className={styles.card} aria-labelledby={id}>
      <div className={styles.cardHead}>
        <h2 id={id} className={styles.cardTitle}>
          {title}
        </h2>
        <span className={styles.count}>{total}</span>
        {ownerOnly && <span className={styles.owner}>solo tú</span>}
      </div>
      <ul className={styles.rows}>
        {rows.map(({ key, ...row }) => (
          <Row key={key} {...row} />
        ))}
      </ul>
      {more && (
        <Link href={more.href} className={styles.more}>
          {more.label}
          <ChevronRight size={14} aria-hidden />
        </Link>
      )}
    </section>
  );
}

/** Design R5 5.6 «Fila de cita», for every card: two or three lines, never cut with «…». */
function Row({ when, code, who: line2, note, href, action, late }: Omit<RowData, "key">) {
  return (
    <li className={late ? `${styles.row} ${styles.rowLate}` : styles.row}>
      <p className={styles.when}>
        <strong>{when}</strong>
        {" · "}
        {href ? (
          <Link href={href} className={styles.rowLink}>
            {code}
          </Link>
        ) : (
          code
        )}
      </p>
      {action && <div className={styles.rowAction}>{action}</div>}
      <p className={styles.who}>{line2}</p>
      {note && <p className={styles.note}>{note}</p>}
    </li>
  );
}
