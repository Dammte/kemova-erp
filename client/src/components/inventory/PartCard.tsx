"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Trash2, X } from "lucide-react";
import { formatDateTime } from "@/components/orders/orderDetail";
import { Button } from "@/components/ui";
import { API_URL, apiFetch } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { StockBadge } from "./StockBadge";
import { MOVE_LABEL, margin, signed, skuTag, withVat, type StockLine, type StockStatus } from "./inventory";
import { supplierCostLine, type PartData } from "./partFormModel";
import styles from "./Inventory.module.css";

/** GET /api/inventory/:id, the fields the card shows. */
type Part = PartData;

/** What a movement without an order or a note was. */
const MOVE_DETAIL: Record<StockLine["kind"], string> = {
  initial: "Stock al darlo de alta",
  purchase: "Compra",
  order: "Orden",
  adjust: "Corrección a mano",
};

const statusOf = (stock: number, min: number): StockStatus => (stock <= 0 ? "out" : stock < min ? "low" : "ok");

/** A part's card: its data, prices and why its stock is what it is. */
export function PartCard({
  id,
  onEdit,
  onClose,
  onDeleted,
}: {
  id: string;
  onEdit: () => void;
  onClose: () => void;
  /** Sent to the Papelera, where it can be restored. */
  onDeleted: () => void;
}) {
  const [part, setPart] = useState<Part | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteProblem, setDeleteProblem] = useState(false);
  const [moves, setMoves] = useState<StockLine[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setFailed(false);
    const get = async <T,>(path: string): Promise<T> => {
      const res = await apiFetch(`${API_URL}/inventory/${id}${path}`);
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()) as T;
    };
    Promise.all([get<Part>(""), get<StockLine[]>("/movements")])
      .then(([p, m]) => {
        if (!live) return;
        setPart(p);
        setMoves(m);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [id, attempt]);

  if (failed) {
    return (
      <aside className={styles.card} aria-label="Ficha del repuesto">
        <p role="alert" className={styles.error}>
          No se ha podido abrir el repuesto.{" "}
          <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>
            Reintentar
          </Button>
        </p>
      </aside>
    );
  }
  if (!part || !moves) {
    return (
      <aside className={styles.card} aria-label="Ficha del repuesto">
        <p className={styles.muted}>Cargando…</p>
      </aside>
    );
  }

  async function remove() {
    setDeleting(true);
    setDeleteProblem(false);
    try {
      const res = await apiFetch(`${API_URL}/inventory/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(String(res.status));
      onDeleted();
    } catch {
      setDeleteProblem(true);
      setDeleting(false);
    }
  }

  const stock = part.stock ?? 0;
  const min = part.minimalStock ?? 0;
  const sale = part.salesPrice === null ? null : String(part.salesPrice);
  return (
    <aside className={styles.card} aria-label={`Repuesto ${part.name}`}>
      <header className={styles.cardHead}>
        <span className={styles.bigTag} aria-hidden>
          {skuTag(part.sku)}
        </span>
        <div className={styles.cardTitle}>
          <h2>{part.name}</h2>
          <p className={styles.muted}>
            {[part.sku, part.category, part.ubication].filter(Boolean).join(" · ")}
          </p>
        </div>
        <button type="button" className={styles.close} aria-label="Cerrar ficha" onClick={onClose}>
          <X size={18} aria-hidden />
        </button>
      </header>

      <div className={styles.cardActions}>
        <Button size="sm" onClick={onEdit}>
          Editar
        </Button>
        {!confirmDelete && (
          <Button variant="ghost" size="sm" icon={<Trash2 size={16} aria-hidden />} onClick={() => setConfirmDelete(true)}>
            Eliminar
          </Button>
        )}
      </div>
      {confirmDelete && (
        <div className={styles.cardActions} role="group" aria-label="Confirmar eliminación">
          <span>¿Enviar {part.name} a la papelera? Se puede recuperar desde Papelera.</span>
          <Button variant="danger" size="sm" loading={deleting} loadingText="Eliminando…" onClick={remove}>
            Sí, eliminar
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
            No
          </Button>
        </div>
      )}
      {deleteProblem && (
        <p role="alert" className={styles.error}>
          No se ha podido eliminar el repuesto. Nada ha cambiado; vuelve a intentarlo.
        </p>
      )}

      <dl className={styles.stats}>
        <div>
          <dt>Stock</dt>
          <dd>
            <StockBadge part={{ stock, minimalStock: min, status: statusOf(stock, min) }} />
          </dd>
        </div>
        <div>
          <dt>Venta con IVA</dt>
          <dd>{Number(sale) ? formatEur(sale) : "—"}</dd>
        </div>
        <div>
          <dt>Coste sin IVA</dt>
          <dd>
            {part.costPrice !== null ? formatEur(part.costPrice) : "—"}
            {part.costPrice !== null && (
              <span className={styles.withVat}>{formatEur(withVat(part.costPrice))} con IVA</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Margen</dt>
          <dd>{margin(sale, part.costPrice)}</dd>
        </div>
      </dl>

      <dl className={styles.facts}>
        <dt>Compatible</dt>
        <dd>{part.model ?? "—"}</dd>
        <dt>Marca</dt>
        <dd>{part.brand ?? "—"}</dd>
        <dt>Proveedor</dt>
        <dd>{part.provider ?? "—"}</dd>
        {part.supplierRef && (
          <>
            <dt>Ref. proveedor</dt>
            <dd>
              {part.supplierRef}
              <span className={styles.muted}> · {supplierCostLine(part)}</span>
            </dd>
          </>
        )}
        <dt>Mínimo</dt>
        <dd>{min}</dd>
        {part.description && (
          <>
            <dt>Notas</dt>
            <dd>{part.description}</dd>
          </>
        )}
      </dl>

      <section aria-labelledby="moves">
        <h3 id="moves" className={styles.sectionTitle}>
          Movimientos
        </h3>
        {moves.length === 0 ? (
          <p className={styles.muted}>Sin movimientos registrados todavía.</p>
        ) : (
          <table className={styles.moves}>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Tipo</th>
                <th>Detalle</th>
                <th className={styles.num}>Uds.</th>
                <th className={styles.num}>Queda</th>
              </tr>
            </thead>
            <tbody>
              {moves.map((m) => (
                <tr key={m.id}>
                  <td>{formatDateTime(m.createdAt)}</td>
                  <td>
                    <span className={`${styles.moveKind} ${styles[`k_${m.kind}`]}`}>{MOVE_LABEL[m.kind]}</span>
                  </td>
                  <td>
                    {m.orderId && m.orderCode ? (
                      <Link href={`/ordenes?orden=${m.orderId}`} className={styles.link}>
                        {m.orderCode}
                      </Link>
                    ) : (
                      (m.note ?? MOVE_DETAIL[m.kind])
                    )}
                    {m.userName && <span className={styles.muted}> · {m.userName}</span>}
                  </td>
                  <td className={`${styles.num} ${m.quantity > 0 ? styles.plus : ""}`}>{signed(m.quantity)}</td>
                  <td className={styles.num}>{m.stockAfter}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </aside>
  );
}
