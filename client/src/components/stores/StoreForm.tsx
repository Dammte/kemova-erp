"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Button, Checkbox, MoneyInput, SegmentedControl, TextField, TimeField } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import {
  commissionExample,
  commissionLabel,
  emptyStore,
  formatDay,
  orderCount,
  BILLING_LABEL,
  storeBody,
  storeDraftFrom,
  validateStore,
  type BillingPeriod,
  type CommissionChange,
  type CommissionType,
  type PricingModel,
  type StoreData,
  type StoreDraft,
  type StoreErrors,
} from "./stores";
import { StoreInvoices } from "@/components/billing/StoreInvoices";
import { StoreGrants } from "./StoreGrants";
import styles from "./Stores.module.css";

const COMMISSION_OPTIONS: { value: CommissionType | "none"; label: string }[] = [
  { value: "percent", label: "Porcentaje" },
  { value: "fixed", label: "Importe fijo" },
  { value: "none", label: "Sin comisión" },
];
const MODEL_OPTIONS: { value: PricingModel; label: string }[] = [
  { value: "commission", label: "Comisión" },
  { value: "b2b", label: "B2B" },
];
const BILLING_OPTIONS: { value: BillingPeriod; label: string }[] = [
  { value: "monthly", label: "Mensual" },
  { value: "weekly", label: "Semanal" },
  { value: "per_order", label: "Por orden" },
];

/** GET /api/users, the fields this screen needs. */
export interface StoreUser {
  id: string;
  fullName: string;
  role: "SUPER_ADMIN" | "STORE_ADMIN";
  storeId: string | null;
  isActive: boolean;
}

interface Props {
  /** The store to edit; without it the form creates one. */
  store?: StoreData;
  /** Its active store accounts. */
  accounts: StoreUser[];
  /** Every store, for «Órdenes de otras tiendas». */
  stores?: StoreData[];
  onSaved: (id: string) => void;
  onCancel: () => void;
}

