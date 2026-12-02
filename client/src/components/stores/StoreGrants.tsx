"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import type { StoreData } from "./stores";
import styles from "./Stores.module.css";

/** GET /api/stores/:id/grants. */
export interface StoreGrant {
  ownerStore: { id: string; name: string };
  canEdit: boolean;
  grantedBy: string | null;
  createdAt: string;
}

const LEVELS = [
  ["view", "Ver"],
  ["edit", "Ver y editar"],
] as const;

interface Props {
  store: StoreData;
  /** Every store, to offer the others. */
  stores: StoreData[];
}

/**
 * «Órdenes de otras tiendas»: the exceptions to the store isolation. Each
 * change is saved at once, like deactivating a store.
 */
export function StoreGrants({ store, stores }: Props) {
  const [grants, setGrants] = useState<StoreGrant[] | null>(null);
  const [owner, setOwner] = useState("");
  const [level, setLevel] = useState<"view" | "edit">("view");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const url = `${API_URL}/stores/${store.id}/grants`;

  useEffect(() => {
    let live = true;
    apiFetch(url)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((rows: StoreGrant[]) => live && setGrants(Array.isArray(rows) ? rows : []))
      .catch(() => live && setProblem("No se han podido cargar los permisos."));
    return () => {
      live = false;
    };
  }, [url]);

  const change = async (ownerId: string, canEdit: boolean | null) => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${url}/${ownerId}`, {
        method: canEdit === null ? "DELETE" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: canEdit === null ? undefined : JSON.stringify({ canEdit }),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido guardar el permiso."));
        return;
      }
      setGrants((await res.json()) as StoreGrant[]);
      setOwner("");
    } catch {
      setProblem("No se ha podido guardar. Comprueba la conexión e inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  };

  const granted = new Set(grants?.map((g) => g.ownerStore.id));
  const others = stores.filter((s) => s.id !== store.id && s.isActive && !granted.has(s.id));

  return (
    <fieldset className={styles.section}>
      <legend>Órdenes de otras tiendas</legend>
      <p className={styles.muted}>
        Solo como excepción. {store.name} verá las órdenes de la tienda elegida, con su cliente, equipo, notas e
        historial. Nunca su caja, comisiones ni usuarios, y los cobros siguen siendo de la tienda dueña.
      </p>
      {grants === null && !problem && <p className={styles.muted}>Cargando…</p>}
      {grants && grants.length > 0 && (
        <ul className={styles.grants} aria-label="Permisos concedidos">
          {grants.map((g) => (
            <li key={g.ownerStore.id}>
              <span>{g.ownerStore.name}</span>
              <select
                className={styles.select}
                aria-label={`Permiso sobre ${g.ownerStore.name}`}
                value={g.canEdit ? "edit" : "view"}
                disabled={busy}
                onChange={(e) => void change(g.ownerStore.id, e.target.value === "edit")}
              >
                {LEVELS.map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
              <Button
                variant="ghost"
                size="sm"
                disabledReason={busy ? "Guardando…" : undefined}
                aria-label={`Quitar el permiso sobre ${g.ownerStore.name}`}
                onClick={() => void change(g.ownerStore.id, null)}
              >
                Quitar
              </Button>
            </li>
          ))}
        </ul>
      )}
      {grants && others.length > 0 && (
        <div className={styles.grantAdd}>
          <select
            className={styles.select}
            aria-label="Tienda"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
          >
            <option value="">Elige una tienda…</option>
            {others.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            className={styles.select}
            aria-label="Permiso"
            value={level}
            onChange={(e) => setLevel(e.target.value as "view" | "edit")}
          >
            {LEVELS.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            loading={busy}
            disabledReason={owner ? undefined : "Elige una tienda"}
            onClick={() => void change(owner, level === "edit")}
          >
            Conceder
          </Button>
        </div>
      )}
      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
    </fieldset>
  );
}
