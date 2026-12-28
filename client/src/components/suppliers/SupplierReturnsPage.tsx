"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Trash2, X } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  BalanceList,
  Button,
  DatePicker,
  DocChip,
  MoneyInput,
  Page,
  PageHeader,
  QuickFilters,
  SegmentedControl,
  Select,
  Steps,
  Switch,
} from "@/components/ui";
import num from "@/components/ui/Numeric.module.css";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { withVat } from "../inventory/inventory";
import { formatEur } from "@/lib/format";
import { formatDay } from "@/components/stores/stores";
import { shortDate } from "./orders";
import {
  REASONS,
  REASON_LABEL,
  RETURN_STATUSES,
  STATUS_LABEL,
  STATUS_TONE,
  balanceWarning,
  differenceShort,
  differenceText,
  listTotals,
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

  const totals = data ? listTotals(data.items) : null;
  const supplierName = suppliers?.find((s) => s.id === supplierId)?.name;

  return (
    <Page>
      <PageHeader
        title="Proveedores"
        meta="Pedidos, compras y devoluciones de repuestos"
        primary={
          <div className={own.newReturn}>
            {active.length > 1 && (
              <Select
                label="Proveedor de la devolución"
                hideLabel
                className={styles.pick}
                placeholder="Proveedor…"
                options={active.map((s) => ({ value: s.id, label: s.name }))}
                value={newFor || null}
                onChange={setNewFor}
                searchPlaceholder="Buscar proveedor"
              />
            )}
            <Button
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
        }
      />
      <SuppliersTabs current="devoluciones" returns={pending} suppliers={suppliers?.length} />
      {problem && (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      )}

      <div className={own.returnsBody} data-open={open ? "" : undefined}>
        <div className={own.returnsOverview}>
          <div className={own.returnsSide}>
            {balances.length > 0 ? (
              <BalanceList
                title="Saldos por proveedor"
                meta="sin abonar"
                items={balances.map((b) => ({
                  id: b.supplierId,
                  name: b.supplier,
                  amount: formatEur(b.pending),
                  sub: `pendiente de abonar · ${b.pendingReturns} ${b.pendingReturns === 1 ? "devolución" : "devoluciones"}`,
                  warn: balanceWarning(b),
                }))}
                selected={supplierId || null}
                onPick={(id) => go({ proveedor: id, devolucion: null })}
              />
            ) : (
              data && <p className={styles.muted}>Ningún proveedor tiene abonos pendientes.</p>
            )}
            <p className={styles.muted}>
              Las piezas que devuelves al proveedor. Ve añadiéndolas a un borrador; al cerrarla salen del inventario, y
              cuando llegue el abono lo apuntas para ver si cuadra.
            </p>
          </div>

          <section className={own.returnsMain} aria-label="Devoluciones">
            <div className={styles.filters}>
              <QuickFilters
                label="Estado"
                filters={RETURN_STATUSES.map((s) => ({ id: s, label: STATUS_LABEL[s] }))}
                active={status ? [status] : []}
                onToggle={(s) => go({ estado: s === status ? null : s, devolucion: null })}
                onClear={() => go({ estado: null, devolucion: null })}
              />
              {suppliers && suppliers.length > 1 && (
                <Select
                  label="Filtrar por proveedor"
                  hideLabel
                  className={styles.pick}
                  options={[
                    { value: "", label: "Todos los proveedores" },
                    ...suppliers.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                  value={supplierId}
                  onChange={(v) => go({ proveedor: v || null, devolucion: null })}
                  searchPlaceholder="Buscar proveedor"
                />
              )}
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
              <div className={styles.empty}>
                {status || supplierId ? (
                  <>
                    <p>
                      <strong>No hay devoluciones con este filtro.</strong>
                      {supplierName && ` Proveedor: ${supplierName}.`} Quita el filtro o crea una devolución nueva.
                    </p>
                    <Button size="sm" onClick={() => go({ estado: null, proveedor: null, devolucion: null })}>
                      Quitar filtros
                    </Button>
                  </>
                ) : (
                  <p>Todavía no hay devoluciones.</p>
                )}
              </div>
            ) : (
              <div className={own.tableWrap}>
                <table className={num.table} aria-label="Devoluciones">
                  <thead>
                    <tr>
                      <th scope="col">Código</th>
                      <th scope="col">Proveedor</th>
                      <th scope="col">Estado</th>
                      <th scope="col" className={num.num}>
                        Uds.
                      </th>
                      <th scope="col" className={num.num}>
                        Esperado
                      </th>
                      <th scope="col" className={num.num}>
                        Abonado · diferencia
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((r) => (
                      <tr key={r.id} className={own.returnRow} aria-current={r.id === open ? "true" : undefined}>
                        <td>
                          <button type="button" className={own.rowLink} onClick={() => go({ devolucion: r.id })}>
                            {r.code}
                          </button>
                          <span className={own.rowSub}>
                            {r.sentAt ? `enviada ${formatDay(r.sentAt)}` : `creada ${formatDay(r.createdAt)}`}
                          </span>
                        </td>
                        <td>{r.supplier}</td>
                        <td>
                          <StatusBadge status={r.status} overdue={r.overdue} />
                        </td>
                        <td className={num.num}>{r.units}</td>
                        <td className={num.num}>{formatEur(r.expected)}</td>
                        <td className={num.num}>
                          {r.creditAmount === null ? "—" : formatEur(r.creditAmount)}
                          {differenceShort(r.difference) && (
                            <span className={own.rowSub} data-tone={Number(r.difference) > 0 ? "short" : "over"}>
                              {differenceShort(r.difference)}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {totals && data.items.length > 1 && (
                    <tfoot>
                      <tr className={num.total}>
                        <th scope="row" colSpan={3}>
                          Total
                        </th>
                        <td className={num.num}>{totals.units}</td>
                        <td className={num.num}>{formatEur(totals.expected)}</td>
                        <td className={num.num}>
                          {formatEur(totals.credited)}
                          {totals.missing > 0 && (
                            <span className={own.rowSub} data-tone="short">
                              faltan {formatEur(totals.missing)}
                            </span>
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
                <p className={styles.muted}>
                  Diferencia = esperado − abonado. Ámbar si falta por abonar; gris si se abonó de más.
                </p>
              </div>
            )}
          </section>
        </div>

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
    </Page>
  );
}

function StatusBadge({ status, overdue }: { status: ReturnStatus; overdue?: boolean }) {
  if (overdue) return <DocChip tone="late">Sin abono +30 días</DocChip>;
  return <DocChip tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</DocChip>;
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
      <div className={own.returnSteps}>
        <Steps
          label="Etapas de la devolución"
          current={ret.status === "draft" ? 0 : ret.status === "sent" ? 1 : 2}
          steps={[
            { label: "Borrador", when: formatDay(ret.createdAt) },
            { label: "Enviada", when: ret.sentAt ? formatDay(ret.sentAt) : null },
            { label: "Abonada", when: ret.creditedOn ? shortDate(ret.creditedOn) : null },
          ]}
        />
      </div>

      <section className={styles.section} aria-label="Datos de la devolución">
        <dl className={styles.facts}>
          <dt>Proveedor</dt>
          <dd>{ret.supplier}</dd>
          <dt>Valor sin IVA</dt>
          <dd>{unitsAndValue(ret)}</dd>
          <dt>Valor con IVA</dt>
          <dd>{formatEur(withVat(ret.expected))}</dd>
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
      <SegmentedControl
        label="Motivo"
        options={REASONS.map((r) => ({ value: r, label: REASON_LABEL[r] }))}
        value={line.reason}
        onChange={(reason) => reason !== line.reason && onChange({ reason })}
      />
      <Switch
        label="Sale del inventario al enviar"
        help={line.fromStock ? undefined : "Ya no estaba en stock: se montó en una reparación."}
        checked={line.fromStock}
        disabled={busy}
        onChange={(fromStock) => onChange({ fromStock })}
      />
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
            <th>Con IVA</th>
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
              <td>{formatEur(withVat(l.unitCost))}</td>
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
              Volver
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
            Cerrar y enviar {ret.code}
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
  const [amount, setAmount] = useState<number | null>(Number(ret.creditAmount ?? ret.expected));
  const [ref, setRef] = useState(ret.creditRef ?? "");
  const [date, setDate] = useState(ret.creditedOn ?? "");
  const valid = amount !== null && amount >= 0;

  if (ret.status === "credited") {
    const lost = Number(ret.difference) > 0;
    return (
      <section className={styles.section} aria-label="Abono">
        <h3 className={styles.subTitle}>Abono</h3>
        <dl className={styles.facts}>
          <dt>Abonado sin IVA</dt>
          <dd>{formatEur(ret.creditAmount)}</dd>
          <dt>Abonado con IVA</dt>
          <dd>{formatEur(withVat(ret.creditAmount ?? 0))}</dd>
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
        <MoneyInput label="Importe sin IVA" value={amount} onChange={setAmount} />
        <label className={styles.select}>
          <span>Nº de abono</span>
          <input className={styles.search} maxLength={60} value={ref} onChange={(e) => setRef(e.target.value)} />
        </label>
        <DatePicker label="Fecha" value={date} onChange={setDate} />
      </span>
      <div className={styles.syncRow}>
        <Button
          size="sm"
          variant="primary"
          loading={busy === "credit"}
          disabledReason={valid ? undefined : "Escribe el importe abonado"}
          onClick={() => void act("credit", "/credit", "POST", { amount, ref: ref.trim() || null, date: date || null })}
        >
          {valid ? `Registrar abono de ${formatEur(amount)}` : "Escribe el importe abonado"}
        </Button>
        <Button size="sm" variant="ghost" loading={busy === "reopen"} onClick={() => void act("reopen", "/reopen", "POST")}>
          Reabrir devolución
        </Button>
      </div>
      <p className={styles.muted}>Reabrirla devuelve sus repuestos al inventario y permite cambiarla.</p>
    </section>
  );
}
