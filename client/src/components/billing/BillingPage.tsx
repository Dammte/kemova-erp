"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  Button,
  DocChip,
  MoneyInput,
  MonthPicker,
  Page,
  PageHeader,
  PageTabs,
  SegmentedControl,
  Steps,
  TextField,
} from "@/components/ui";
import num from "@/components/ui/Numeric.module.css";
import { currentMonth } from "@/components/shipments/Commissions";
import { VAT_PCT } from "@/components/shipments/invoiceDraftModel";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import {
  LEAVE_OUT_REASONS,
  STATUS_LABEL,
  STATUS_TONE,
  invoiceSummary,
  type InvoiceSummary,
  invoiceTotals,
  currentWeek,
  isOrderKey,
  isWeekKey,
  type PendingOrder,
  periodName,
  previousMonth,
  shiftWeek,
  type PeriodKind,
  odooCsv,
  reportCsv,
  type InvoiceReport,
  type ReportLine,
  type ReportSummary,
} from "./billing";
import styles from "./Billing.module.css";

const URL_REPORTS = `${API_URL}/invoice-reports`;
const PANEL = "billing-report";

const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid" })
    : "—";
const cents = (c: number) => formatEur(c / 100);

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
 * Facturación (Daniel, 2026-12-06; design R5 D·5.8): one report per partner
 * store and month, En revisión → Listo para Odoo → Registrado. Orders that
 * do not apply are left out with a reason; closing the review freezes it and
 * the Odoo number closes it.
 */
