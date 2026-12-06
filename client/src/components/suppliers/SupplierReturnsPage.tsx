"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Trash2, X } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { formatDay } from "@/components/stores/stores";
import { shortDate } from "./orders";
import {
  REASONS,
  REASON_LABEL,
  RETURN_STATUSES,
  STATUS_LABEL,
  differenceText,
  shortLines,
  unitsAndValue,
  type ReturnDetail,
  type ReturnLine,
  type ReturnList,
  type ReturnStatus,
} from "./returns";
import type { SupplierData } from "./suppliers";
import stores from "../stores/Stores.module.css";
import own from "./Suppliers.module.css";
import { SuppliersTabs } from "./SuppliersTabs";

const styles = { ...stores, ...own };
const JSON_HEADERS = { "Content-Type": "application/json" };

/** Administrator only, like the rest of Proveedores. */
export function SupplierReturnsPage() {
  const { user } = useAuth();
  if (user && user.role !== "SUPER_ADMIN") {
    return (
      <div className={styles.page}>
        <div className={styles.empty}>
          <p>
            <strong>Sin permiso.</strong> Las devoluciones a proveedores las gestiona el administrador.
          </p>
          <Link href="/panel" className={styles.link}>
            Volver al Panel
          </Link>
        </div>
      </div>
    );
  }
  return <Returns />;
}

/**
 * Daniel, 2026-12-06: the parts sent back to each supplier. A draft collects
 * them; «Cerrar y enviar» takes them out of stock; the credit note closes it
 * and shows what is missing, so a loss does not go unnoticed.
 */
