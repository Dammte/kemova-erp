"use client";

import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { API_URL, apiFetch } from "@/lib/api";
import { Combobox, matches, type ComboboxGroup, type ComboboxItem } from "@/components/ui";
import styles from "./OrderPanel.module.css";

/** GET /api/inventory, the fields the picker reads. */
export interface StockPart {
  id: string;
  sku: string;
  name: string;
  stock: number | null;
}

export interface UsedPart {
  part: StockPart;
  quantity: number;
}

/** Rows the list offers before anything is typed. */
const SUGGESTED = 30;

/** Stock as written in the panel: a real minus sign for parts owed. */
const units = (n: number) => (n < 0 ? `−${-n}` : String(n));

/** Parts asking for more than there is in stock: allowed, their stock goes below zero. */
export const shortParts = (used: UsedPart[]) => used.filter((u) => u.quantity > (u.part.stock ?? 0));

/**
 * Design R2 "Piezas usadas": the parts that come out of stock when the order
 * is finished. Searched by name or SKU; each shows the stock it leaves.
 */
export function PartsPicker({ used, onChange }: { used: UsedPart[]; onChange: (used: UsedPart[]) => void }) {
  const [parts, setParts] = useState<StockPart[] | null>(null);
  const [failed, setFailed] = useState(false);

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

  const groups = useCallback(
    (query: string): ComboboxGroup[] => {
      if (!parts) return [];
      const chosen = new Set(used.map((u) => u.part.id));
      const row = (p: StockPart): ComboboxItem => {
        const stock = p.stock ?? 0;
        return {
          id: p.id,
          label: p.name,
          mono: p.sku,
          right: stock > 0 ? `stock ${stock}` : "sin stock",
          rightTone: stock > 0 ? undefined : "warning",
        };
      };
      const open = parts.filter((p) => !chosen.has(p.id));
      // Before typing, the parts in stock: what is usually at hand.
      if (!query.trim()) {
        return [{ label: "En stock", items: open.filter((p) => (p.stock ?? 0) > 0).slice(0, SUGGESTED).map(row) }];
      }
      const found = open.filter((p) => matches(`${p.name} ${p.sku}`, query));
      return [
        { label: "En stock", items: found.filter((p) => (p.stock ?? 0) > 0).map(row) },
        { label: "Sin stock", items: found.filter((p) => (p.stock ?? 0) <= 0).map(row) },
      ];
    },
    [parts, used],
  );

  const add = (item: ComboboxItem) => {
    const part = parts?.find((p) => p.id === item.id);
    if (part) onChange([...used, { part, quantity: 1 }]);
  };
  const setQuantity = (id: string, quantity: number) =>
    onChange(used.map((u) => (u.part.id === id ? { ...u, quantity } : u)));

  return (
    <fieldset className={`${styles.group} ${styles.parts}`}>
      <legend className={styles.label}>
        Repuestos usados <span className={styles.muted}>· se descuentan del inventario y quedan en el historial</span>
      </legend>

      {used.length > 0 && (
        <ul className={styles.lines}>
          {used.map(({ part, quantity }) => {
            const stock = part.stock ?? 0;
            const short = quantity > stock;
            return (
              <li key={part.id} className={styles.partRow}>
                <span className={styles.partText}>
                  <span className={styles.partName} title={part.name}>
                    {part.name}
                  </span>
                  <span className={short ? styles.stockShort : styles.muted}>
                    {short
                      ? `${stock > 0 ? `Hay ${stock}` : "Sin stock"} · quedará en ${units(stock - quantity)}`
                      : `Stock ${stock} → ${stock - quantity}`}
                  </span>
                </span>
                <span className={styles.partControls}>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    aria-label={`Cantidad de ${part.name}`}
                    className={styles.qty}
                    value={quantity}
                    onChange={(e) => setQuantity(part.id, Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                  />
                  <button
                    type="button"
                    className={styles.close}
                    aria-label={`Quitar ${part.name}`}
                    onClick={() => onChange(used.filter((u) => u.part.id !== part.id))}
                  >
                    <X size={16} aria-hidden />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {shortParts(used).length > 0 && (
        <p className={styles.stockShort}>
          Puedes finalizar igualmente: el stock quedará en negativo en Inventario hasta que entre la compra.
        </p>
      )}

      {failed ? (
        <p className={styles.error}>No se ha podido cargar el inventario. Puedes finalizar sin piezas.</p>
      ) : (
        <Combobox
          label="Buscar pieza del inventario"
          placeholder={parts ? "Busca por nombre o SKU" : "Cargando inventario…"}
          disabled={!parts}
          multi
          verb="añadir"
          groups={groups}
          onSelect={add}
          noResults={{ text: (q) => `No hay «${q}» en el inventario.` }}
        />
      )}
    </fieldset>
  );
}
