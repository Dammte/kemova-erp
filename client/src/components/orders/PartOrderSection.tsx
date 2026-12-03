"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui";
import { SupplierLookup, type SupplierProduct } from "@/components/inventory/SupplierLookup";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import styles from "./OrderPanel.module.css";

/** GET /api/part-orders?orderId=, the fields the order panel reads. */
export interface OrderPartLine {
  id: string;
  inventoryId: string | null;
  partName: string;
  provider: string | null;
  supplierRef?: string | null;
  supplierUrl?: string | null;
  quantity: number;
  expectedAt: string | null;
  /** Bought by hand on the supplier's website («Por comprar»). */
  purchasedAt?: string | null;
  receivedAt: string | null;
  waitingDays: number;
  late: boolean;
}

/** GET /api/inventory, the fields the form reads. */
interface StockPart {
  id: string;
  sku: string;
  name: string;
  stock: number | null;
  provider: string | null;
  model?: string | null;
  supplierRef?: string | null;
}

/** A part found on the supplier's website, not in the inventory. */
interface WebPart {
  name: string;
  ref: string | null;
  url: string;
}

const SHOWN = 6;
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
/** Today in Spain, as the date input wants it. */
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );

/** «MovilParts · llega 31/10», «llegaba 30/10 · retrasada», «recibida 30/10». */
export function partState(p: OrderPartLine): string {
  const who = p.provider ? `${p.provider} · ` : "";
  if (p.receivedAt) return `${who}recibida ${day(p.receivedAt)}`;
  if (!p.expectedAt && p.purchasedAt) return `${who}comprada ${day(p.purchasedAt)}${p.late ? " · retrasada" : ""}`;
  if (!p.expectedAt) return `${who}pedida hace ${p.waitingDays} ${p.waitingDays === 1 ? "día" : "días"}${p.late ? " · retrasada" : ""}`;
  return p.late ? `${who}llegaba ${day(p.expectedAt)} · retrasada` : `${who}llega ${day(p.expectedAt)}`;
}

/** The parts ordered for an order (partners only; a store gets none). */
export function usePartOrders(orderId: string, enabled: boolean, reload: unknown): OrderPartLine[] | null {
  const [rows, setRows] = useState<OrderPartLine[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    apiFetch(`${API_URL}/part-orders?orderId=${orderId}`, { signal: controller.signal })
      .then(async (res) => {
        const body: unknown = res.ok ? await res.json() : [];
        setRows(Array.isArray(body) ? (body as OrderPartLine[]) : []);
      })
      .catch(() => !controller.signal.aborted && setRows([]));
    return () => controller.abort();
  }, [orderId, enabled, reload]);
  return enabled ? rows : null;
}

