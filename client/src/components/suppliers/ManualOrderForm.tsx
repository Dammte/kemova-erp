"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";
import { Button, DatePicker, TextField } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import {
  manualProblem,
  manualTotals,
  parseAmount,
  type ManualLineText,
  type SupplierOrder,
} from "./orders";
import type { SupplierData } from "./suppliers";
import stores from "../stores/Stores.module.css";
import own from "./Suppliers.module.css";

const styles = { ...stores, ...own };

const emptyLine = (): ManualLineText => ({
  description: "",
  ref: "",
  quantity: "1",
  unitPrice: "",
});

interface Props {
  /** The suppliers a purchase can be typed for (the active ones). */
  suppliers: SupplierData[];
  /** The one the list is filtered by, if any. */
  defaultSupplierId?: string;
  onCreated: (order: SupplierOrder) => void;
  onClose: () => void;
}

/**
 * «Nuevo pedido»: an order typed by hand, from the supplier that has a
 * website or from any other. Prices are before tax; the VAT is what Finanzas
 * counts as paid on it.
 */
export function ManualOrderForm({
  suppliers,
  defaultSupplierId,
  onCreated,
  onClose,
}: Props) {
  const [supplierId, setSupplierId] = useState(
    defaultSupplierId || suppliers[0]?.id || "",
  );
  const [reference, setReference] = useState("");
  const [date, setDate] = useState("");
  const [vat, setVat] = useState("21");
  const [shipping, setShipping] = useState("");
  const [lines, setLines] = useState<ManualLineText[]>([emptyLine()]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const vatPct =
    parseAmount(vat, 2) === null ? null : Number(parseAmount(vat, 2));
  const blocker =
    (!supplierId
      ? "Elige el proveedor. Si no está, créalo antes en Proveedores."
      : undefined) ??
    (vatPct === null || vatPct > 100
      ? "Revisa el IVA: de 0 a 100."
      : undefined) ??
    manualProblem(reference, lines, shipping);
  const totals = manualTotals(lines, shipping, vatPct ?? 0);
  const set = (i: number, change: Partial<ManualLineText>) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, ...change } : l)));

  /** «Subir factura»: the PDF or photo is read with AI and fills the form, which is then checked and saved. */
  const read = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) return setProblem("El archivo no puede pasar de 10 MB.");
    setReading(true);
    setProblem(null);
    setReadNote(null);
    try {
      const form = new FormData();
      form.append("file", f);
      const res = await apiFetch(`${API_URL}/purchase-invoices/read`, { method: "POST", body: form });
      if (!res.ok) return setProblem(await errorMessage(res, "No se ha podido leer la factura."));
      const inv = (await res.json()) as {
        provider: string | null;
        number: string | null;
        invoiceDate: string | null;
        lines: { description: string; ref: string | null; quantity: number; unitCost: string }[];
      };
      if (inv.number) setReference(inv.number);
      if (inv.invoiceDate) setDate(inv.invoiceDate);
      if (inv.lines.length)
        setLines(
          inv.lines.map((l) => ({
            description: l.description,
            ref: l.ref ?? "",
            quantity: String(l.quantity),
            unitPrice: l.unitCost.replace(".", ","),
          })),
        );
      const match = inv.provider && suppliers.find((x) => x.name.toLowerCase() === inv.provider!.toLowerCase());
      if (match) setSupplierId(match.id);
      setReadNote(
        `Leída${inv.provider ? ` (${inv.provider})` : ""}: ${inv.lines.length === 1 ? "1 línea" : `${inv.lines.length} líneas`}. Revisa el proveedor, el envío y el IVA, que no se leen.`,
      );
    } catch {
      setProblem("No se ha podido leer la factura: se ha perdido la conexión.");
    } finally {
      setReading(false);
      if (file.current) file.current.value = "";
    }
  };

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/supplier-orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierId,
          reference: reference.trim(),
          orderDate: date || null,
          vatPct,
          ...(parseAmount(shipping, 2)
            ? { shipping: parseAmount(shipping, 2) }
            : {}),
          lines: lines.map((l) => ({
            description: l.description.trim(),
            ref: l.ref.trim() || null,
            quantity: Number(l.quantity),
            unitPrice: parseAmount(l.unitPrice, 4),
          })),
        }),
      });
      if (!res.ok)
        return setProblem(
          await errorMessage(res, "No se ha podido guardar el pedido."),
        );
      onCreated((await res.json()) as SupplierOrder);
    } catch {
      setProblem(
        "No se ha podido guardar el pedido. Comprueba la conexión a internet.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className={styles.card} aria-label="Nuevo pedido">
      <header className={styles.cardHead}>
        <h2 className={styles.cardTitle}>Nuevo pedido</h2>
        <button
          type="button"
          className={styles.close}
          onClick={onClose}
          aria-label="Cerrar"
        >
          <X size={18} aria-hidden />
        </button>
      </header>

      <section className={styles.section} aria-label="Importar factura">
        <input
          ref={file}
          type="file"
          hidden
          accept="application/pdf,image/jpeg,image/png"
          aria-label="Archivo de la factura"
          onChange={(e) => void read(e.target.files?.[0])}
        />
        <div className={styles.syncRow}>
          <Button variant="secondary" size="sm" loading={reading} loadingText="Leyendo la factura…" onClick={() => file.current?.click()}>
            Subir factura (PDF o foto)
          </Button>
          <span className={styles.muted}>Se rellena sola con IA; la revisas antes de guardar.</span>
        </div>
        {readNote && (
          <p className={styles.muted} role="status">
            {readNote}
          </p>
        )}
      </section>

      <section className={styles.section} aria-label="Datos del pedido">
        <label className={styles.select}>
          <span>Proveedor</span>
          <select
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
        <div className={styles.pair}>
          <TextField
            label="Nº de factura o de pedido"
            required
            maxLength={40}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            hint="Se guarda una sola vez por proveedor: así no se cuenta dos veces."
          />
          <DatePicker label="Fecha" value={date} onChange={setDate} />
        </div>
        <div className={styles.pair}>
          <TextField
            label="Envío (sin IVA)"
            inputMode="decimal"
            maxLength={12}
            placeholder="0,00"
            value={shipping}
            onChange={(e) => setShipping(e.target.value)}
          />
          <TextField
            label="IVA (%)"
            inputMode="decimal"
            maxLength={6}
            value={vat}
            onChange={(e) => setVat(e.target.value)}
            hint="21 en España; 0 si el proveedor no lo cobra."
          />
        </div>
      </section>

      <section className={styles.section} aria-label="Líneas">
        <h3 className={styles.subTitle}>Líneas (precios sin IVA)</h3>
        {lines.map((l, i) => (
          <div key={i} className={styles.lineGrid}>
            <TextField
              label="Producto"
              maxLength={150}
              value={l.description}
              onChange={(e) => set(i, { description: e.target.value })}
            />
            <TextField
              label="Ref."
              maxLength={40}
              value={l.ref}
              onChange={(e) => set(i, { ref: e.target.value })}
            />
            <TextField
              label="Cant."
              inputMode="numeric"
              maxLength={6}
              value={l.quantity}
              onChange={(e) => set(i, { quantity: e.target.value })}
            />
            <TextField
              label="Precio ud."
              inputMode="decimal"
              maxLength={13}
              placeholder="0,00"
              value={l.unitPrice}
              onChange={(e) => set(i, { unitPrice: e.target.value })}
            />
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Quitar la línea ${i + 1}`}
              disabledReason={
                lines.length === 1 ? "El pedido necesita una línea" : undefined
              }
              onClick={() => setLines(lines.filter((_, j) => j !== i))}
            >
              Quitar
            </Button>
          </div>
        ))}
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setLines([...lines, emptyLine()])}
          >
            Añadir línea
          </Button>
        </div>
        <p className={styles.totals} role="status">
          Base {formatEur(totals.net)} · IVA {formatEur(totals.vat)} ·{" "}
          <strong>Total {formatEur(totals.gross)}</strong>
        </p>
      </section>

      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
      <div className={styles.saveBar}>
        <Button
          variant="primary"
          loading={busy}
          loadingText="Guardando…"
          disabledReason={blocker}
          onClick={() => void save()}
        >
          Guardar pedido
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </aside>
  );
}
