"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { Button, TextField } from "@/components/ui";
import { API_URL } from "@/lib/api";
import { AuthLayout, authStyles as styles } from "./AuthLayout";

/** Only same-site relative paths are accepted as a post-login destination. */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/login")) {
    return "/panel";
  }
  return next;
}

// Neutral on purpose: it never tells whether the account exists.
const WRONG =
  "El usuario o la contraseña no son correctos. Revisa las mayúsculas o pide al administrador que te restablezca la contraseña.";

/** Same as the server (MAX_FAILED_LOGINS, LOCKOUT_MS). */
const MAX_FAILED_LOGINS = 5;
const LOCKED =
  "Demasiados intentos. Espera 15 minutos o pide al administrador que te restablezca la contraseña.";

interface Props {
  /** Where to go after signing in, from the `next` query parameter. */
  next: string | null;
  navigate?: (url: string) => void;
}

/** Design 3.7: sign-in on a shared counter computer. */
export function LoginForm({ next, navigate = (url) => window.location.assign(url) }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [canReset, setCanReset] = useState(false);
  // Failures in a row on this screen, per account typed. The server answers a
  // locked account exactly like a wrong password, so the count stays here and
  // never reveals whether the account exists.
  const [failures, setFailures] = useState({ login: "", count: 0 });

  useEffect(() => {
    fetch(`${API_URL}/auth/password-reset/available`)
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then((b) => setCanReset(b.available === true))
      .catch(() => setCanReset(false));
  }, []);

  const trackCapsLock = (e: KeyboardEvent<HTMLInputElement>) =>
    setCapsLock(e.getModifierState("CapsLock"));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (res.status === 429) {
        setError("Demasiados intentos. Espera un minuto y vuelve a probar.");
        return;
      }
      if (!res.ok) {
        const login = email.trim().toLowerCase();
        const count = failures.login === login ? failures.count + 1 : 1;
        setFailures({ login, count });
        setError(count >= MAX_FAILED_LOGINS ? LOCKED : WRONG);
        return;
      }
      const { user } = await res.json();
      navigate(user.mustChangePassword ? "/cuenta/contrasena" : safeNext(next));
    } catch {
      setError("No se pudo conectar con el servidor. Revisa la conexión a internet.");
    } finally {
      setLoading(false);
      setPassword("");
    }
  };

  const missing = !email.trim()
    ? "Escribe tu email o tu usuario."
    : !password
      ? "Escribe tu contraseña."
      : undefined;

  return (
    <AuthLayout title="Iniciar sesión">
      <form onSubmit={submit} className={styles.form} noValidate>
        {error && (
          <p role="alert" className={styles.alert}>
            {error}
          </p>
        )}
        <TextField
          label="Email o usuario"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label="Contraseña"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={trackCapsLock}
          onKeyUp={trackCapsLock}
          hint={capsLock ? "Bloq Mayús está activado." : undefined}
          suffix={
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
            >
              {showPassword ? "Ocultar" : "Mostrar"}
            </Button>
          }
        />
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className={styles.submit}
          loading={loading}
          loadingText="Entrando…"
          disabledReason={loading ? undefined : missing}
        >
          Entrar
        </Button>
        {canReset ? (
          <Link href="/recuperar-contrasena" className={styles.link}>
            ¿Olvidaste tu contraseña?
          </Link>
        ) : (
          <p className={styles.note}>
            ¿Has olvidado la contraseña? Pide al administrador que te la restablezca.
          </p>
        )}
        <Link href="/localiza" className={styles.link}>
          ¿Eres cliente? Localiza tu reparación
        </Link>
      </form>
    </AuthLayout>
  );
}
