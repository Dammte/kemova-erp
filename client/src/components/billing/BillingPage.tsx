"use client";

import { useEffect, useState } from "react";
import { Button, TextField } from "@/components/ui";
import { currentMonth } from "@/components/shipments/Commissions";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import {
  STATUS_LABEL,
  monthName,
  previousMonth,
  odooCsv,
  reportCsv,
  type InvoiceReport,
  type ReportLine,
  type ReportSummary,
} from "./billing";
import styles from "./Billing.module.css";

const URL_REPORTS = `${API_URL}/invoice-reports`;

const day = (iso: string) =>
  iso
    ? new Date(iso).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid" })
    : "—";

/** The sheet for the Odoo importer; says why when the store lacks its NIF. */
function OdooCsvButton({ report }: { report: InvoiceReport }) {
  const csv = odooCsv(report);
  if (csv === null) {
    return (
      <p className={styles.muted}>
        Para el CSV de Odoo falta el NIF de la tienda (Tiendas).
      </p>
    );
  }
  return (
    <Button
      variant="ghost"
      onClick={() =>
        download(`odoo-${report.store.name}-${report.month}.csv`, csv)
      }
    >
      CSV para Odoo
    </Button>
  );
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Facturación (Daniel, 2026-12-06): each partner store's month is reviewed
 * here before it goes to Odoo. Orders that do not apply are left out with a
 * reason; «Listo para Odoo» freezes it and the Odoo number closes it.
 */
export function BillingPage() {
  // Last month by default: it is the one that gets invoiced.
  const [month, setMonth] = useState(() => previousMonth(currentMonth()));
  const [reports, setReports] = useState<InvoiceReport[] | null>(null);
  const [history, setHistory] = useState<ReportSummary[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    setFailed(false);
    Promise.all([
      apiFetch(`${URL_REPORTS}?month=${month}`).then((r) =>
        r.ok ? (r.json() as Promise<InvoiceReport[]>) : null,
      ),
      apiFetch(`${URL_REPORTS}/history`).then((r) =>
        r.ok ? (r.json() as Promise<ReportSummary[]>) : [],
      ),
    ])
      .then(([list, past]) => {
        if (!live) return;
        if (!list) setFailed(true);
        setReports(list);
        setHistory(past);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [month, reload]);

  const replace = (r: InvoiceReport) => {
    setReports(
      (all) => all?.map((x) => (x.store.id === r.store.id ? r : x)) ?? null,
    );
    setReload((n) => n + 1);
  };

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <h1 className={styles.title}>Facturación</h1>
        <label className={styles.month}>
          Mes
          <input
            type="month"
            value={month}
            max={currentMonth()}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
        </label>
      </header>
      <p className={styles.muted}>
        Lo que facturas a cada tienda aliada: lo cobrado menos su comisión.
        Revísalo, quita lo que no se factura y pásalo a Odoo, que pone el número
        y la factura legal. Quitar una orden de la factura no cambia la
        liquidación: la tienda te sigue entregando ese dinero.
      </p>

      {failed && (
        <p role="alert" className={styles.error}>
          No se han podido cargar los informes. Comprueba la conexión.
        </p>
      )}
      {!reports && !failed && <p className={styles.muted}>Cargando…</p>}
      {reports?.length === 0 && (
        <p className={styles.muted}>No hay tiendas aliadas.</p>
      )}

      {reports?.map((r) => (
        <Report
          key={r.store.id}
          report={r}
          expanded={open === r.store.id || reports.length === 1}
          onToggle={() => setOpen(open === r.store.id ? null : r.store.id)}
          onChange={replace}
        />
      ))}

      {history.length > 0 && (
        <section className={styles.card} aria-labelledby="billing-history">
          <h2 id="billing-history" className={styles.cardTitle}>
            Historial
          </h2>
          <table className={styles.table} aria-label="Informes de facturación">
            <thead>
              <tr>
                <th scope="col">Mes</th>
                <th scope="col">Tienda</th>
                <th scope="col">Estado</th>
                <th scope="col">Factura de Odoo</th>
                <th scope="col" className={styles.num}>
                  A facturar
                </th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td>
                    <button
                      type="button"
                      className={styles.link}
                      onClick={() => setMonth(h.month)}
                    >
                      {monthName(h.month)}
                    </button>
                  </td>
                  <td>{h.store.name}</td>
                  <td>{STATUS_LABEL[h.status]}</td>
                  <td>{h.odooRef ?? "—"}</td>
                  <td className={styles.num}>
                    {h.toKenova ? formatEur(h.toKenova) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function Report({
  report: r,
  expanded,
  onToggle,
  onChange,
}: {
  report: InvoiceReport;
  expanded: boolean;
  onToggle: () => void;
  onChange: (r: InvoiceReport) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [odooRef, setOdooRef] = useState("");
  const status = r.status ?? "none";
  const review = r.status === "review";

  const call = async (url: string, init: RequestInit, fallback: string) => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await apiFetch(url, {
        headers: { "Content-Type": "application/json" },
        ...init,
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, fallback));
        return false;
      }
      onChange((await res.json()) as InvoiceReport);
      return true;
    } catch {
      setProblem(`${fallback} Comprueba la conexión.`);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const base = `${URL_REPORTS}/${r.id}`;

  const leaveOut = async (line: ReportLine) => {
    const ok = await call(
      `${base}/exclusions/${line.orderId}`,
      { method: "PUT", body: JSON.stringify({ reason }) },
      "No se ha podido quitar la orden.",
    );
    if (ok) {
      setLeaving(null);
      setReason("");
    }
  };

  return (
    <section
      className={styles.card}
      aria-label={`Facturación de ${r.store.name}`}
    >
      <button
        type="button"
        className={styles.head}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className={styles.cardTitle}>{r.store.name}</span>
        <span className={styles[`chip_${status}`]}>{STATUS_LABEL[status]}</span>
        <span className={styles.headSum}>
          {r.orders} {r.orders === 1 ? "orden" : "órdenes"} ·{" "}
          {formatEur(r.toKenova)}
        </span>
      </button>

      {expanded && (
        <>
          <dl className={styles.totals}>
            <div>
              <dt>Cobrado</dt>
              <dd>{formatEur(r.collected)}</dd>
            </div>
            <div>
              <dt>Comisión de la tienda</dt>
              <dd>− {formatEur(r.commission)}</dd>
            </div>
            <div className={styles.strong}>
              <dt>A facturar (IVA incluido)</dt>
              <dd>{formatEur(r.toKenova)}</dd>
            </div>
          </dl>

          {r.lines.length === 0 ? (
            <p className={styles.muted}>
              Ninguna orden entregada en {monthName(r.month)}.
            </p>
          ) : (
            <div className={styles.tableWrap}>
              <table
                className={styles.table}
                aria-label={`Órdenes de ${r.store.name}`}
              >
                <thead>
                  <tr>
                    <th scope="col">Orden</th>
                    <th scope="col">Entregada</th>
                    <th scope="col">Equipo</th>
                    <th scope="col" className={styles.num}>
                      A facturar
                    </th>
                    {review && <th scope="col">Revisión</th>}
                  </tr>
                </thead>
                <tbody>
                  {r.lines.map((l) => (
                    <tr
                      key={l.orderId}
                      className={l.excluded ? styles.out : undefined}
                    >
                      <td>{l.orderCode}</td>
                      <td>{day(l.deliveredAt)}</td>
                      <td>
                        {l.device ?? "—"}
                        {l.excluded && (
                          <span className={styles.reason}>
                            No se factura: {l.excluded.reason}
                          </span>
                        )}
                      </td>
                      <td className={styles.num}>{formatEur(l.toKenova)}</td>
                      {review && (
                        <td>
                          {l.excluded ? (
                            <button
                              type="button"
                              className={styles.link}
                              disabled={busy}
                              onClick={() =>
                                void call(
                                  `${base}/exclusions/${l.orderId}`,
                                  { method: "DELETE" },
                                  "No se ha podido volver a incluir.",
                                )
                              }
                            >
                              Volver a incluir
                            </button>
                          ) : leaving === l.orderId ? (
                            <span className={styles.leave}>
                              <TextField
                                label={`Por qué no se factura ${l.orderCode}`}
                                value={reason}
                                maxLength={200}
                                onChange={(e) => setReason(e.target.value)}
                              />
                              <Button
                                size="sm"
                                loading={busy}
                                disabledReason={
                                  reason.trim()
                                    ? undefined
                                    : "Escribe el motivo."
                                }
                                onClick={() => void leaveOut(l)}
                              >
                                Quitar
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setLeaving(null)}
                              >
                                Cancelar
                              </Button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className={styles.link}
                              onClick={() => {
                                setLeaving(l.orderId);
                                setReason("");
                              }}
                            >
                              Quitar de la factura
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {problem && (
            <p role="alert" className={styles.error}>
              {problem}
            </p>
          )}

          <div className={styles.actions}>
            {r.status === null && (
              <Button
                variant="primary"
                loading={busy}
                onClick={() =>
                  void call(
                    URL_REPORTS,
                    {
                      method: "POST",
                      body: JSON.stringify({
                        storeId: r.store.id,
                        month: r.month,
                      }),
                    },
                    "No se ha podido abrir la revisión.",
                  )
                }
              >
                Empezar la revisión
              </Button>
            )}
            {review && (
              <Button
                variant="primary"
                loading={busy}
                onClick={() =>
                  void call(
                    `${base}/ready`,
                    { method: "POST", body: "{}" },
                    "No se ha podido cerrar la revisión.",
                  )
                }
              >
                Listo para Odoo
              </Button>
            )}
            {r.status === "ready" && (
              <>
                <TextField
                  label="Número de factura de Odoo"
                  value={odooRef}
                  maxLength={120}
                  onChange={(e) => setOdooRef(e.target.value)}
                />
                <Button
                  variant="primary"
                  loading={busy}
                  disabledReason={
                    odooRef.trim()
                      ? undefined
                      : "Escribe el número que dio Odoo."
                  }
                  onClick={() =>
                    void call(
                      `${base}/registered`,
                      { method: "POST", body: JSON.stringify({ odooRef }) },
                      "No se ha podido registrar.",
                    )
                  }
                >
                  Registrar
                </Button>
                <Button
                  variant="ghost"
                  loading={busy}
                  onClick={() =>
                    void call(
                      `${base}/review`,
                      { method: "POST" },
                      "No se ha podido volver a la revisión.",
                    )
                  }
                >
                  Volver a revisión
                </Button>
              </>
            )}
            {r.status === "registered" && (
              <p className={styles.muted}>Factura de Odoo: {r.odooRef}</p>
            )}
            {r.orders > 0 && (
              <Button
                variant="ghost"
                onClick={() =>
                  download(
                    `facturacion-${r.store.name}-${r.month}.csv`,
                    reportCsv(r),
                  )
                }
              >
                Descargar Excel
              </Button>
            )}
            {r.orders > 0 && <OdooCsvButton report={r} />}
          </div>
        </>
      )}
    </section>
  );
}
