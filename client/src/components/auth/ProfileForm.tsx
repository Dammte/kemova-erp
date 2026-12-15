"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, TextField } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { useAuth } from "./AuthProvider";
import { AuthCard, authStyles as styles } from "./AuthLayout";

/**
 * «Mi cuenta» (Daniel, 2026-12-15): any user changes their own name and email.
 * The email is also the login, so changing it asks for the current password.
 */
export function ProfileForm() {
  const { user, refresh } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);
  if (!user) return null;

  const emailChanged = email.trim().toLowerCase() !== user.email;
  const nameChanged = fullName.trim() !== user.fullName;
  const problem =
    fullName.trim().length < 3
      ? "El nombre necesita al menos 3 letras."
      : !email.includes("@")
        ? "Escribe un email válido."
        : emailChanged && !password
          ? "Para cambiar el email escribe tu contraseña actual."
          : !emailChanged && !nameChanged
            ? "No has cambiado nada."
            : undefined;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem) return;
    setError(null);
    setDone(false);
    setSaving(true);
    try {
      const res = await apiFetch(`${API_URL}/auth/me`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(nameChanged ? { fullName: fullName.trim() } : {}),
          ...(emailChanged ? { email: email.trim(), currentPassword: password } : {}),
        }),
      });
      if (!res.ok) {
        setError(await errorMessage(res, "No se han guardado los cambios."));
        return;
      }
      setPassword("");
      setDone(true);
      await refresh();
    } catch {
      setError("No se pudo conectar con el servidor. Revisa la conexión a internet.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AuthCard title="Mi cuenta" className={styles.inline}>
      <form onSubmit={submit} className={styles.form} noValidate>
        {error && (
          <p role="alert" className={styles.alert}>
            {error}
          </p>
        )}
        {done && (
          <p role="status" className={styles.success}>
            Cambios guardados.
          </p>
        )}
        <TextField label="Nombre y apellidos" autoComplete="name" maxLength={100} value={fullName} onChange={(e) => setFullName(e.target.value)} />
        <TextField label="Email" type="email" autoComplete="email" maxLength={100} value={email} onChange={(e) => setEmail(e.target.value)} />
        {emailChanged && (
          <TextField
            label="Contraseña actual"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
        <Button type="submit" variant="primary" size="lg" className={styles.submit} loading={saving} loadingText="Guardando…" disabledReason={saving ? undefined : problem}>
          Guardar
        </Button>
        <p>
          <Link href="/cuenta/contrasena">Cambiar contraseña y cerrar otras sesiones</Link>
        </p>
      </form>
    </AuthCard>
  );
}
