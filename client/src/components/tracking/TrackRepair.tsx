"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Button, TextField } from "@/components/ui";
import { API_URL } from "@/lib/api";
import { AuthLayout, authStyles } from "@/components/auth/AuthLayout";
import styles from "./TrackRepair.module.css";

/** POST /api/tracking. */
export interface TrackedRepair {
  code: string;
  status: string;
  label: string;
  detail: string;
  device: string | null;
  receivedAt: string;
  deliveredAt: string | null;
  store: { name: string; phone: string | null; address: string | null };
}

/** Digits typed, whatever spaces or prefix come with them. */
const phoneDigits = (raw: string) => raw.replace(/\D/g, "").length;

const day = (iso: string) =>
  new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", year: "numeric" }).format(
    new Date(iso),
  );

/**
 * «Localiza mi reparación», public: the code on the receipt and the whole
 * phone left at the store show how the repair goes (Daniel, 2026-12-06: the
 * last 4 digits confused customers). Spaces and +34 are fine.
 */
export function TrackRepair() {
  const [code, setCode] = useState("");
  const [phone, setPhone] = useState("");
  const [found, setFound] = useState<TrackedRepair | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const ready = code.trim().length >= 3 && phoneDigits(phone) >= 9;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || loading) return;
    setError(null);
    setFound(null);
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/tracking`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim(), phone: phone.trim() }),
      });
      if (res.status === 429) {
        setError("Demasiados intentos. Prueba más tarde o llama a tu tienda.");
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
        const message = Array.isArray(body?.message) ? body.message[0] : body?.message;
        setError(message ?? "No se ha podido consultar. Vuelve a probar.");
        return;
      }
      setFound((await res.json()) as TrackedRepair);
    } catch {
      setError("No se pudo conectar con el servidor. Revisa la conexión a internet.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout title="Localiza tu reparación" lead="Los datos están en tu resguardo.">
      {!found && (
        <form onSubmit={submit} className={authStyles.form} noValidate>
          {error && (
            <p role="alert" className={authStyles.alert}>
              {error}
            </p>
          )}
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
          <TextField
            label="Teléfono"
            hint="El que diste al dejar el equipo. Con o sin espacios y +34."
            placeholder="611 22 33 44"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={25}
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/[^\d\s+().-]/g, ""))}
          />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className={authStyles.submit}
            loading={loading}
            loadingText="Buscando…"
            disabledReason={ready ? undefined : "Escribe el código y el teléfono completo."}
          >
            Ver estado
          </Button>
        </form>
      )}

      {found && (
        <section className={styles.result} aria-label={`Reparación ${found.code}`} role="status">
          <p className={styles.code}>
            {found.code}
            {found.device ? ` · ${found.device}` : ""}
          </p>
          <p className={styles.kicker}>Estado</p>
          <p className={styles.label}>{found.label}</p>
          <p className={styles.detail}>{found.detail}</p>
          <dl className={styles.facts}>
            <div>
              <dt>Entrada</dt>
              <dd>{day(found.receivedAt)}</dd>
            </div>
            {found.deliveredAt && (
              <div>
                <dt>Recogido</dt>
                <dd>{day(found.deliveredAt)}</dd>
              </div>
            )}
            <div>
              <dt>Tienda</dt>
              <dd>
                {found.store.name}
                {found.store.address && ` · ${found.store.address}`}
              </dd>
            </div>
          </dl>
          <div className={styles.actions}>
            {found.store.phone && (
              <a className={styles.call} href={`tel:${found.store.phone.replace(/\s/g, "")}`}>
                Llamar a {found.store.name} · {found.store.phone}
              </a>
            )}
            <Button
              variant="ghost"
              onClick={() => {
                setFound(null);
                setCode("");
                setPhone("");
              }}
            >
              Otra reparación
            </Button>
          </div>
        </section>
      )}

      <Link href="/login" className={authStyles.link}>
        Acceso para tiendas
      </Link>
    </AuthLayout>
  );
}
