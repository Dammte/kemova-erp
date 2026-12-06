"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button, StatusChip, TextField, type OrderStatus } from "@/components/ui";
import { LOCATION_LABEL, type OrderLocation } from "@/components/orders/orderDetail";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import styles from "./LocateRepair.module.css";

/** GET /api/tracking/locate. */
export interface LocatedOrder {
  id: string;
  code: string;
  status: OrderStatus;
  location: OrderLocation | null;
  label: string;
  detail: string;
  device: string | null;
  clientName: string;
  storeName: string;
  receivedAt: string;
  deliveredAt: string | null;
}

const day = (iso: string) =>
  new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(iso));

/**
 * «Localizar reparación» (Daniel, 2026-12-06): a store or the owner types the
 * code a customer gives at the counter and sees the repair at once. Only the
 * stores the account may see are searched.
 */
export function LocateRepair() {
  const [code, setCode] = useState("");
  const [found, setFound] = useState<LocatedOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const ready = code.trim().length >= 3;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || loading) return;
    setError(null);
    setFound(null);
    setLoading(true);
    try {
      const res = await apiFetch(`${API_URL}/tracking/locate?code=${encodeURIComponent(code.trim())}`);
      if (!res.ok) {
        setError(await errorMessage(res, "No se ha podido buscar. Vuelve a probar."));
        return;
      }
      setFound((await res.json()) as LocatedOrder);
    } catch {
      setError("No se pudo conectar con el servidor. Revisa la conexión a internet.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Localizar reparación</h1>
      <p className={styles.lead}>Escribe el código que te da el cliente (está en su resguardo).</p>
      <form onSubmit={submit} className={styles.form} noValidate>
        <TextField
          label="Código de la reparación"
          placeholder="MP-0142"
          autoComplete="off"
          autoCapitalize="characters"
          autoFocus
          maxLength={20}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <Button
          type="submit"
          variant="primary"
          loading={loading}
          loadingText="Buscando…"
          disabledReason={ready ? undefined : "Escribe el código."}
        >
          Buscar
        </Button>
      </form>

      {error && (
        <p role="alert" className={styles.alert}>
          {error}
        </p>
      )}

      {found && (
        <section className={styles.result} aria-label={`Reparación ${found.code}`} role="status">
          <div className={styles.head}>
            <span className={styles.code}>{found.code}</span>
            <StatusChip status={found.status} />
          </div>
          <p className={styles.device}>
            {found.device ?? "Equipo sin modelo"} · {found.clientName}
          </p>
          <dl className={styles.facts}>
            {found.location && (
              <div>
                <dt>Dónde está</dt>
                <dd>{LOCATION_LABEL[found.location]}</dd>
              </div>
            )}
            <div>
              <dt>Entrada</dt>
              <dd>{day(found.receivedAt)}</dd>
            </div>
            {found.deliveredAt && (
              <div>
                <dt>Entregada</dt>
                <dd>{day(found.deliveredAt)}</dd>
              </div>
            )}
            <div>
              <dt>Tienda</dt>
              <dd>{found.storeName}</dd>
            </div>
            <div>
              <dt>Qué decirle al cliente</dt>
              <dd>
                {found.label}. {found.detail}
              </dd>
            </div>
          </dl>
          <Link href={`/ordenes?orden=${found.id}`} className={styles.open}>
            Abrir orden
          </Link>
        </section>
      )}
    </div>
  );
}
