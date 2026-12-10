"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Page, PageHeader, StatusChip, TextField, type OrderStatus } from "@/components/ui";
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

const RECENT_KEY = "kemova.locate.recent";

/** The codes looked up last on this computer, newest first, at most 5. */
export function pushRecentCode(list: readonly string[], code: string): string[] {
  return [code, ...list.filter((c) => c !== code)].slice(0, 5);
}

function readRecent(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((c): c is string => typeof c === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}

/**
 * «Localizar reparación» (Daniel, 2026-12-06): a store or the owner types the
 * code a customer gives at the counter and sees the repair at once. Only the
 * stores the account may see are searched.
 */
export function LocateRepair() {
  const [code, setCode] = useState("");
  const [found, setFound] = useState<LocatedOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missed, setMissed] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const ready = code.trim().length >= 3;

  useEffect(() => setRecent(readRecent()), []);

  const search = async (query: string) => {
    if (query.trim().length < 3 || loading) return;
    setError(null);
    setMissed(null);
    setFound(null);
    setLoading(true);
    try {
      const res = await apiFetch(`${API_URL}/tracking/locate?code=${encodeURIComponent(query.trim())}`);
      if (!res.ok) {
        if (res.status === 404) setMissed(query.trim());
        setError(await errorMessage(res, "No se ha podido buscar. Vuelve a probar."));
        return;
      }
      const order = (await res.json()) as LocatedOrder;
      setFound(order);
      setRecent((list) => {
        const next = pushRecentCode(list, order.code);
        try {
          localStorage.setItem(RECENT_KEY, JSON.stringify(next));
        } catch {
          // A full or blocked storage only loses the list.
        }
        return next;
      });
    } catch {
      setError("No se pudo conectar con el servidor. Revisa la conexión a internet.");
    } finally {
      setLoading(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void search(code);
  };

  return (
    <Page width="narrow">
      <PageHeader
        title="Localizar reparación"
        meta="Escribe el código que te da el cliente (está en su resguardo) y pulsa Intro."
      />
      <form onSubmit={submit} className={styles.form} noValidate>
        <TextField
          label="Código de la reparación"
          className={styles.big}
          placeholder="MP-0142"
          autoComplete="off"
          autoCapitalize="characters"
          autoFocus
          maxLength={20}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          suffix={
            <Button
              type="submit"
              size="sm"
              variant="primary"
              loading={loading}
              loadingText="Buscando…"
              disabledReason={ready ? undefined : "Escribe el código."}
              aria-label="Buscar"
            >
              Intro
            </Button>
          }
        />
      </form>

      {recent.length > 0 && !found && (
        <div className={styles.recent}>
          <span className={styles.recentTitle}>Consultadas hace poco</span>
          {recent.map((c) => (
            <button
              key={c}
              type="button"
              className={styles.chip}
              onClick={() => {
                setCode(c);
                void search(c);
              }}
            >
              {c}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div role="alert" className={styles.alert}>
          <p>{error}</p>
          {missed && (
            <Link href={`/ordenes?tab=all&q=${encodeURIComponent(missed)}`} className={styles.open}>
              Buscar «{missed}» en las órdenes
            </Link>
          )}
        </div>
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
              <dt>Lo siguiente</dt>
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
    </Page>
  );
}
