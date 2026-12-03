"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, TextField } from "@/components/ui";
import { API_URL, apiFetch, onSessionEnds, sessionEndsAt, setReAuth } from "@/lib/api";
import styles from "./SessionWatch.module.css";

/** How long before the end the warning shows (Daniel, 2026-12-03: «Aviso y contraseña»). */
export const WARN_MS = 5 * 60 * 1000;

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

type Mode = "none" | "warn" | "password";

/**
 * Five minutes before the session ends: «Seguir conectado». Once it has ended
 * (or a call finds it ended): the password only, in a window over the page,
 * so whatever was being typed is still there afterwards and the call that
 * failed is repeated.
 */
export function SessionWatch({ email, onLeave }: { email: string; onLeave: () => void }) {
  const [endsAt, setEndsAt] = useState<number | null>(() => sessionEndsAt());
  const [now, setNow] = useState(() => Date.now());
  const [asked, setAsked] = useState(false);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The prompt a failed call is waiting on.
  const waiting = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => onSessionEnds(setEndsAt), []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    setReAuth(
      () =>
        new Promise<boolean>((resolve) => {
          waiting.current = resolve;
          setAsked(true);
        }),
    );
    return () => setReAuth(null);
  }, []);

  const left = endsAt === null ? Infinity : endsAt - now;
  const mode: Mode = asked || left <= 0 ? "password" : left <= WARN_MS ? "warn" : "none";

  const stay = async () => {
    setBusy(true);
    // Any call moves the idle limit; the 30-day one needs the password.
    await apiFetch(`${API_URL}/auth/me`).catch(() => undefined);
    setBusy(false);
    const next = sessionEndsAt();
    if (next !== null && next - Date.now() <= WARN_MS) setAsked(true);
  };

  const finish = (ok: boolean) => {
    waiting.current?.(ok);
    waiting.current = null;
    setAsked(false);
    setPassword("");
    setProblem(null);
  };

  const signIn = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) return setProblem("Escribe tu contraseña.");
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        setProblem(res.status === 429 ? "Demasiados intentos. Espera un minuto." : "La contraseña no es correcta.");
        return;
      }
      // The new session's end, before the waiting call is repeated.
      await apiFetch(`${API_URL}/auth/me`).catch(() => undefined);
      finish(true);
    } catch {
      setProblem("No hay conexión con el servidor. Prueba otra vez.");
    } finally {
      setBusy(false);
    }
  };

  const leave = () => {
    if (waiting.current) finish(false);
    onLeave();
  };

  if (mode === "none") return null;
  if (mode === "warn") {
    return (
      <div className={styles.warn} role="alertdialog" aria-labelledby="session-warn">
        <p id="session-warn">
          Tu sesión caduca en <strong>{mmss(left)}</strong>.
        </p>
        <Button size="sm" variant="primary" loading={busy} loadingText="Renovando…" onClick={() => void stay()}>
          Seguir conectado
        </Button>
      </div>
    );
  }
  return (
    <>
      <div className={styles.backdrop} aria-hidden />
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="session-title">
        <h2 id="session-title" className={styles.title}>
          Tu sesión ha caducado
        </h2>
        <p>Escribe tu contraseña para seguir donde lo dejaste. Lo que tenías escrito sigue en la página.</p>
        <form onSubmit={signIn} className={styles.form} noValidate>
          <p className={styles.muted}>{email}</p>
          <TextField
            label="Contraseña"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            error={problem ?? undefined}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div className={styles.actions}>
            <Button type="submit" variant="primary" loading={busy} loadingText="Entrando…">
              Seguir
            </Button>
            <Button variant="ghost" onClick={leave}>
              Salir
            </Button>
          </div>
        </form>
      </div>
    </>
  );
}
