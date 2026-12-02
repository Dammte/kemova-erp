"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { API_URL, apiFetch } from "@/lib/api";
import { costRunLine, type CostStatus } from "./supplierCosts";
import styles from "./Inventory.module.css";

/**
 * «Actualizar costes»: reads today's price of every part with a supplier
 * reference (it also runs every night). Prices are only suggested from it.
 */
export function SupplierCostsButton() {
  const [status, setStatus] = useState<CostStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch(`${API_URL}/supplier-costs`);
    if (!res.ok) throw new Error(String(res.status));
    const s = (await res.json()) as CostStatus;
    setStatus(s);
    return s;
  }, []);

  useEffect(() => {
    load().catch(() => setStatus(null));
  }, [load]);

  // While it runs, ask every few seconds how it goes.
  const running = status?.running ?? false;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      load().catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [running, load]);

  const start = async () => {
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/supplier-costs`, { method: "POST" });
      if (!res.ok && res.status !== 409) {
        const msg = ((await res.json().catch(() => ({}))) as { message?: string }).message;
        setProblem(msg ?? "No se han podido actualizar los costes. Reintenta.");
        return;
      }
      await load();
    } catch {
      setProblem("No se han podido actualizar los costes. Comprueba la conexión.");
    }
  };

  if (!status) return null;
  const line = costRunLine(status);
  return (
    <div className={styles.costs}>
      <Button
        variant="secondary"
        size="sm"
        loading={running}
        loadingText="Actualizando…"
        disabledReason={status.parts === 0 ? "Ninguna pieza tiene aún su referencia en el proveedor." : undefined}
        onClick={start}
      >
        Actualizar costes
      </Button>
      {line && <span className={styles.muted}>{line}</span>}
      {problem && (
        <span role="alert" className={styles.error}>
          {problem}
        </span>
      )}
    </div>
  );
}
