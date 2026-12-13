"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button, Page as PageLayout, PageHeader } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import {
  KIND_LABEL,
  KINDS,
  TRASH_PAGE_SIZE,
  deletedLine,
  listUrl,
  openHref,
  erasedText,
  restoredText,
  type TrashItem,
  type TrashKind,
  type TrashPage as Page,
} from "./trash";
import styles from "./Trash.module.css";

/** Design R2 3.10: partners only, like the menu entry. */
export function TrashPage() {
  const { user } = useAuth();
  if (user && user.role !== "SUPER_ADMIN") {
    return (
      <PageLayout>
        <div className={styles.empty}>
          <p>
            <strong>Sin permiso.</strong> La papelera la gestiona el administrador.
          </p>
          <Link href="/panel" className={styles.link}>
            Volver al Panel
          </Link>
        </div>
      </PageLayout>
    );
  }
  return <Trash />;
}

function Trash() {
  const [kind, setKind] = useState<TrashKind | null>(null);
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [restored, setRestored] = useState<TrashItem | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [erased, setErased] = useState<string | null>(null);

  // The search waits until typing stops.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(typed);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [typed]);

  useEffect(() => {
    let live = true;
    setFailed(false);
    apiFetch(listUrl(kind, q, page))
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as Page;
        if (live) setData(body);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [kind, q, page, reload]);

  const restore = async (item: TrashItem) => {
    setBusy(item.id);
    setProblem(null);
    setRestored(null);
    try {
      const res = await apiFetch(
        `${API_URL}/trash/${item.kind}/${item.id}/restore`,
        { method: "POST" },
      );
      if (!res.ok) {
        setProblem(
          await errorMessage(res, `No se ha podido restaurar ${item.title}.`),
        );
      } else {
        setRestored(item);
      }
    } catch {
      setProblem(
        `No se ha podido restaurar ${item.title}: revisa la conexión y vuelve a intentarlo.`,
      );
    } finally {
      setBusy(null);
      setReload((n) => n + 1);
    }
  };

  // Daniel, 2026-12-13: erase for good something made by mistake, after a
  // second click; the server refuses what money, invoices or shipments use.
  const purge = async (item: TrashItem) => {
    setBusy(item.id);
    setProblem(null);
    setRestored(null);
    setErased(null);
    try {
      const res = await apiFetch(`${API_URL}/trash/${item.kind}/${item.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setProblem(
          await errorMessage(res, `No se ha podido eliminar ${item.title}.`),
        );
      } else {
        setErased(erasedText(item));
      }
    } catch {
      setProblem(
        `No se ha podido eliminar ${item.title}: revisa la conexión y vuelve a intentarlo.`,
      );
    } finally {
      setBusy(null);
      setAsking(null);
      setReload((n) => n + 1);
    }
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / TRASH_PAGE_SIZE)) : 1;
  const filtered = kind !== null || q.trim() !== "";

  return (
    <PageLayout label="Papelera">
      <PageHeader
        title="Papelera"
        meta={data && !filtered ? `${data.total} ${data.total === 1 ? "elemento" : "elementos"}` : undefined}
      />
      <div className={styles.toolbar}>
        <input
          type="search"
          className={styles.search}
          placeholder="Buscar por número, nombre o SKU…"
          aria-label="Buscar en la papelera"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <div className={styles.filters} role="group" aria-label="Tipo">
          {[[null, "Todo"] as const, ...KINDS].map(([k, label]) => (
            <button
              key={label}
              type="button"
              className={styles.filter}
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                setPage(1);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {restored && (
        <p className={styles.ok} role="status">
          {restoredText(restored)}{" "}
          <Link href={openHref(restored)} className={styles.link}>
            Abrir
          </Link>
        </p>
      )}
      {erased && (
        <p className={styles.ok} role="status">
          {erased}
        </p>
      )}
      {problem && (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      )}

      {failed && !data ? (
        <p className={styles.error} role="alert">
          No se ha podido cargar la papelera.{" "}
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => setReload((n) => n + 1)}
          >
            Reintentar
          </button>
        </p>
      ) : !data ? (
        <p className={styles.muted}>Cargando…</p>
      ) : data.items.length === 0 ? (
        <div className={styles.empty}>
          <p>
            {filtered
              ? "No hay nada eliminado que coincida."
              : "La papelera está vacía. Las órdenes, clientes y repuestos eliminados aparecen aquí y se pueden restaurar."}
          </p>
        </div>
      ) : (
        <ul className={styles.list}>
          {data.items.map((item) => (
            <li key={`${item.kind}-${item.id}`} className={styles.item}>
              <span className={styles.kind}>{KIND_LABEL[item.kind]}</span>
              <div className={styles.text}>
                <p>
                  <strong>{item.title}</strong>
                  {item.detail && (
                    <span className={styles.muted}> · {item.detail}</span>
                  )}
                </p>
                <p className={styles.muted}>{deletedLine(item)}</p>
              </div>
              {asking === item.id ? (
                <div className={styles.confirm} role="group" aria-label={`Eliminar ${item.title}`}>
                  <p>¿Eliminar {item.title} para siempre? No se puede deshacer.</p>
                  <Button
                    size="sm"
                    variant="danger"
                    loading={busy === item.id}
                    loadingText="Eliminando…"
                    onClick={() => void purge(item)}
                  >
                    Sí, eliminar
                  </Button>
                  <Button size="sm" onClick={() => setAsking(null)}>
                    Cancelar
                  </Button>
                </div>
              ) : (
                <>
                  <Button
                    size="sm"
                    loading={busy === item.id}
                    loadingText="Restaurando…"
                    aria-label={`Restaurar ${item.title}`}
                    onClick={() => void restore(item)}
                  >
                    Restaurar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Eliminar definitivamente ${item.title}`}
                    onClick={() => {
                      setProblem(null);
                      setAsking(item.id);
                    }}
                  >
                    Eliminar…
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {data && pages > 1 && (
        <div className={styles.pager}>
          <Button
            size="sm"
            disabledReason={page <= 1 ? "Es la primera página." : undefined}
            onClick={() => setPage((p) => p - 1)}
          >
            Anterior
          </Button>
          <span className={styles.muted}>
            Página {page} de {pages}
          </span>
          <Button
            size="sm"
            disabledReason={page >= pages ? "Es la última página." : undefined}
            onClick={() => setPage((p) => p + 1)}
          >
            Siguiente
          </Button>
        </div>
      )}

      <p className={styles.muted}>
        Al restaurar, una orden vuelve con su número, su historial y sus cobros.
        «Eliminar…» la borra para siempre, y solo si no tiene cobros, factura,
        envíos ni piezas gastadas; un cliente, solo si no tiene órdenes.
      </p>
    </PageLayout>
  );
}
