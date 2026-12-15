"use client";

import { useState, type KeyboardEvent } from "react";
import { Button, Select, TextField } from "@/components/ui";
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

/** The longest search the server accepts: enough for a name like «Galaxy A54 pantalla compatible». */
const MAX_REF = 80;

/**
 * Daniel, 2026-12-15: the same search, opened on the supplier's own website
 * to add the part to the cart by hand. Only a link: the ERP sends nothing.
 */
export function supplierSearchUrl(s: SupplierData | undefined, text: string): string | null {
  const base = s?.connection?.baseUrl;
  if (!base || !text.trim()) return null;
  const path = s?.connection?.detail.productSearchPath ?? "/jolisearch?s={ref}";
  try {
    return new URL(path.replace("{ref}", encodeURIComponent(text.trim())), base).toString();
  } catch {
    return null;
  }
}

interface Props {
  /** Fills the new part's form; the administrator still reviews and saves it. */
  onUse: (product: SupplierProduct, supplierName: string) => void;
  /** What the search box starts with when it opens. */
  initialRef?: string;
  /** The link that opens it. */
  openLabel?: string;
  /** The search box's label, after «… en <proveedor>». */
  refLabel?: string;
}

/**
 * «Rellenar desde el proveedor»: reads the supplier's web search by its
 * reference, read only, and offers the results. It opens on demand, so the
 * form makes no call until it is asked to.
 */
export function SupplierLookup({
  onUse,
  initialRef = "",
  openLabel = "Rellenar desde el proveedor por su referencia",
  refLabel = "Referencia",
}: Props) {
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
    setRef(initialRef.slice(0, MAX_REF));
    try {
      const res = await apiFetch(`${API_URL}/suppliers`);
      if (!res.ok) throw new Error(String(res.status));
      const all = (await res.json()) as SupplierData[];
      const connected = all.filter((s) => s.active && s.connection && s.credentialsUpdatedAt);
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
      const res = await apiFetch(`${API_URL}/suppliers/${supplierId}/lookup?ref=${encodeURIComponent(r)}`);
      const body = (await res.json().catch(() => ({}))) as {
        products?: SupplierProduct[];
        message?: string | string[];
      };
      if (!res.ok) {
        const msg = Array.isArray(body.message) ? body.message.join(". ") : body.message;
        setProblem(msg ?? "No se ha podido buscar en la web del proveedor.");
        return;
      }
      setResults(body.products ?? []);
    } catch {
      setProblem("No se ha podido buscar. Comprueba la conexión e inténtalo de nuevo.");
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
        {openLabel}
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
          {problem ?? "Ningún proveedor tiene su web conectada. Se conecta en Configuración › Proveedores."}
        </p>
      ) : (
        <>
          <div className={styles.lookupRow}>
            {suppliers.length > 1 && (
              <Select
                label="Proveedor"
                className={styles.lookupSupplier}
                options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
                value={supplierId}
                onChange={setSupplierId}
              />
            )}
            <TextField
              label={suppliers.length > 1 ? `${refLabel} del proveedor` : `${refLabel} en ${supplierName}`}
              value={ref}
              maxLength={MAX_REF}
              onChange={(e) => setRef(e.target.value)}
              onKeyDown={onKey}
            />
            <Button onClick={search} loading={searching} loadingText="Buscando…">
              Buscar
            </Button>
          </div>
          {problem && (
            <p role="alert" className={styles.error}>
              {problem}
            </p>
          )}
          {supplierSearchUrl(suppliers.find((x) => x.id === supplierId), ref) && (
            <a
              className={styles.link}
              href={supplierSearchUrl(suppliers.find((x) => x.id === supplierId), ref)!}
              target="_blank"
              rel="noopener noreferrer"
            >
              Abrir esta búsqueda en la web de {supplierName} para añadirla al carrito
            </a>
          )}
          {results?.length === 0 && <p className={styles.muted}>No aparece nada con esa referencia.</p>}
          {results && results.length > 0 && (
            <ul className={styles.lookupResults}>
              {results.map((p) => (
                <li key={p.url}>
                  <div>
                    <strong>{p.name}</strong>
                    <span className={styles.muted}>
                      {[p.ref, p.price === null ? "sin precio" : `${formatEur(Number(p.price))} sin IVA`]
                        .filter(Boolean)
                        .join(" · ")}
                      {" · "}
                      <a className={styles.link} href={p.url} target="_blank" rel="noopener noreferrer">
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
      <button type="button" className={styles.linkButton} onClick={() => setOpen(false)}>
        Cerrar la búsqueda
      </button>
    </section>
  );
}