export function BillingPage() {
  // Last month by default: it is the one that gets invoiced. Each store
  // is invoiced in its own way, so the kind of period is picked by hand.
  const [month, setMonth] = useState(() => previousMonth(currentMonth()));
  // An empty key is «Orden» with none picked yet.
  const kind: PeriodKind =
    month === "" || isOrderKey(month)
      ? "order"
      : isWeekKey(month)
        ? "week"
        : "month";
  const pick = (k: PeriodKind) => {
    setMonth(
      k === "order"
        ? ""
        : k === "week"
          ? shiftWeek(currentWeek(), -1)
          : previousMonth(currentMonth()),
    );
  };
  const [pending, setPending] = useState<PendingOrder[]>([]);
  const [reports, setReports] = useState<InvoiceReport[] | null>(null);
  const [history, setHistory] = useState<ReportSummary[]>([]);
  const [failed, setFailed] = useState(false);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    setFailed(false);
    Promise.all([
      month === ""
        ? Promise.resolve([] as InvoiceReport[])
        : apiFetch(`${URL_REPORTS}?month=${month}`).then((r) =>
            r.ok ? (r.json() as Promise<InvoiceReport[]>) : null,
          ),
      kind === "order"
        ? apiFetch(`${URL_REPORTS}/pending-orders`).then((r) =>
            r.ok ? (r.json() as Promise<PendingOrder[]>) : [],
          )
        : Promise.resolve([] as PendingOrder[]),
      apiFetch(`${URL_REPORTS}/history`).then((r) =>
        r.ok ? (r.json() as Promise<ReportSummary[]>) : [],
      ),
    ])
      .then(([list, waiting, past]) => {
        if (!live) return;
        if (!list) setFailed(true);
        setReports(list);
        setPending(waiting);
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

  const current =
    reports?.find((r) => r.store.id === storeId) ?? reports?.[0] ?? null;
  const past = current
    ? history.filter((h) => h.store.id === current.store.id)
    : [];

  return (
    <Page>
      <PageHeader
        title="Facturación"
        meta="Prepara la factura de cada tienda aliada, por mes, por semana o por orden, para pasarla a Odoo"
        controls={
          <>
            <SegmentedControl
              label="Facturar por"
              name="billing-kind"
              value={kind}
              onChange={pick}
              options={[
                { value: "month", label: "Mes" },
                { value: "week", label: "Semana" },
                { value: "order", label: "Orden" },
              ]}
            />
            {kind === "order" ? null : kind === "week" ? (
              <div role="group" aria-label="Semana" className={styles.weekPicker}>
                <Button
                  variant="secondary"
                  aria-label="Semana anterior"
                  onClick={() => setMonth(shiftWeek(month, -1))}
                >
                  ←
                </Button>
                <span aria-live="polite">{periodName(month)}</span>
                <Button
                  variant="secondary"
                  aria-label="Semana siguiente"
                  disabledReason={
                    month >= currentWeek() ? "Es la semana actual" : undefined
                  }
                  onClick={() => setMonth(shiftWeek(month, 1))}
                >
                  →
                </Button>
              </div>
            ) : (
              <MonthPicker
                label="Mes"
                hideLabel
                value={month}
                max={currentMonth()}
                onChange={setMonth}
              />
            )}
          </>
        }
      />

      {kind === "order" && (
        <section className={styles.card} aria-label="Órdenes por facturar">
          <h2 className={styles.cardTitle}>Órdenes por facturar</h2>
          {pending.length === 0 ? (
            <p className={styles.muted}>
              No hay órdenes finalizadas pendientes de factura.
            </p>
          ) : (
            <ul className={styles.history}>
              {pending.map((o) => (
                <li key={o.orderId}>
                  <button
                    type="button"
                    className={styles.historyRow}
                    aria-current={month === `O-${o.orderCode}` || undefined}
                    onClick={() => setMonth(`O-${o.orderCode}`)}
                  >
                    <span className={styles.historyMonth}>
                      {o.orderCode} · {o.storeName}
                    </span>
                    <span className={num.num}>{formatEur(o.price)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {failed && (
        <p role="alert" className={styles.error}>
          No se han podido cargar los informes. Comprueba la conexión.
        </p>
      )}
      {!reports && !failed && <p className={styles.muted}>Cargando…</p>}
      {reports?.length === 0 && month !== "" && (
        <p className={styles.muted}>No hay tiendas aliadas.</p>
      )}

      {reports && reports.length > 1 && current && (
        <PageTabs
          label="Tienda"
          tabs={reports.map((r) => ({
            id: r.store.id,
            label: r.store.name,
            count: r.orders,
          }))}
          current={current.store.id}
          onSelect={setStoreId}
          idPrefix="billing-store"
          panelId={PANEL}
        />
      )}

      {current && (
        <div className={styles.columns}>
          <Report key={current.store.id} report={current} onChange={replace} />
          <aside className={styles.side}>
            {past.length > 0 && (
              <section
                className={styles.card}
                aria-labelledby="billing-history"
              >
                <h2 id="billing-history" className={styles.cardTitle}>
                  Historial · {current.store.name}
                </h2>
                <ul className={styles.history} aria-label="Informes anteriores">
                  {past.map((h) => (
                    <li key={h.id}>
                      <button
                        type="button"
                        className={styles.historyRow}
                        aria-current={h.month === month || undefined}
                        onClick={() => setMonth(h.month)}
                      >
                        <span className={styles.historyMonth}>
                          {periodName(h.month)}
                        </span>
                        <span className={num.num}>
                          {h.toKenova ? formatEur(h.toKenova) : "—"}
                        </span>
                        <DocChip tone={STATUS_TONE[h.status]}>
                          {STATUS_LABEL[h.status]}
                        </DocChip>
                        <span className={styles.muted}>{h.odooRef ?? "—"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className={styles.card} aria-labelledby="billing-how">
              <h2 id="billing-how" className={styles.cardTitle}>
                Cómo se calcula
              </h2>
              <p className={styles.muted}>
                Entran las órdenes que finalizas en el mes, las haya entregado y
                cobrado la tienda o no. Línea de factura = precio de la orden −
                comisión de la tienda. Los importes incluyen IVA; la base se
                calcula al pie. Quitar una orden de la factura no cambia la
                liquidación: la tienda te sigue entregando ese dinero.
              </p>
              <p className={styles.muted}>
                La factura legal se emite en Odoo. Este informe es documento
                interno.
              </p>
            </section>
          </aside>
        </div>
      )}
    </Page>
  );
}

const STEPS = [
  { status: "review", label: "En revisión" },
  { status: "ready", label: "Listo para Odoo" },
  { status: "registered", label: "Registrado" },
] as const;

/** En revisión → Listo para Odoo → Registrado, with the day each was reached. */
function ReportSteps({ report: r }: { report: InvoiceReport }) {
  const when = [null, r.readyAt, r.registeredAt];
  return (
    <Steps
      label="Pasos de la factura"
      current={STEPS.findIndex((s) => s.status === r.status)}
      steps={STEPS.map((s, i) => ({
        label: s.label,
        when: when[i] && day(when[i]),
      }))}
    />
  );
}

function Report({
  report: r,
  onChange,
}: {
  report: InvoiceReport;
  onChange: (r: InvoiceReport) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  /** The order whose commission is being edited from here (Daniel, 2026-12-18). */
  const [commissioning, setCommissioning] = useState<string | null>(null);
  const [reason, setReason] = useState<
    (typeof LEAVE_OUT_REASONS)[number] | null
  >(null);
  const [other, setOther] = useState("");
  const [odooRef, setOdooRef] = useState("");
  const [fixText, setFixText] = useState("");
  const [fixAmount, setFixAmount] = useState("");
  const status = r.status ?? "none";
  const review = r.status === "review";
  const [confirmCancel, setConfirmCancel] = useState(false);
  const included = r.lines.filter((l) => !l.excluded);
  const excluded = r.lines.filter((l) => l.excluded);
  const totals = invoiceTotals(r);
  const reasonText = reason === "Otro" ? other.trim() : (reason ?? "");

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

  const ask = (l: ReportLine) => {
    setLeaving(l.orderId);
    setReason(null);
    setOther("");
  };
  const leaveOut = async (line: ReportLine) => {
    const ok = await call(
      `${base}/exclusions/${line.orderId}`,
      { method: "PUT", body: JSON.stringify({ reason: reasonText }) },
      "No se ha podido quitar la orden.",
    );
    if (ok) setLeaving(null);
  };
  const columns = review ? 7 : 6;

  return (
    <section
      id={PANEL}
      className={styles.card}
      aria-label={`Facturación de ${r.store.name}`}
    >
      <div className={styles.reportHead}>
        <h2 className={styles.cardTitle}>
          {r.store.name} · {periodName(r.month)}
        </h2>
        <DocChip tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</DocChip>
      </div>
      {r.status && <ReportSteps report={r} />}

      {r.lines.length === 0 ? (
        <p className={styles.muted}>
          Ninguna orden finalizada en {periodName(r.month)}.
        </p>
      ) : (
        <div className={styles.tableWrap}>
          <table
            className={num.table}
            aria-label={`Órdenes de ${r.store.name}`}
          >
            <thead>
              <tr>
                <th scope="col">Orden</th>
                <th scope="col">Finalizada</th>
                <th scope="col">Equipo</th>
                <th scope="col" className={num.num}>
                  Precio
                </th>
                <th scope="col" className={num.num}>
                  Comisión
                </th>
                <th scope="col" className={num.num}>
                  Línea factura
                </th>
                {review && (
                  <th scope="col">
                    <span className={styles.srOnly}>Quitar</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {included.map((l) => (
                <LineRows
                  key={l.orderId}
                  line={l}
                  review={review}
                  asking={leaving === l.orderId}
                  columns={columns}
                  onAsk={() => ask(l)}
                  commissioning={commissioning === l.orderId}
                  onCommission={() => setCommissioning(l.orderId)}
                  commissionForm={
                    <CommissionEditor
                      line={l}
                      onCancel={() => setCommissioning(null)}
                      onSaved={() => {
                        setCommissioning(null);
                        onChange(r);
                      }}
                    />
                  }
                  onRemoveAdjustment={() =>
                    void call(
                      `${base}/adjustments/${l.orderId}`,
                      { method: "DELETE" },
                      "No se ha podido eliminar la corrección.",
                    )
                  }
                  form={
                    <div className={styles.leave}>
                      <SegmentedControl
                        label={`¿Por qué se quita ${l.orderCode}? (opcional)`}
                        options={LEAVE_OUT_REASONS.map((x) => ({
                          value: x,
                          label: x,
                        }))}
                        value={reason}
                        onChange={setReason}
                      />
                      {reason === "Otro" && (
                        <TextField
                          label={`Por qué no se factura ${l.orderCode}`}
                          value={other}
                          maxLength={200}
                          autoFocus
                          onChange={(e) => setOther(e.target.value)}
                        />
                      )}
                      <p className={styles.muted}>
                        El motivo es opcional. Quedará abajo, tachada, con
                        «Volver a incluir».
                      </p>
                      <div className={styles.leaveActions}>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setLeaving(null)}
                        >
                          Volver
                        </Button>
                        <Button
                          size="sm"
                          loading={busy}
                          onClick={() => void leaveOut(l)}
                        >
                          Quitar {l.orderCode}
                        </Button>
                      </div>
                    </div>
                  }
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {review && (
        <form
          className={styles.leave}
          aria-label="Añadir una corrección"
          onSubmit={(e) => {
            e.preventDefault();
            const amount = Number(fixAmount.replace(",", "."));
            if (!fixText.trim() || !Number.isFinite(amount) || amount === 0) {
              setProblem(
                "Escribe qué se corrige y un importe distinto de 0 (con signo menos para restar).",
              );
              return;
            }
            void call(
              `${base}/adjustments`,
              {
                method: "POST",
                body: JSON.stringify({
                  description: fixText.trim(),
                  amount: Math.round(amount * 100) / 100,
                }),
              },
              "No se ha podido añadir la corrección.",
            ).then((ok) => {
              if (ok) {
                setFixText("");
                setFixAmount("");
              }
            });
          }}
        >
          <p className={styles.muted}>
            ¿Algo ya facturado salió mal? La orden no se toca: aquí lo corriges
            con una línea. Importe con IVA, en negativo para restar (p. ej.
            −80 anula una orden facturada de más).
          </p>
          <TextField
            label="Qué se corrige (nombra la orden)"
            value={fixText}
            maxLength={200}
            onChange={(e) => setFixText(e.target.value)}
          />
          <TextField
            label="Importe (€, con IVA)"
            value={fixAmount}
            inputMode="decimal"
            onChange={(e) => setFixAmount(e.target.value)}
          />
          <div className={styles.leaveActions}>
            <Button size="sm" type="submit" loading={busy}>
              Añadir corrección
            </Button>
          </div>
        </form>
      )}

      {excluded.length > 0 && (
        <section
          className={styles.removed}
          aria-labelledby={`billing-removed-${r.store.id}`}
        >
          <h3
            id={`billing-removed-${r.store.id}`}
            className={styles.removedTitle}
          >
            Quitadas de esta factura · {excluded.length}
          </h3>
          <div className={styles.tableWrap}>
            <table
              className={num.table}
              aria-label={`Órdenes quitadas de la factura de ${r.store.name}`}
            >
              <thead>
                <tr>
                  <th scope="col">Orden</th>
                  <th scope="col">Finalizada</th>
                  <th scope="col">Equipo</th>
                  <th scope="col" className={num.num}>
                    Precio
                  </th>
                  <th scope="col" className={num.num}>
                    Comisión
                  </th>
                  <th scope="col" className={num.num}>
                    Línea factura
                  </th>
                  {review && (
                    <th scope="col">
                      <span className={styles.srOnly}>Volver a incluir</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {excluded.map((l) => (
                  <tr key={l.orderId}>
                    <td>{l.orderCode}</td>
                    <td>{day(l.finishedAt)}</td>
                    <td>
                      <OrderLink line={l} />
                      {l.excluded?.reason && (
                        <span className={styles.reason}>
                          {" "}
                          · Motivo: {l.excluded.reason}
                        </span>
                      )}
                    </td>
                    <td className={num.num}>{formatEur(l.price)}</td>
                    <td className={num.num}>{formatEur(l.commissionAmount)}</td>
                    <td className={num.num}>
                      <s>{formatEur(l.toKenova)}</s>
                    </td>
                    {review && (
                      <td>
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
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {included.length > 0 && (
        <dl className={styles.totals} aria-label="Pie de la factura">
          <div>
            <dt>Base imponible</dt>
            <dd>{cents(totals.base)}</dd>
          </div>
          <div>
            <dt>IVA {VAT_PCT} %</dt>
            <dd>{cents(totals.vat)}</dd>
          </div>
          <div className={styles.strong}>
            <dt>Total</dt>
            <dd>{cents(totals.total)}</dd>
          </div>
        </dl>
      )}

      {r.lines.length > 0 && <SummaryBlock report={r} />}

      {review && (
        <p className={styles.muted}>
          Revisa las órdenes. Al cerrar la revisión ya no se pueden quitar ni
          añadir.
        </p>
      )}
      {r.status === "ready" && (
        <TextField
          label="Nº de factura en Odoo"
          hint="Exporta el Excel, crea la factura en Odoo y apunta aquí su número."
          value={odooRef}
          maxLength={120}
          onChange={(e) => setOdooRef(e.target.value)}
        />
      )}
      {r.status === "registered" && (
        <p className={styles.registered}>
          Registrada en Odoo como <strong>{r.odooRef}</strong> el{" "}
          {day(r.registeredAt)}
        </p>
      )}

      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}

      <div className={styles.actions}>
        {(review || r.status === "ready") && (
          <Button
            variant="ghost"
            loading={busy}
            onClick={() => {
              if (!confirmCancel) return setConfirmCancel(true);
              void call(
                base,
                { method: "DELETE" },
                "No se ha podido cancelar la revisión.",
              ).then((ok) => !ok && setConfirmCancel(false));
            }}
          >
            {confirmCancel
              ? "Confirmar: se pierden lo quitado y las correcciones"
              : "Cancelar revisión"}
          </Button>
        )}
        {r.status === "ready" && (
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
            Reabrir revisión
          </Button>
        )}
        {r.status !== null && r.status !== "review" && r.orders > 0 && (
          <>
            <Button
              variant="ghost"
              onClick={() =>
                download(
                  `facturacion-${r.store.name}-${r.month}.csv`,
                  reportCsv(r),
                )
              }
            >
              Exportar Excel
            </Button>
            <OdooCsvButton report={r} />
          </>
        )}
        {r.status === null && (
          <Button
            variant="primary"
            loading={busy}
            onClick={() =>
              void call(
                URL_REPORTS,
                {
                  method: "POST",
                  body: JSON.stringify({ storeId: r.store.id, month: r.month }),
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
            Cerrar revisión
          </Button>
        )}
        {r.status === "ready" && (
          <Button
            variant="primary"
            loading={busy}
            disabledReason={
              odooRef.trim() ? undefined : "Falta el nº de la factura en Odoo."
            }
            onClick={() =>
              void call(
                `${base}/registered`,
                { method: "POST", body: JSON.stringify({ odooRef }) },
                "No se ha podido registrar.",
              )
            }
          >
            {odooRef.trim()
              ? `Registrar con ${odooRef.trim()}`
              : "Escribe el nº de Odoo"}
          </Button>
        )}
      </div>
    </section>
  );
}

/** An invoiced order and, while it is being left out, the question why. */
/**
 * The device, linked to its order in a new tab so the review is not lost
 * (Daniel, 2026-12-10).
 */
function OrderLink({ line: l }: { line: ReportLine }) {
  return (
    <Link
      href={`/ordenes/${l.orderId}`}
      target="_blank"
      className={styles.link}
      aria-label={`Abrir la orden ${l.orderCode}${l.device ? ` (${l.device})` : ""}`}
    >
      {l.device ?? "Ver orden"}
    </Link>
  );
}

/**
 * Daniel, 2026-12-18: the commission of one order, changed from the invoice.
 * It is the order's own commission (the same as in its panel): the invoice
 * recalculates at once. «Usar la de la tienda» takes the order's own off.
 */
function CommissionEditor({
  line: l,
  onCancel,
  onSaved,
}: {
  line: ReportLine;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState<"fixed" | "percent">("fixed");
  const [value, setValue] = useState<number | null>(Number(l.commissionAmount));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const tooHigh = type === "percent" && (value ?? 0) > 100;
  const save = async (body: { type: "fixed" | "percent" | null; value?: number }) => {
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/service-orders/${l.orderId}/commission`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido cambiar la comisión."));
        return;
      }
      onSaved();
    } catch {
      setProblem("No se ha podido cambiar la comisión. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <form
      className={styles.leave}
      aria-label={`Comisión de ${l.orderCode}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (value === null || tooHigh) return;
        void save({ type, value });
      }}
    >
      <SegmentedControl
        label={`Comisión de ${l.orderCode}`}
        name={`commission-type-${l.orderId}`}
        options={[
          { value: "fixed", label: "Importe fijo" },
          { value: "percent", label: "Porcentaje" },
        ]}
        value={type}
        onChange={setType}
      />
      {type === "fixed" ? (
        <MoneyInput label="Importe por esta orden" value={value} onChange={setValue} />
      ) : (
        <TextField
          label="Porcentaje del precio"
          inputMode="decimal"
          suffix="%"
          value={value === null ? "" : String(value).replace(".", ",")}
          onChange={(e) => {
            const n = Number(e.target.value.replace(",", "."));
            setValue(e.target.value.trim() === "" || Number.isNaN(n) ? null : n);
          }}
          error={tooHigh ? "Como mucho 100 %" : undefined}
        />
      )}
      <p className={styles.muted}>
        Vale solo para esta orden y se ve también en su ficha. La factura se recalcula al guardar.
      </p>
      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
      <div className={styles.leaveActions}>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Volver
        </Button>
        <Button size="sm" variant="ghost" loading={saving} onClick={() => void save({ type: null })}>
          Usar la de la tienda
        </Button>
        <Button
          size="sm"
          type="submit"
          loading={saving}
          disabledReason={value === null ? "Escribe el importe." : tooHigh ? "Como mucho 100 %." : undefined}
        >
          Guardar comisión
        </Button>
      </div>
    </form>
  );
}

/**
 * Daniel, 2026-12-18: at the bottom, for looking at and not for acting: the
 * invoice broken down, what was left out and the two together.
 */
function SummaryBlock({ report: r }: { report: InvoiceReport }) {
  const x = invoiceSummary(r);
  const rows: { label: string; v: InvoiceSummary["billed"] }[] = [
    { label: "Facturado", v: x.billed },
    ...(x.left.orders > 0 ? [{ label: "Quitado de la factura", v: x.left }] : []),
    ...(x.left.orders > 0 ? [{ label: "Con lo quitado incluido", v: x.all }] : []),
  ];
  return (
    <section className={styles.removed} aria-label="Resumen de la factura">
      <h3 className={styles.removedTitle}>Resumen de la factura</h3>
      <div className={styles.tableWrap}>
        <table className={num.table} aria-label="Resumen de la factura">
          <thead>
            <tr>
              <th scope="col"> </th>
              <th scope="col" className={num.num}>
                Órdenes
              </th>
              <th scope="col" className={num.num}>
                Precio cobrado
              </th>
              <th scope="col" className={num.num}>
                Comisiones
              </th>
              <th scope="col" className={num.num}>
                Línea de factura
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ label, v }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td className={num.num}>{v.orders}</td>
                <td className={num.num}>{cents(v.price)}</td>
                <td className={num.num}>{cents(v.commission)}</td>
                <td className={num.num}>{cents(v.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function LineRows({
  line: l,
  review,
  asking,
  columns,
  onAsk,
  commissioning,
  onCommission,
  commissionForm,
  onRemoveAdjustment,
  form,
}: {
  line: ReportLine;
  review: boolean;
  asking: boolean;
  columns: number;
  onAsk: () => void;
  commissioning: boolean;
  onCommission: () => void;
  commissionForm: ReactNode;
  onRemoveAdjustment: () => void;
  form: ReactNode;
}) {
  if (l.adjustment) {
    return (
      <tr>
        <td>{l.orderCode}</td>
        <td>{day(l.finishedAt)}</td>
        <td>
          <em>Corrección:</em> {l.adjustment.description}
        </td>
        <td className={num.num}>{formatEur(l.price)}</td>
        <td className={num.num}>{formatEur(l.commissionAmount)}</td>
        <td className={num.num}>{formatEur(l.toKenova)}</td>
        {review && (
          <td>
            <button
              type="button"
              className={styles.link}
              aria-label={`Eliminar la corrección: ${l.adjustment.description}`}
              onClick={onRemoveAdjustment}
            >
              Eliminar
            </button>
          </td>
        )}
      </tr>
    );
  }
  return (
    <>
      <tr className={asking ? styles.asking : undefined}>
        <td>{l.orderCode}</td>
        <td>{day(l.finishedAt)}</td>
        <td>
          <OrderLink line={l} />
          {l.pricingModel === "b2b" && <> <small title="Facturado a precio B2B">B2B</small></>}
        </td>
        <td className={num.num}>{formatEur(l.price)}</td>
        <td className={num.num}>{formatEur(l.commissionAmount)}</td>
        <td className={num.num}>{formatEur(l.toKenova)}</td>
        {review && (
          <td>
            {!asking && (
              <button
                type="button"
                className={styles.link}
                aria-label={`Quitar ${l.orderCode} de la factura`}
                onClick={onAsk}
              >
                Quitar…
              </button>
            )}{" "}
            {!asking && !commissioning && l.pricingModel !== "b2b" && (
              <button
                type="button"
                className={styles.link}
                aria-label={`Cambiar la comisión de ${l.orderCode}`}
                onClick={onCommission}
              >
                Comisión…
              </button>
            )}
          </td>
        )}
      </tr>
      {commissioning && (
        <tr className={styles.asking}>
          <td colSpan={columns}>{commissionForm}</td>
        </tr>
      )}
      {asking && (
        <tr className={styles.asking}>
          <td colSpan={columns}>{form}</td>
        </tr>
      )}
    </>
  );
}