/** Each part ordered for the order, with «Marcar recibido» while it is on its way. */
export function PartOrderList({ rows, onReceived }: { rows: OrderPartLine[]; onReceived: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const receive = async (id: string) => {
    setBusy(id);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/part-orders/${id}/receive`, { method: "POST" });
      if (!res.ok) setProblem(await errorMessage(res, "No se ha podido marcar como recibida."));
      onReceived();
    } catch {
      setProblem("No se ha podido marcar como recibida: se ha perdido la conexión.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <ul className={styles.lines} aria-label="Piezas pedidas">
        {rows.map((p) => (
          <li key={p.id}>
            <span>
              {p.partName}
              {p.quantity > 1 ? ` × ${p.quantity}` : ""}
              <span className={p.late ? styles.error : styles.muted}> · {partState(p)}</span>
              {p.supplierRef && <span className={styles.muted}> · ref. {p.supplierRef}</span>}
              {p.supplierUrl && (
                <>
                  {" · "}
                  <a className={styles.link} href={p.supplierUrl} target="_blank" rel="noopener noreferrer">
                    Ver en su web
                  </a>
                </>
              )}
            </span>
            {!p.receivedAt && (
              <Button size="sm" loading={busy === p.id} onClick={() => receive(p.id)}>
                Marcar recibida
              </Button>
            )}
          </li>
        ))}
      </ul>
      {problem && (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

/**
 * Design 3.4 «Pasar a Pendiente de piezas»: what is missing, from whom and
 * when it arrives. A stock part refills its stock when received.
 */
export function PartOrderForm({
  orderId,
  device,
  movesStatus,
  onCancel,
  onDone,
}: {
  orderId: string;
  /** The order's device: its parts are suggested first. */
  device?: { brand: string; model: string } | null;
  /** The order is not in «Pendiente de piezas» yet: creating moves it there. */
  movesStatus: boolean;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [parts, setParts] = useState<StockPart[] | null>(null);
  const [query, setQuery] = useState("");
  const [part, setPart] = useState<StockPart | null>(null);
  const [webPart, setWebPart] = useState<WebPart | null>(null);
  const [provider, setProvider] = useState("");
  const [expected, setExpected] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch(`${API_URL}/inventory`, { signal: controller.signal })
      .then(async (res) => setParts(res.ok ? ((await res.json()) as StockPart[]) : []))
      .catch(() => !controller.signal.aborted && setParts([]));
    return () => controller.abort();
  }, []);

  const matches = useMemo(() => {
    const q = fold(query.trim());
    if (!q || !parts || part) return [];
    return parts.filter((p) => fold(p.name).includes(q) || fold(p.sku).includes(q)).slice(0, SHOWN);
  }, [query, parts, part]);

  // «Sugerir la pieza real» (Daniel, 2026-12-03): the stock parts for this model.
  const suggested = useMemo(() => {
    const model = fold(device?.model?.trim() ?? "");
    if (!model || !parts || part || webPart || query.trim()) return [];
    return parts.filter((p) => p.model && fold(p.model).includes(model)).slice(0, SHOWN);
  }, [device, parts, part, webPart, query]);

  const choose = (p: StockPart) => {
    setPart(p);
    setWebPart(null);
    setQuery("");
    if (!provider.trim() && p.provider) setProvider(p.provider);
  };

  // The supplier's product: the stock part with its reference if there is one, so receiving it refills the stock.
  const useWeb = (product: SupplierProduct, supplierName: string) => {
    const known = product.ref ? parts?.find((p) => p.supplierRef === product.ref) : undefined;
    if (known) {
      choose(known);
      return;
    }
    setWebPart({ name: product.name, ref: product.ref, url: product.url });
    setQuery("");
    if (supplierName) setProvider(supplierName);
  };

  const missing = !part && !webPart && !query.trim() ? "Indica la pieza que falta." : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (missing) return;
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/part-orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          ...(part
            ? { inventoryId: part.id }
            : webPart
              ? { partName: webPart.name.slice(0, 150), supplierRef: webPart.ref?.slice(0, 40) ?? null, supplierUrl: webPart.url }
              : { partName: query.trim() }),
          provider: provider.trim() || null,
          quantity,
          expectedAt: expected || null,
        }),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido crear el pedido."));
        return;
      }
      onDone();
    } catch {
      setProblem("No se ha podido crear el pedido: se ha perdido la conexión.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className={styles.finish} onSubmit={submit}>
      <label className={styles.label} htmlFor="part-order-name">
        Pieza que falta
      </label>
      {part ? (
        <ul className={styles.lines}>
          <li>
            <span>
              {part.name} <span className={styles.muted}>· stock {part.stock ?? 0}</span>
            </span>
            <button type="button" className={styles.close} aria-label={`Quitar ${part.name}`} onClick={() => setPart(null)}>
              <X size={16} aria-hidden />
            </button>
          </li>
        </ul>
      ) : webPart ? (
        <ul className={styles.lines}>
          <li>
            <span>
              {webPart.name}
              {webPart.ref && <span className={styles.muted}> · ref. {webPart.ref}</span>}
              {" · "}
              <a className={styles.link} href={webPart.url} target="_blank" rel="noopener noreferrer">
                Ver en su web
              </a>
            </span>
            <button type="button" className={styles.close} aria-label={`Quitar ${webPart.name}`} onClick={() => setWebPart(null)}>
              <X size={16} aria-hidden />
            </button>
          </li>
        </ul>
      ) : (
        <>
          <input
            id="part-order-name"
            className={styles.input}
            placeholder="Busca en el inventario o escribe la pieza"
            maxLength={150}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {suggested.length > 0 && (
            <div className={styles.chips} role="group" aria-label={`En stock para ${device?.model}`}>
              <span className={styles.muted}>Para este {device?.model}:</span>
              {suggested.map((p) => (
                <button key={p.id} type="button" className={styles.chip} onClick={() => choose(p)}>
                  {p.name} · stock {p.stock ?? 0}
                </button>
              ))}
            </div>
          )}
          {matches.length > 0 && (
            <div className={styles.chips}>
              {matches.map((p) => (
                <button key={p.id} type="button" className={styles.chip} onClick={() => choose(p)}>
                  {p.name} · stock {p.stock ?? 0}
                </button>
              ))}
            </div>
          )}
          {query.trim() && parts && matches.length === 0 && (
            <p className={styles.muted}>No está en el inventario: se pedirá como «{query.trim()}», sin sumar stock.</p>
          )}
          <SupplierLookup
            onUse={useWeb}
            initialRef={query.trim() || [device?.brand, device?.model].filter(Boolean).join(" ")}
            openLabel="Buscar la pieza en la web del proveedor"
            refLabel="Buscar"
          />
        </>
      )}

      <div className={styles.fieldRow}>
        <span className={styles.field}>
          <label className={styles.label} htmlFor="part-order-provider">
            Proveedor
          </label>
          <input
            id="part-order-provider"
            className={styles.input}
            maxLength={100}
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          />
        </span>
        <span className={styles.field}>
          <label className={styles.label} htmlFor="part-order-expected">
            Llegada prevista
          </label>
          <input
            id="part-order-expected"
            type="date"
            className={styles.input}
            min={today()}
            value={expected}
            onChange={(e) => setExpected(e.target.value)}
          />
        </span>
        <span className={styles.field}>
          <label className={styles.label} htmlFor="part-order-qty">
            Cantidad
          </label>
          <input
            id="part-order-qty"
            type="number"
            min={1}
            max={999}
            className={styles.input}
            value={quantity}
            onChange={(e) => setQuantity(Math.min(999, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
          />
        </span>
      </div>

      {problem && (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      )}
      <div className={styles.actions}>
        <Button type="submit" variant="primary" loading={saving} disabledReason={missing}>
          {movesStatus ? "Crear pedido y pasar a Pendiente de piezas" : "Crear pedido"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Volver
        </Button>
      </div>
    </form>
  );
}
