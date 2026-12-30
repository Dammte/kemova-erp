"use client";

import { useEffect, useState } from "react";
import { Button, MoneyInput, SegmentedControl, Switch, TextField } from "@/components/ui";
import { useAuth } from "@/components/auth/AuthProvider";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { amountLine, b2bLine, ruleLabel, type CommissionType, type OrderCommission } from "./orderCommission";
import type { OrderDetail } from "./orderDetail";
import styles from "./OrderPanel.module.css";

const TYPES = [
  { value: "fixed", label: "Importe fijo" },
  { value: "percent", label: "Porcentaje" },
] as const;

/**
 * The partner store's commission on this order (Daniel, 2026-12-06): the
 * store's by default, and optionally this order's own. Owner only.
 */
export function CommissionBlock({ order, onChanged }: { order: OrderDetail; onChanged?: () => void }) {
  const { user } = useAuth();
  const owner = user?.role === "SUPER_ADMIN";
  const [data, setData] = useState<OrderCommission | null>(null);
  const [editing, setEditing] = useState(false);
  const [type, setType] = useState<CommissionType>("fixed");
  const [value, setValue] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Daniel, 2026-12-15: an order the store runs for itself stays out of the accounts.
  const [internal, setInternal] = useState(order.internalUse ?? false);
  useEffect(() => setInternal(order.internalUse ?? false), [order.internalUse]);
  const url = `${API_URL}/service-orders/${order.id}/commission`;

  useEffect(() => {
    if (!owner) return;
    let live = true;
    void apiFetch(url)
      .then(async (res) => (res.ok ? ((await res.json()) as OrderCommission) : null))
      .catch(() => null)
      .then((c) => live && setData(c));
    return () => {
      live = false;
    };
  }, [owner, url, order.status, order.amountPaid]);

  if (!owner || !data?.partner) return null;

  const save = async (body: { type: CommissionType | null; value?: number }) => {
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido cambiar la comisión."));
        return;
      }
      setData((await res.json()) as OrderCommission);
      setEditing(false);
      onChanged?.();
    } catch {
      setProblem("No se ha podido cambiar la comisión. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };
  const setInternalUse = async (next: boolean) => {
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${order.id}/internal-use`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ internalUse: next }),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido cambiar la marca."));
        return;
      }
      setInternal(next);
      onChanged?.();
    } catch {
      setProblem("No se ha podido cambiar la marca. Comprueba la conexión.");
    }
  };
  const startEditing = () => {
    const rule = data.override ?? data.store;
    setType(rule?.type ?? "fixed");
    setValue(rule ? Number(rule.value) : null);
    setProblem(null);
    setEditing(true);
  };
  const tooHigh = type === "percent" && (value ?? 0) > 100;
  const line = amountLine(data);
  const b2b = data.pricingModel === "b2b";

  return (
    <section className={styles.commission} aria-label="Comisión de la tienda">
      <div className={styles.blockHead}>
        <h3 className={styles.commissionTitle}>{b2b ? "Precio B2B de la tienda" : "Comisión de la tienda"}</h3>
        {!editing && !data.locked && !b2b && (
          <div className={styles.appointmentActions}>
            <Button size="sm" variant="ghost" onClick={startEditing}>
              Cambiar
            </Button>
            {data.override && (
              <Button size="sm" variant="ghost" loading={saving} onClick={() => void save({ type: null })}>
                Usar la de la tienda
              </Button>
            )}
          </div>
        )}
      </div>
      {editing ? (
        <>
          <SegmentedControl
            label="Tipo"
            name="commission-type"
            options={TYPES}
            value={type}
            onChange={(t) => setType(t)}
          />
          {type === "fixed" ? (
            <MoneyInput label="Importe por esta orden" value={value} onChange={setValue} />
          ) : (
            <TextField
              label="Porcentaje del precio"
              inputMode="decimal"
              suffix="%"
              value={value === null ? "" : String(value).replace(".", ",")}
              onChange={(e) => {
                const n = Number(e.target.value.replace(",", "."));
                setValue(e.target.value.trim() === "" || Number.isNaN(n) ? null : n);
              }}
              error={tooHigh ? "Como mucho 100 %" : undefined}
            />
          )}
          <div className={styles.appointmentActions}>
            <Button
              size="sm"
              variant="primary"
              loading={saving}
              disabledReason={value === null ? "Indica el valor" : tooHigh ? "Como mucho 100 %" : undefined}
              onClick={() => value !== null && void save({ type, value })}
            >
              Guardar comisión
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              No cambiar
            </Button>
          </div>
        </>
      ) : b2b ? (
        <p className={styles.muted}>{b2bLine(data)}</p>
      ) : (
        <>
          <p>
            {ruleLabel(data.applied)}
            <span className={styles.muted}>
              {data.override ? ` · solo esta orden (la de la tienda: ${ruleLabel(data.store)})` : " · la de la tienda"}
            </span>
          </p>
          {line && <p className={styles.muted}>{line}</p>}
          {data.locked && <p className={styles.muted}>{data.locked}</p>}
        </>
      )}
      <Switch
        label="Orden interna de la tienda"
        help="No cuenta en su factura, su comisión ni en Finanzas."
        checked={internal}
        onChange={(v) => void setInternalUse(v)}
      />
      {problem && (
        <span role="alert" className={styles.error}>
          {problem}
        </span>
      )}
    </section>
  );
}
