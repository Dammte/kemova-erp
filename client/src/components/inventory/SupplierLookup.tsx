"use client";

import { useState, type KeyboardEvent } from "react";
import { Button, TextField } from "@/components/ui";
import { API_URL, apiFetch } from "@/lib/api";
import { formatEur } from "@/lib/format";
import type { SupplierData } from "@/components/suppliers/suppliers";
import styles from "./Inventory.module.css";

/** GET /api/suppliers/:id/lookup: what the supplier's search shows for a reference. */
export interface SupplierProduct {
  name: string;
  ref: string | null;
  price: string | null;
  url: string;
  imageUrl: string | null;
}

interface Props {
  /** Fills the new part's form; the administrator still reviews and saves it. */
  onUse: (product: SupplierProduct, supplierName: string) => void;
}

/**
 * «Rellenar desde el proveedor»: reads the supplier's web search by its
 * reference, read only, and offers the results. It opens on demand, so the
 * form makes no call until it is asked to.
 */
export function SupplierLookup({ onUse }: Props) {
  const [open, setOpen] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierData[] | null>(null);
  const [supplierId, setSupplierId] = useState("");
  const [ref, setRef] = useState("");
  const [results, setResults] = useState<SupplierProduct[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const start = async () => {
    setOpen(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/suppliers`);
      if (!res.ok) throw new Error(String(res.status));
      const all = (await res.json()) as SupplierData[];
      const connected = all.filter(
        (s) => s.active && s.connection && s.credentialsUpdatedAt,
      );
      setSuppliers(connected);
      setSupplierId(connected[0]?.id ?? "");
    } catch {
      setSuppliers([]);
      setProblem("No se han podido cargar los proveedores.");
    }
  };

  const search = async () => {
    const r = ref.trim();
    if (r.length < 2) {
      setProblem("Escribe la referencia del proveedor.");
      return;
    }
    setSearching(true);
    setProblem(null);
    setResults(null);
    try {
      const res = await apiFetch(
        `${API_URL}/suppliers/${supplierId}/lookup?ref=${encodeURIComponent(r)}`,
      );
      const body = (await res.json().catch(() => ({}))) as {
        products?: SupplierProduct[];
        message?: string | string[];
      };
      if (!res.ok) {
        const msg = Array.isArray(body.message)
          ? body.message.join(". ")
          : body.message;
        setProblem(msg ?? "No se ha podido buscar en la web del proveedor.");
        return;
      }
      setResults(body.products ?? []);
    } catch {
      setProblem(
        "No se ha podido buscar. Comprueba la conexión e inténtalo de nuevo.",
      );
    } finally {
      setSearching(false);
    }
  };

  // Enter searches instead of saving the part's form.
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    void search();
  };

  if (!open) {
    return (
      <button type="button" className={styles.linkButton} onClick={start}>
        Rellenar desde el proveedor por su referencia
      </button>
    );
  }

  const supplierName = suppliers?.find((s) => s.id === supplierId)?.name ?? "";
  return (
    <section className={styles.lookup} aria-label="Buscar en el proveedor">
      {suppliers === null ? (
        <p className={styles.muted}>Cargando proveedores…</p>
      ) : suppliers.length === 0 ? (
        <p className={styles.muted}>
          {problem ??
            "Ningún proveedor tiene su web conectada. Se conecta en Configuración › Proveedores."}
        </p>
      ) : (
        <>
          <div className={styles.lookupRow}>
            {suppliers.length > 1 && (
              <label className={styles.lookupSupplier}>
                <span className={styles.muted}>Proveedor</span>
                <select
                  className={styles.select}
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <TextField
              label={
                suppliers.length > 1
                  ? "Referencia del proveedor"
                  : `Referencia en ${supplierName}`
              }
              value={ref}
              maxLength={40}
              onChange={(e) => setRef(e.target.value)}
              onKeyDown={onKey}
            />
            <Button
              onClick={search}
              loading={searching}
              loadingText="Buscando…"
            >
              Buscar
            </Button>
          </div>
          {problem && (
            <p role="alert" className={styles.error}>
              {problem}
            </p>
          )}
          {results?.length === 0 && (
            <p className={styles.muted}>No aparece nada con esa referencia.</p>
          )}
          {results && results.length > 0 && (
            <ul className={styles.lookupResults}>
              {results.map((p) => (
                <li key={p.url}>
                  <div>
                    <strong>{p.name}</strong>
                    <span className={styles.muted}>
                      {[
                        p.ref,
                        p.price === null
                          ? "sin precio"
                          : formatEur(Number(p.price)),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      {" · "}
                      <a
                        className={styles.link}
                        href={p.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Ver en su web
                      </a>
                    </span>
                  </div>
                  <Button size="sm" onClick={() => onUse(p, supplierName)}>
                    Usar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <button
        type="button"
        className={styles.linkButton}
        onClick={() => setOpen(false)}
      >
        Cerrar la búsqueda
      </button>
    </section>
  );
}