function Returns() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const supplierId = params.get("proveedor") ?? "";
  const status = (params.get("estado") ?? "") as ReturnStatus | "";
  const open = params.get("devolucion");

  const [suppliers, setSuppliers] = useState<SupplierData[] | null>(null);
  const [data, setData] = useState<ReturnList | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [newFor, setNewFor] = useState("");
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const go = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(changes)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      const s = next.toString();
      router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  useEffect(() => {
    apiFetch(`${API_URL}/suppliers`)
      .then(async (res) => (res.ok ? setSuppliers((await res.json()) as SupplierData[]) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    let live = true;
    const query = new URLSearchParams();
    if (supplierId) query.set("supplierId", supplierId);
    if (status) query.set("status", status);
    setFailed(false);
    apiFetch(`${API_URL}/supplier-returns${query.toString() ? `?${query}` : ""}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const next = (await res.json()) as ReturnList;
        if (live) setData(next);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [supplierId, status, reload]);

  const active = suppliers?.filter((s) => s.active) ?? [];
  // One supplier is the usual case: no need to choose it.
  const chosen = newFor || (active.length === 1 ? active[0].id : "");
  const create = async () => {
    setCreating(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/supplier-returns`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ supplierId: chosen }),
      });
      if (!res.ok) return setProblem(await errorMessage(res, "No se ha podido abrir la devolución."));
      const created = (await res.json()) as ReturnDetail;
      setReload((r) => r + 1);
      go({ devolucion: created.id });
    } catch {
      setProblem("No se ha podido abrir la devolución. Comprueba la conexión a internet.");
    } finally {
      setCreating(false);
    }
  };

  const pending = data?.balances.reduce((n, b) => n + b.pendingReturns, 0);
  const balances = data?.balances.filter((b) => b.pendingReturns > 0 || Number(b.lost) > 0) ?? [];

  return (
    <div className={styles.page}>
      <section className={styles.listPane} aria-label="Devoluciones">
        <div className={styles.top}>
          <h1 className={styles.title}>Proveedores</h1>
        </div>
        <SuppliersTabs current="devoluciones" returns={pending} suppliers={suppliers?.length} />
        <p className={styles.muted}>
          Las piezas que devuelves al proveedor. Ve añadiéndolas a un borrador; al cerrarla salen del inventario, y cuando
          llegue el abono lo apuntas para ver si cuadra.
        </p>

        <div className={styles.syncRow}>
          {active.length > 1 && (
            <label className={styles.select}>
              <span>Proveedor</span>
              <select value={newFor} onChange={(e) => setNewFor(e.target.value)}>
                <option value="">Elige…</option>
                {active.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button
            size="sm"
            variant="primary"
            loading={creating}
            disabledReason={
              suppliers === null
                ? "Cargando proveedores…"
                : active.length === 0
                  ? "Primero da de alta el proveedor en «Proveedores»"
                  : chosen
                    ? undefined
                    : "Elige el proveedor"
            }
            onClick={() => void create()}
          >
            Nueva devolución
          </Button>
        </div>
        {problem && (
          <p className={styles.error} role="alert">
            {problem}
          </p>
        )}

        {balances.length > 0 && (
          <ul className={styles.list} aria-label="Lo que deben los proveedores">
            {balances.map((b) => (
              <li key={b.supplierId} className={styles.sub}>
                <strong>{b.supplier}</strong>
                {b.pendingReturns > 0 &&
                  ` · pendiente de abonar ${formatEur(b.pending)} (${b.pendingReturns} ${b.pendingReturns === 1 ? "devolución" : "devoluciones"})`}
                {b.overdueReturns > 0 && <span className={styles.warn}> {b.overdueReturns} sin abono hace más de 30 días</span>}
                {Number(b.lost) > 0 && <span className={styles.warn}> Perdido: {formatEur(b.lost)}</span>}
              </li>
            ))}
          </ul>
        )}

        <div className={styles.filters}>
          {suppliers && suppliers.length > 1 && (
            <label className={styles.select}>
              <span>Ver</span>
              <select
                aria-label="Filtrar por proveedor"
                value={supplierId}
                onChange={(e) => go({ proveedor: e.target.value || null, devolucion: null })}
              >
                <option value="">Todos</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className={styles.chips} role="group" aria-label="Estado">
            <button type="button" aria-pressed={!status} onClick={() => go({ estado: null, devolucion: null })}>
              Todas
            </button>
            {RETURN_STATUSES.map((s) => (
              <button key={s} type="button" aria-pressed={status === s} onClick={() => go({ estado: s, devolucion: null })}>
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        </div>

        {failed ? (
          <p className={styles.error} role="alert">
            No se han podido cargar las devoluciones.{" "}
            <button type="button" className={styles.linkButton} onClick={() => setReload((r) => r + 1)}>
              Reintentar
            </button>
          </p>
        ) : data === null ? (
          <p className={styles.muted}>Cargando devoluciones…</p>
        ) : data.items.length === 0 ? (
          <p className={styles.muted}>
            {status || supplierId ? "Ninguna devolución con este filtro." : "Todavía no hay devoluciones."}
          </p>
        ) : (
          <ul className={styles.list}>
            {data.items.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className={styles.item}
                  aria-current={r.id === open ? "true" : undefined}
                  onClick={() => go({ devolucion: r.id })}
                >
                  <span className={styles.itemHead}>
                    <span className={styles.itemName}>{r.code}</span>
                    <StatusBadge status={r.status} overdue={r.overdue} />
                  </span>
                  <span className={styles.sub}>
                    {[
                      r.supplier,
                      unitsAndValue(r),
                      r.sentAt ? `enviada el ${formatDay(r.sentAt)}` : `creada el ${formatDay(r.createdAt)}`,
                      differenceText(r.difference),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {open && (
        <ReturnCard
          key={open}
          id={open}
          onClose={() => go({ devolucion: null })}
          onChanged={() => setReload((r) => r + 1)}
          onDeleted={() => {
            setReload((r) => r + 1);
            go({ devolucion: null });
          }}
        />
      )}
    </div>
  );
}

function StatusBadge({ status, overdue }: { status: ReturnStatus; overdue?: boolean }) {
  if (overdue) return <span className={styles.warn}>Sin abono +30 días</span>;
  const tone = status === "sent" ? styles.warn : status === "credited" ? styles.ok : styles.off;
  return <span className={tone}>{STATUS_LABEL[status]}</span>;
}

interface CardProps {
  id: string;
  onClose: () => void;
  onChanged: () => void;
  onDeleted: () => void;
}

/** One return: its parts while it is a draft, then the parcel and the credit note. */
function ReturnCard({ id, onClose, onChanged, onDeleted }: CardProps) {
  const [ret, setRet] = useState<ReturnDetail | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    apiFetch(`${API_URL}/supplier-returns/${id}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        if (live) setRet((await res.json()) as ReturnDetail);
      })
      .catch(() => live && setProblem("No se ha podido cargar la devolución."));
    return () => {
      live = false;
    };
  }, [id]);

  /** Sends a change; the answer is the return as it now stands. */
  const act = async (key: string, path: string, method: string, body?: object): Promise<boolean> => {
    setBusy(key);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/supplier-returns/${id}${path}`, {
        method,
        headers: JSON_HEADERS,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido guardar el cambio."));
        return false;
      }
      if (res.status !== 204) setRet((await res.json()) as ReturnDetail);
      onChanged();
      return true;
    } catch {
      setProblem("No se ha podido guardar el cambio. Comprueba la conexión a internet.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  if (!ret) {
    return (
      <aside className={styles.card} aria-label="Devolución">
        {problem ? (
          <p role="alert" className={styles.error}>
            {problem}
          </p>
        ) : (
          <p className={styles.muted}>Cargando devolución…</p>
        )}
      </aside>
    );
  }

  const draft = ret.status === "draft";
  return (
    <aside className={styles.card} aria-label={`Devolución ${ret.code}`}>
      <header className={styles.cardHead}>
        <h2 className={styles.cardTitle}>{ret.code}</h2>
        <StatusBadge status={ret.status} overdue={ret.overdue} />
        <button type="button" className={styles.close} onClick={onClose} aria-label="Cerrar">
          <X size={18} aria-hidden />
        </button>
      </header>

      <section className={styles.section} aria-label="Datos de la devolución">
        <dl className={styles.facts}>
          <dt>Proveedor</dt>
          <dd>{ret.supplier}</dd>
          <dt>Valor sin IVA</dt>
          <dd>{unitsAndValue(ret)}</dd>
          <dt>Creada</dt>
          <dd>
            {formatDay(ret.createdAt)}
            {ret.createdBy ? ` por ${ret.createdBy}` : ""}
          </dd>
          {ret.sentAt && (
            <>
              <dt>Enviada</dt>
              <dd>
                {formatDay(ret.sentAt)}
                {ret.sentBy ? ` por ${ret.sentBy}` : ""}
              </dd>
            </>
          )}
          {ret.trackingRef && (
            <>
              <dt>Seguimiento o RMA</dt>
              <dd>{ret.trackingRef}</dd>
            </>
          )}
        </dl>
        <NoteField value={ret.note} busy={busy === "note"} onSave={(note) => act("note", "", "PATCH", { note })} />
      </section>

      <section className={styles.section} aria-label="Repuestos">
        <h3 className={styles.subTitle}>Repuestos</h3>
        {ret.items.length === 0 ? (
          <p className={styles.muted}>Aún no tiene repuestos. Búscalos en el inventario y añádelos.</p>
        ) : draft ? (
          <ul className={styles.list} aria-label="Repuestos de la devolución">
            {ret.items.map((l) => (
              <DraftLine
                key={l.id}
                line={l}
                busy={busy === l.id}
                onChange={(changes) => act(l.id, `/lines/${l.id}`, "PATCH", changes)}
                onRemove={() => act(l.id, `/lines/${l.id}`, "DELETE")}
              />
            ))}
          </ul>
        ) : (
          <SentLines lines={ret.items} />
        )}
        {draft && (
          <PartSearch
            busy={busy === "add"}
            onAdd={(inventoryId) => act("add", "/lines", "POST", { inventoryId })}
          />
        )}
      </section>

      {draft ? (
        <SendSection ret={ret} busy={busy} act={act} onDeleted={onDeleted} />
      ) : (
        <CreditSection ret={ret} busy={busy} act={act} />
      )}

      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
    </aside>
  );
}

type Act = (key: string, path: string, method: string, body?: object) => Promise<boolean>;

function NoteField({ value, busy, onSave }: { value: string | null; busy: boolean; onSave: (note: string | null) => void }) {
  const [note, setNote] = useState(value ?? "");
  const changed = note.trim() !== (value ?? "");
  return (
    <label className={styles.select}>
      <span>Nota</span>
      <input
        className={styles.search}
        maxLength={300}
        placeholder="Ej.: caja con 3 pantallas, etiqueta RMA dentro"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onBlur={() => changed && !busy && onSave(note.trim() || null)}
      />
    </label>
  );
}

/** A line of a draft: quantity, reason, cost and whether it leaves the stock. */
function DraftLine({
  line,
  busy,
  onChange,
  onRemove,
}: {
  line: ReturnLine;
  busy: boolean;
  onChange: (changes: Partial<Pick<ReturnLine, "quantity" | "reason" | "fromStock">> & { unitCost?: number }) => void;
  onRemove: () => void;
}) {
  const [qty, setQty] = useState(String(line.quantity));
  const [cost, setCost] = useState(line.unitCost.replace(".", ","));
  const stock = line.stock;
  const short = line.fromStock && stock !== null && line.quantity > stock;
  return (
    <li className={styles.section} aria-label={line.name}>
      <span className={styles.itemHead}>
        <span className={styles.itemName}>
          {line.name} <span className={styles.muted}>· {line.sku}</span>
        </span>
        <button type="button" className={styles.close} aria-label={`Quitar ${line.name}`} disabled={busy} onClick={onRemove}>
          <Trash2 size={16} aria-hidden />
        </button>
      </span>
      <span className={styles.syncRow}>
        <label className={styles.select}>
          <span>Cantidad</span>
          <input
            type="number"
            min={1}
            max={999}
            className={styles.search}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            onBlur={() => {
              const n = Math.floor(Number(qty));
              if (n >= 1 && n <= 999 && n !== line.quantity) onChange({ quantity: n });
              else setQty(String(line.quantity));
            }}
          />
        </label>
        <label className={styles.select}>
          <span>Motivo</span>
          <select value={line.reason} onChange={(e) => onChange({ reason: e.target.value as ReturnLine["reason"] })}>
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {REASON_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.select}>
          <span>Coste ud. sin IVA</span>
          <input
            inputMode="decimal"
            className={styles.search}
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            onBlur={() => {
              const n = Number(cost.replace(",", "."));
              if (Number.isFinite(n) && n >= 0 && n !== Number(line.unitCost)) onChange({ unitCost: n });
              else setCost(line.unitCost.replace(".", ","));
            }}
          />
        </label>
      </span>
      <label className={styles.sub}>
        <input type="checkbox" checked={line.fromStock} onChange={(e) => onChange({ fromStock: e.target.checked })} /> Sale del
        inventario al enviar
        {!line.fromStock && " · ya no estaba en stock (se montó en una reparación)"}
      </label>
      {line.fromStock && (
        <span className={short ? styles.error : styles.muted}>
          {stock === null
            ? "El repuesto ya no está en el inventario: desmarca «Sale del inventario» o quítalo."
            : short
              ? `Solo hay ${stock} en stock.`
              : `Stock ${stock} → ${stock - line.quantity} al enviar`}
        </span>
      )}
    </li>
  );
}

function SentLines({ lines }: { lines: ReturnLine[] }) {
  return (
    <div className={styles.testResult}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Repuesto</th>
            <th>Cant.</th>
            <th>Motivo</th>
            <th>Coste ud. sin IVA</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id}>
              <td>
                {l.name} <span className={styles.muted}>· {l.sku}</span>
                {!l.fromStock && <span className={styles.muted}> · no salió del stock</span>}
              </td>
              <td>{l.quantity}</td>
              <td>{REASON_LABEL[l.reason]}</td>
              <td>{formatEur(l.unitCost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** GET /api/inventory, the fields the search reads. */
interface StockPart {
  id: string;
  sku: string;
  name: string;
  stock: number | null;
  provider?: string | null;
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Search the inventory by name or SKU; a tap adds one unit to the draft. */
function PartSearch({ busy, onAdd }: { busy: boolean; onAdd: (inventoryId: string) => Promise<boolean> }) {
  const [parts, setParts] = useState<StockPart[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    apiFetch(`${API_URL}/inventory`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        setParts((await res.json()) as StockPart[]);
      })
      .catch(() => !controller.signal.aborted && setFailed(true));
    return () => controller.abort();
  }, []);

  const matches = useMemo(() => {
    const q = fold(query.trim());
    if (!q || !parts) return [];
    return parts.filter((p) => fold(p.name).includes(q) || fold(p.sku).includes(q)).slice(0, 8);
  }, [query, parts]);

  if (failed) return <p className={styles.error}>No se ha podido cargar el inventario.</p>;
  return (
    <div className={styles.filters}>
      <input
        type="search"
        className={styles.search}
        aria-label="Añadir repuesto del inventario"
        placeholder={parts ? "Añadir repuesto del inventario por nombre o SKU…" : "Cargando inventario…"}
        disabled={!parts || busy}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {matches.length > 0 && (
        <div className={styles.chips}>
          {matches.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => void onAdd(p.id).then((ok) => ok && setQuery(""))}
            >
              {p.name} · {p.sku} · stock {p.stock ?? 0}
            </button>
          ))}
        </div>
      )}
      {query.trim() && parts && matches.length === 0 && (
        <p className={styles.muted}>Ningún repuesto coincide con «{query.trim()}».</p>
      )}
    </div>
  );
}

/** «Cerrar y enviar», or throw the draft away. */
function SendSection({
  ret,
  busy,
  act,
  onDeleted,
}: {
  ret: ReturnDetail;
  busy: string | null;
  act: Act;
  onDeleted: () => void;
}) {
  const [tracking, setTracking] = useState(ret.trackingRef ?? "");
  const [confirm, setConfirm] = useState<"send" | "discard" | null>(null);
  const short = shortLines(ret.items);
  const leaving = ret.items.filter((l) => l.fromStock).reduce((n, l) => n + l.quantity, 0);
  const reason = ret.items.length === 0 ? "Añade al menos un repuesto" : short.length ? "Falta stock de algún repuesto" : undefined;
  return (
    <section className={styles.section} aria-label="Cerrar la devolución">
      <h3 className={styles.subTitle}>Cerrar y enviar</h3>
      <label className={styles.select}>
        <span>Nº de seguimiento o RMA (opcional)</span>
        <input className={styles.search} maxLength={60} value={tracking} onChange={(e) => setTracking(e.target.value)} />
      </label>
      {short.length > 0 && <p className={styles.error}>No hay stock suficiente. {short.join("; ")}.</p>}
      {confirm === "send" ? (
        <>
          <p className={styles.muted}>
            {leaving
              ? `Salen ${leaving} ${leaving === 1 ? "unidad" : "unidades"} del inventario y la devolución queda cerrada.`
              : "La devolución queda cerrada; no sale nada del inventario."}{" "}
            Si te equivocas, puedes reabrirla mientras no tenga abono.
          </p>
          <div className={styles.syncRow}>
            <Button
              size="sm"
              variant="primary"
              loading={busy === "send"}
              onClick={() => void act("send", "/send", "POST", { trackingRef: tracking.trim() || null })}
            >
              Confirmar envío
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
              No enviar aún
            </Button>
          </div>
        </>
      ) : confirm === "discard" ? (
        <div className={styles.syncRow}>
          <Button
            size="sm"
            variant="danger"
            loading={busy === "discard"}
            onClick={() => void act("discard", "", "DELETE").then((ok) => ok && onDeleted())}
          >
            Descartar borrador
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
            Conservarlo
          </Button>
        </div>
      ) : (
        <div className={styles.syncRow}>
          <Button size="sm" variant="primary" disabledReason={reason} onClick={() => setConfirm("send")}>
            Cerrar y enviar…
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirm("discard")}>
            Descartar borrador…
          </Button>
        </div>
      )}
    </section>
  );
}

/** The supplier's credit note: what it paid, and what is still missing. */
function CreditSection({ ret, busy, act }: { ret: ReturnDetail; busy: string | null; act: Act }) {
  const [amount, setAmount] = useState(ret.creditAmount?.replace(".", ",") ?? ret.expected.replace(".", ","));
  const [ref, setRef] = useState(ret.creditRef ?? "");
  const [date, setDate] = useState(ret.creditedOn ?? "");
  const value = Number(amount.replace(",", "."));
  const valid = amount.trim() !== "" && Number.isFinite(value) && value >= 0;

  if (ret.status === "credited") {
    const lost = Number(ret.difference) > 0;
    return (
      <section className={styles.section} aria-label="Abono">
        <h3 className={styles.subTitle}>Abono</h3>
        <dl className={styles.facts}>
          <dt>Abonado sin IVA</dt>
          <dd>{formatEur(ret.creditAmount)}</dd>
          <dt>Nº de abono</dt>
          <dd>{ret.creditRef ?? "—"}</dd>
          <dt>Fecha</dt>
          <dd>{shortDate(ret.creditedOn)}</dd>
        </dl>
        <p className={lost ? styles.error : styles.muted}>{differenceText(ret.difference)}</p>
        <div className={styles.syncRow}>
          <Button size="sm" variant="ghost" loading={busy === "uncredit"} onClick={() => void act("uncredit", "/credit", "POST", { amount: null })}>
            Quitar el abono
          </Button>
        </div>
      </section>
    );
  }
  return (
    <section className={styles.section} aria-label="Abono">
      <h3 className={styles.subTitle}>Abono del proveedor</h3>
      <p className={styles.muted}>
        Cuando llegue el abono, apunta lo que abonó sin IVA. Si es menos de {formatEur(ret.expected)}, la diferencia queda a la vista
        como pérdida.
      </p>
      <span className={styles.syncRow}>
        <label className={styles.select}>
          <span>Importe sin IVA</span>
          <input inputMode="decimal" className={styles.search} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className={styles.select}>
          <span>Nº de abono</span>
          <input className={styles.search} maxLength={60} value={ref} onChange={(e) => setRef(e.target.value)} />
        </label>
        <label className={styles.select}>
          <span>Fecha</span>
          <input type="date" className={styles.search} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </span>
      <div className={styles.syncRow}>
        <Button
          size="sm"
          variant="primary"
          loading={busy === "credit"}
          disabledReason={valid ? undefined : "Escribe el importe abonado"}
          onClick={() =>
            void act("credit", "/credit", "POST", { amount: value, ref: ref.trim() || null, date: date || null })
          }
        >
          Registrar abono
        </Button>
        <Button size="sm" variant="ghost" loading={busy === "reopen"} onClick={() => void act("reopen", "/reopen", "POST")}>
          Reabrir devolución
        </Button>
      </div>
      <p className={styles.muted}>Reabrirla devuelve sus repuestos al inventario y permite cambiarla.</p>
    </section>
  );
}
