"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { SuppliersTabs } from "./SuppliersTabs";
import { groupByProvider, listText, type PartToBuy, type ToBuyGroup } from "./toBuy";
import styles from "./ToBuy.module.css";

/** Administrator only, like the part orders. */
export function ToBuyPage() {
  const { user } = useAuth();
  if (user && user.role !== "SUPER_ADMIN") {
    return (
      <div className={styles.page}>
        <p className={styles.empty}>
          <strong>Sin permiso.</strong> Las piezas las compra el administrador.
        </p>
      </div>
    );
  }
  return <ToBuy />;
}

/**
 * «Lista para copiar» (Daniel, 2026-12-03): the parts ordered for repairs and
 * not bought yet, by supplier, to buy them by hand on its website. Nothing is
 * sent to the supplier; «Comprada» only takes the part off this list.
 */
function ToBuy() {
  const [parts, setParts] = useState<PartToBuy[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await apiFetch(`${API_URL}/part-orders?toBuy=true`);
      if (!res.ok) throw new Error(String(res.status));
      setParts((await res.json()) as PartToBuy[]);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const bought = async (p: PartToBuy) => {
    setBusy(p.id);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/part-orders/${p.id}/purchased`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purchased: true }),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido marcar como comprada."));
        return;
      }
      setParts((list) => list?.filter((x) => x.id !== p.id) ?? null);
    } catch {
      setProblem("No se ha podido marcar como comprada: se ha perdido la conexión.");
    } finally {
      setBusy(null);
    }
  };

  const copy = async (group: ToBuyGroup) => {
    setProblem(null);
    try {
      await navigator.clipboard.writeText(listText(group));
      setCopied(group.provider);
    } catch {
      setProblem("El navegador no ha dejado copiar. Selecciona el texto de la lista y cópialo a mano.");
    }
  };

  const groups = parts ? groupByProvider(parts) : [];

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Proveedores</h1>
      <SuppliersTabs current="por-comprar" toBuy={parts?.length} />
      <p className={styles.muted}>
        Las piezas pedidas desde las órdenes que aún no has comprado. Cópialas para comprarlas en la web del proveedor y
        marca cada una como comprada: seguirá en su orden hasta que la recibas.
      </p>

      {failed ? (
        <p className={styles.error} role="alert">
          No se ha podido cargar la lista.{" "}
          <Button variant="ghost" size="sm" onClick={() => void load()}>
            Reintentar
          </Button>
        </p>
      ) : parts === null ? (
        <p className={styles.muted}>Cargando…</p>
      ) : groups.length === 0 ? (
        <p className={styles.empty}>No queda ninguna pieza por comprar.</p>
      ) : (
        groups.map((g) => (
          <section key={g.provider} className={styles.group} aria-label={g.provider}>
            <header className={styles.groupHead}>
              <h2 className={styles.groupTitle}>
                {g.provider} <span className={styles.muted}>· {g.parts.length}</span>
              </h2>
              <span>
                {copied === g.provider && (
                  <span className={styles.ok} role="status">
                    Copiada.{" "}
                  </span>
                )}
                <Button size="sm" icon={<Copy size={16} aria-hidden />} onClick={() => void copy(g)}>
                  Copiar lista
                </Button>
              </span>
            </header>
            <ul className={styles.parts}>
              {g.parts.map((p) => (
                <li key={p.id}>
                  <span className={styles.part}>
                    <span>
                      {p.quantity > 1 ? `${p.quantity} × ` : ""}
                      {p.partName}
                    </span>
                    <span className={styles.muted}>
                      {p.supplierRef ? `ref. ${p.supplierRef} · ` : ""}
                      orden{" "}
                      <Link className={styles.link} href={`/serviceOrders/${p.orderId}`}>
                        {p.orderCode}
                      </Link>
                      {p.supplierUrl && (
                        <>
                          {" · "}
                          <a className={styles.link} href={p.supplierUrl} target="_blank" rel="noopener noreferrer">
                            Ver en su web
                          </a>
                        </>
                      )}
                    </span>
                  </span>
                  <Button size="sm" loading={busy === p.id} onClick={() => void bought(p)}>
                    Comprada
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      {problem && (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