/** Design R2 3.7: one store, every setting, one «Guardar». */
export function StoreForm({ store, accounts, stores = [], onSaved, onCancel }: Props) {
  const original = store ? storeDraftFrom(store) : undefined;
  const isMain = store?.isMain ?? false;
  const [d, setD] = useState<StoreDraft>(original ?? emptyStore());
  const [errors, setErrors] = useState<StoreErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<CommissionChange[]>([]);
  const [confirmOff, setConfirmOff] = useState(false);
  // What is typed in «Porcentaje», so «12,» survives until the next digit.
  const [commissionText, setCommissionText] = useState(
    d.commissionValue === null ? "" : String(d.commissionValue).replace(".", ","),
  );
  const typeCommission = (text: string) => {
    setCommissionText(text);
    const n = Number(text.replace(",", ".").trim());
    set("commissionValue", text.trim() === "" || Number.isNaN(n) ? null : n);
  };
  // The same for the low commission's percentage.
  const [lowText, setLowText] = useState(
    d.commissionLowValue === null ? "" : String(d.commissionLowValue).replace(".", ","),
  );
  const typeLow = (text: string) => {
    setLowText(text);
    const n = Number(text.replace(",", ".").trim());
    set("commissionLowValue", text.trim() === "" || Number.isNaN(n) ? null : n);
  };

  useEffect(() => {
    if (!store || store.isMain) return;
    let live = true;
    apiFetch(`${API_URL}/stores/${store.id}/commission-history`)
      .then(async (res) => res.ok && live && setHistory((await res.json()) as CommissionChange[]))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [store]);

  const set = <K extends keyof StoreDraft>(key: K, value: StoreDraft[K]) => {
    setD((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const body = storeBody(d, original, isMain);
  const dirty = !store || Object.keys(body).length > 0;
  const numbered = store ? orderCount(store) : 0;
  const prefixHint = !store || numbered === 0
    ? "Va delante del número de cada orden, por ejemplo VC-0001."
    : d.prefix.trim().toUpperCase() !== store.prefix && d.prefix.trim() !== ""
      ? `La próxima orden será ${d.prefix.trim().toUpperCase()}-${String(store.nextOrderNumber).padStart(4, "0")}; las ${numbered} anteriores conservan su código.`
      : `Ya hay ${numbered} órdenes. Si lo cambias, conservan su código y las nuevas siguen la numeración con el prefijo nuevo.`;

  const send = async (payload: Record<string, unknown>) => {
    setProblem(null);
    setSaving(true);
    try {
      const res = await apiFetch(store ? `${API_URL}/stores/${store.id}` : `${API_URL}/stores`, {
        method: store ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se han podido guardar los cambios."));
        return;
      }
      const saved = (await res.json()) as { id: string };
      onSaved(saved.id);
    } catch {
      setProblem("No se han podido guardar los cambios. Comprueba la conexión; los datos siguen aquí.");
    } finally {
      setSaving(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validateStore(d, isMain);
    setErrors(found);
    if (Object.keys(found).length) return;
    void send(body);
  };

  const example = commissionExample(d.commissionType, d.commissionValue);
  const title = store ? store.name : "Nueva tienda";

  return (
    <aside className={styles.card} aria-label={store ? `Tienda ${store.name}` : "Nueva tienda"}>
      <form onSubmit={submit} noValidate>
        <header className={styles.cardHead}>
          <h2 className={styles.cardTitle}>
            {title}
            {store && <span className={styles.prefix}>{store.prefix}</span>}
          </h2>
          {store && (
            <span className={store.isActive ? styles.ok : styles.off}>
              {store.isActive ? "Activa" : "Desactivada"}
            </span>
          )}
          <button type="button" className={styles.close} onClick={onCancel} aria-label="Cerrar">
            <X size={18} aria-hidden />
          </button>
        </header>

        <fieldset className={styles.section}>
          <legend>Datos</legend>
          <div className={styles.pair}>
            <TextField label="Nombre" required value={d.name} error={errors.name} onChange={(e) => set("name", e.target.value)} />
            <TextField label="Ciudad" required value={d.city} error={errors.city} onChange={(e) => set("city", e.target.value)} />
          </div>
          <TextField
            label="Prefijo"
            required
            value={d.prefix}
            maxLength={4}
            error={errors.prefix}
            hint={prefixHint}
            onChange={(e) => set("prefix", e.target.value.toUpperCase())}
          />
        </fieldset>

        <fieldset className={styles.section}>
          <legend>Impresos</legend>
          <p className={styles.muted}>Salen en el ticket, la hoja de taller y la etiqueta.</p>
          <TextField label="Dirección" value={d.address} onChange={(e) => set("address", e.target.value)} />
          <div className={styles.pair}>
            <TextField label="Teléfono" value={d.phone} inputMode="tel" onChange={(e) => set("phone", e.target.value)} />
            <TextField
              label="Correo"
              type="email"
              value={d.email}
              error={errors.email}
              onChange={(e) => set("email", e.target.value)}
            />
          </div>
          <p className={styles.muted}>Datos legales · salen en el resguardo y el presupuesto; no se imprimen si están vacíos.</p>
          <div className={styles.pair}>
            <TextField label="Razón social" value={d.legalName} onChange={(e) => set("legalName", e.target.value)} />
            <TextField label="NIF" value={d.taxId} onChange={(e) => set("taxId", e.target.value.toUpperCase())} />
          </div>
        </fieldset>

        <fieldset className={styles.section}>
          <legend>Caja</legend>
          <div className={styles.trio}>
            <TimeField label="Abre" value={d.cashOpensAt} error={errors.cashOpensAt} onChange={(v) => set("cashOpensAt", v)} />
            <TimeField label="Cierra" value={d.cashClosesAt} error={errors.cashClosesAt} onChange={(v) => set("cashClosesAt", v)} />
            <MoneyInput label="Fondo inicial" value={d.cashFloat} error={errors.cashFloat} onChange={(v) => set("cashFloat", v)} />
          </div>
          <p className={styles.muted}>
            El día de caja se abre y se cierra solo. El fondo inicial solo se usa el primer día; después pasa el esperado del día anterior.
          </p>
        </fieldset>

        <fieldset className={styles.section}>
          <legend>Taller</legend>
          <TextField
            label="Días de garantía"
            type="number"
            min={90}
            inputMode="numeric"
            value={d.warrantyDays}
            error={errors.warrantyDays}
            hint="Días desde la entrega. El mínimo legal es 90."
            onChange={(e) => set("warrantyDays", e.target.value)}
          />
        </fieldset>

        {!isMain && (
          <fieldset className={styles.section}>
            <legend>Modelo de precios</legend>
            <SegmentedControl
              label="Cómo se paga la tienda"
              options={MODEL_OPTIONS}
              value={d.pricingModel}
              onChange={(v) => set("pricingModel", v)}
            />
            <p className={styles.muted}>
              {d.pricingModel === "b2b"
                ? "B2B: Kemova factura a la tienda el precio B2B de cada tarifa (más IVA). La tienda ve ese precio y el PVP recomendado, y se queda con lo que cobre por encima."
                : "Comisión: la tienda pone el precio y se queda su comisión; Kemova factura el resto."}
            </p>
            {store && d.pricingModel !== (store.pricingModel ?? "commission") && (
              <p className={styles.warn}>
                El cambio solo afecta a las órdenes nuevas: las ya creadas siguen con el modelo que tenían.
              </p>
            )}
          </fieldset>
        )}

        {!isMain && (
          <fieldset className={styles.section}>
            <legend>{d.pricingModel === "b2b" ? "Comisión de respaldo" : "Comisión de la tienda"}</legend>
            <p className={styles.muted}>
              {d.pricingModel === "b2b"
                ? "Solo se aplica a las líneas sin precio B2B (por ejemplo, una reparación escrita a mano)."
                : "Se guarda en cada orden al finalizarla; las ya finalizadas no cambian."}
            </p>
            {errors.commissionType && (
              <p className={styles.warn} role="alert">
                {errors.commissionType}
              </p>
            )}
            <SegmentedControl
              label="Tipo de comisión"
              options={COMMISSION_OPTIONS}
              value={d.commissionType ?? "none"}
              onChange={(v) => {
                const value = v === "none" ? null : v;
                set("commissionType", value);
                if (value !== d.commissionType) typeCommission("");
              }}
            />
            {d.commissionType === "percent" && (
              <TextField
                label="Porcentaje"
                inputMode="decimal"
                suffix="%"
                value={commissionText}
                error={errors.commissionValue}
                hint={example ?? undefined}
                onChange={(e) => typeCommission(e.target.value)}
              />
            )}
            {d.commissionType === "fixed" && (
              <MoneyInput
                label="Importe por equipo"
                value={d.commissionValue}
                error={errors.commissionValue}
                hint={example ?? undefined}
                onChange={(v) => set("commissionValue", v)}
              />
            )}
            {d.commissionType && (
              <Checkbox
                label="Otra comisión para reparaciones baratas"
                checked={d.commissionLowType !== null}
                onChange={() => {
                  set("commissionLowType", d.commissionLowType === null ? "percent" : null);
                  set("commissionLowBelow", null);
                  typeLow("");
                }}
              />
            )}
            {d.commissionType && d.commissionLowType && (
              <div className={styles.lowTier}>
                <MoneyInput
                  label="Si la orden cuesta menos de"
                  value={d.commissionLowBelow}
                  error={errors.commissionLowBelow}
                  onChange={(v) => set("commissionLowBelow", v)}
                />
                <SegmentedControl
                  label="Tipo de comisión reducida"
                  options={COMMISSION_OPTIONS.filter((o) => o.value !== "none")}
                  value={d.commissionLowType}
                  onChange={(v) => {
                    if (v === "none" || v === d.commissionLowType) return;
                    set("commissionLowType", v);
                    typeLow("");
                  }}
                />
                {d.commissionLowType === "percent" ? (
                  <TextField
                    label="Porcentaje reducido"
                    inputMode="decimal"
                    suffix="%"
                    value={lowText}
                    error={errors.commissionLowValue}
                    onChange={(e) => typeLow(e.target.value)}
                  />
                ) : (
                  <MoneyInput
                    label="Importe reducido por equipo"
                    value={d.commissionLowValue}
                    error={errors.commissionLowValue}
                    onChange={(v) => set("commissionLowValue", v)}
                  />
                )}
                <p className={styles.muted}>
                  Desde ese precio se aplica la comisión normal. La comisión propia de una orden sigue mandando.
                </p>
              </div>
            )}
            {history.length > 0 && (
              <div>
                <h3 className={styles.subTitle}>Historial de cambios</h3>
                <ol className={styles.history}>
                  {history.map((h) => (
                    <li key={h.id}>
                      <span>{formatDay(h.createdAt)}</span>
                      <span>{commissionLabel(h.type, h.value)}</span>
                      <span className={styles.muted}>{h.changedBy?.fullName ?? "—"}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </fieldset>
        )}

        {!isMain && (
          <fieldset className={styles.section}>
            <legend>Facturación</legend>
            <p className={styles.muted}>
              Cuándo se prepara el borrador de factura de esta tienda. La factura legal la emite Odoo.
            </p>
            <SegmentedControl
              label="Periodo de facturación"
              options={BILLING_OPTIONS}
              value={d.billingPeriod}
              onChange={(v) => set("billingPeriod", v)}
            />
            <p className={styles.muted}>{BILLING_LABEL[d.billingPeriod]}.</p>
          </fieldset>
        )}

        {store && !isMain && (
          <fieldset className={styles.section}>
            <legend>Usuario de la tienda</legend>
            {accounts.length ? (
              <ul className={styles.accounts}>
                {accounts.map((a) => (
                  <li key={a.id}>{a.fullName}</li>
                ))}
              </ul>
            ) : (
              <p className={styles.warn}>Sin usuario: nadie puede entrar en esta tienda todavía.</p>
            )}
            <Link href="/usuarios" className={styles.link}>
              {accounts.length ? "Gestionar en Usuarios" : "Crear su usuario en Usuarios"}
            </Link>
          </fieldset>
        )}

        {store && !isMain && (
          <fieldset className={styles.section}>
            <legend>Facturas emitidas</legend>
            <StoreInvoices storeId={store.id} />
          </fieldset>
        )}

        {store && !isMain && <StoreGrants store={store} stores={stores} />}

        {store && !isMain && (
          <fieldset className={styles.section}>
            <legend>{store.isActive ? "Desactivar tienda" : "Tienda desactivada"}</legend>
            {store.isActive ? (
              <>
                <p className={styles.muted}>
                  Deja de aparecer en altas y su usuario no podrá entrar. Sus órdenes se conservan.
                </p>
                {confirmOff ? (
                  <div className={styles.confirm}>
                    <span>¿Desactivar {store.name}? Se cerrarán las sesiones de su usuario.</span>
                    <Button variant="danger" size="sm" loading={saving} onClick={() => void send({ isActive: false })}>
                      Sí, desactivar
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmOff(false)}>
                      No
                    </Button>
                  </div>
                ) : (
                  <Button variant="secondary" size="sm" onClick={() => setConfirmOff(true)}>
                    Desactivar…
                  </Button>
                )}
              </>
            ) : (
              <Button variant="secondary" size="sm" loading={saving} onClick={() => void send({ isActive: true })}>
                Reactivar
              </Button>
            )}
          </fieldset>
        )}

        {problem && (
          <p role="alert" className={styles.error}>
            {problem}
          </p>
        )}
        {dirty && (
          <div className={styles.saveBar}>
            <Button type="submit" variant="primary" loading={saving} loadingText="Guardando…">
              {store ? "Guardar cambios" : "Crear tienda"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                if (!original) return onCancel();
                setD(original);
                setCommissionText(
                  original.commissionValue === null ? "" : String(original.commissionValue).replace(".", ","),
                );
                setErrors({});
              }}
            >
              {store ? "Descartar" : "Cancelar"}
            </Button>
          </div>
        )}
      </form>
    </aside>
  );
}
