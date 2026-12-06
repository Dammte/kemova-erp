"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, Phone } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { BackupReminder } from "@/components/backup/BackupReminder";
import { PickupReminders } from "@/components/notices/PickupReminders";
import { Button } from "@/components/ui";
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
  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <div>
          <h1 className={styles.title}>Hoy</h1>
          {data && <p className={styles.muted}>{longDate(data.date)}</p>}
        </div>
        {isPartner && stores.length > 1 && (
          <label className={styles.store}>
            Tienda
            <select value={storeId} onChange={(e) => setStoreId(e.target.value)}>
              <option value="">Todas</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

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
          <section className={styles.stats} aria-label="Cifras de hoy">
            <Stat
              label="Recibidas hoy"
              value={c.received}
              hint={versusLastWeek(c.received, c.receivedLastWeek, data.date)}
              href="/ordenes?tab=all"
            />
            <Stat
              label="En progreso"
              href="/ordenes?tab=en_progreso"
              value={c.inProgress}
              hint={c.inProgressUrgent ? `${c.inProgressUrgent} con prioridad alta o urgente` : "Ninguna urgente"}
            />
            <Stat
              label="Pendientes de piezas"
              href="/ordenes?tab=pendiente_piezas"
              value={c.waitingParts}
              hint={c.waitingPartsLate ? `${c.waitingPartsLate} con más de 7 días` : "Ninguna retrasada"}
              alert={c.waitingPartsLate > 0}
            />
            <Stat
              label="Listas para recoger"
              href="/ordenes?tab=finalizado"
              value={c.ready}
              hint={c.readyNotNotified ? `${c.readyNotNotified} sin aviso enviado` : "Todas avisadas"}
              alert={c.readyNotNotified > 0}
            />
            {/* Design R3: the day's takings are for the partner; a store sees what it is owed. */}
            {isPartner && (
              <Stat label="Cobrado hoy" value={formatEur(c.collectedToday)} hint="Cobros menos devoluciones" href="/dinero" />
            )}
            <Stat
              label="Pendiente de cobro"
              value={formatEur(c.pendingBalance)}
              hint="En órdenes abiertas y entregadas"
              href="/ordenes?vista=debt"
            />
          </section>

          {isPartner && <BackupReminder />}

          <PickupReminders />

          <div className={styles.cards}>
            {data.appointments && data.appointments.total > 0 && (
              <Card title="Citas de hoy y mañana" total={data.appointments.total} empty="" more="/ordenes?tab=pendiente_cliente">
                {data.appointments.rows.map((r) => (
                  <Row
                    key={r.id}
                    head={`${appointmentWhen(r.at, r.dayOffset)} · ${r.code} · ${r.clientName}${r.model ? ` · ${r.model}` : ""}`}
                    sub={r.note ?? (r.status === "pendiente_cliente" ? "Pendiente del cliente" : "Orden en marcha")}
                    late={r.dayOffset < 0}
                    action={
                      <Link href={order(r.id)} className={styles.action}>
                        Ver orden
                      </Link>
                    }
                  />
                ))}
              </Card>
            )}
            <Card
              title="Para avisar"
              total={data.toNotify.total}
              empty="Nada pendiente. Todas las órdenes finalizadas tienen aviso."
            >
              {data.toNotify.rows.map((r) => (
                <Row
                  key={r.id}
                  head={`${r.code} · ${r.clientName}${r.model ? ` · ${r.model}` : ""}`}
                  sub={`Finalizada ${ago(r.days)} · sin aviso`}
                  action={
                    <Link href={order(r.id)} className={styles.action}>
                      Avisar
                    </Link>
                  }
                />
              ))}
            </Card>
            <Card title="Esperando pieza > 7 días" total={data.lateParts.total} empty="Ninguna pieza retrasada.">
              {data.lateParts.rows.map((r) => (
                <Row
                  key={r.id}
                  head={`${r.code} · ${r.clientName}${r.model ? ` · ${r.model}` : ""}`}
                  sub={`${r.days} días esperando`}
                  late
                  action={
                    <Link href={order(r.id)} className={styles.action}>
                      Ver orden
                    </Link>
                  }
                />
              ))}
            </Card>
            <Card title="Sin recoger > 30 días" total={data.uncollected.total} empty="Ningún equipo lleva un mes sin recoger.">
              {data.uncollected.rows.map((r) => (
                <Row
                  key={r.id}
                  head={`${r.code} · ${r.clientName}${r.model ? ` · ${r.model}` : ""}`}
                  sub={[
                    `${r.days} días`,
                    Number(r.balance) > 0 ? `debe ${formatEur(r.balance)}` : "pagado",
                    r.notices ? `${r.notices} ${r.notices === 1 ? "aviso enviado" : "avisos enviados"}` : "sin avisos",
                  ].join(" · ")}
                  late
                  action={
                    r.phone ? (
                      <a href={`tel:${r.phone.replace(/\s/g, "")}`} className={styles.action}>
                        <Phone size={14} aria-hidden />
                        Llamar
                      </a>
                    ) : (
                      <Link href={order(r.id)} className={styles.action}>
                        Ver orden
                      </Link>
                    )
                  }
                />
              ))}
            </Card>
            {data.expiringQuotes.total > 0 && (
              <Card title="Presupuestos por caducar" total={data.expiringQuotes.total} empty="" more="/presupuestos">
                {data.expiringQuotes.rows.map((r) => (
                  <Row
                    key={r.id}
                    head={`${r.code} · ${r.clientName}`}
                    sub={expiresIn(r.daysLeft)}
                    late={r.daysLeft <= 1}
                    action={
                      <Link href={`/presupuestos?presupuesto=${r.id}`} className={styles.action}>
                        Ver presupuesto
                      </Link>
                    }
                  />
                ))}
              </Card>
            )}
            {isPartner && data.incoming && data.incoming.total > 0 && (
              <Card
                title="Por recibir de tiendas"
                total={data.incoming.total}
                empty=""
                more="/envios?estado=sent"
              >
                {data.incoming.rows.map((r) => (
                  <Row
                    key={r.id}
                    head={`${r.code} · ${r.fromStore} · ${r.devices} ${r.devices === 1 ? "equipo" : "equipos"}`}
                    sub={sentOn(r.sentAt)}
                    action={
                      <Link href={`/envios?envio=${r.id}`} className={styles.action}>
                        Recibir
                      </Link>
                    }
                  />
                ))}
              </Card>
            )}
            {data.supplierOrders && data.supplierOrders.total > 0 && (
              <Card
                title="Pedidos al proveedor por recibir"
                total={data.supplierOrders.total}
                empty=""
                more="/proveedores/pedidos?estado=PENDIENTE"
              >
                {data.supplierOrders.rows.map((r) => (
                  <Row
                    key={r.id}
                    head={[
                      r.reference,
                      r.supplier,
                      `${r.lines} ${r.lines === 1 ? "línea" : "líneas"}`,
                      r.amount ? formatEur(r.amount) : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    sub={r.supplierStatus ?? "Pendiente de revisar"}
                    action={
                      <Link href={`/proveedores/pedidos?pedido=${r.id}`} className={styles.action}>
                        Revisar y recibir
                      </Link>
                    }
                  />
                ))}
              </Card>
            )}
            {data.lowStock && (
              <Card title="Stock bajo" total={data.lowStock.total} empty="Todo por encima del mínimo." more="/inventario?bajo=1">
                {data.lowStock.rows.map((r) => (
                  <Row
                    key={r.id}
                    head={`${r.sku} · ${r.name}`}
                    sub={`Stock ${r.stock} · mín. ${r.minimalStock}`}
                    late={r.stock === 0}
                  />
                ))}
              </Card>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** A figure of the day; the whole tile opens the list behind it. */
function Stat({
  label,
  value,
  hint,
  alert,
  href,
}: {
  label: string;
  value: ReactNode;
  hint: string;
  alert?: boolean;
  href: string;
}) {
  return (
    <Link href={href} className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue}>{value}</span>
      <span className={alert ? styles.late : styles.muted}>{hint}</span>
    </Link>
  );
}

function Card({
  title,
  total,
  empty,
  more = "/ordenes",
  children,
}: {
  title: string;
  total: number;
  empty: string;
  more?: string;
  children: ReactNode;
}) {
  const id = `card-${title.replace(/\W+/g, "-")}`;
  return (
    <section className={styles.card} aria-labelledby={id}>
      <h2 id={id} className={styles.cardTitle}>
        {title}
        <span className={styles.count}>{total}</span>
        {total > 0 && (
          <Link href={more} className={styles.more}>
            Ver todo
          </Link>
        )}
      </h2>
      {total === 0 ? (
        <p className={styles.emptyLine}>
          <CheckCircle2 size={16} aria-hidden className={styles.ok} />
          {empty}
        </p>
      ) : (
        <ul className={styles.rows}>{children}</ul>
      )}
    </section>
  );
}

function Row({ head, sub, action, late }: { head: string; sub: string; action?: ReactNode; late?: boolean }) {
  return (
    <li className={styles.row}>
      <div className={styles.rowText}>
        <p>{head}</p>
        <p className={late ? styles.late : styles.muted}>{sub}</p>
      </div>
      {action}
    </li>
  );
}
