"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Button,
  KpiGrid,
  KpiTile,
  MoneyInput,
  MonthPicker,
  Page,
  PageHeader,
  PeriodPicker,
  TextField,
  allZero,
  groupQuiet,
} from "@/components/ui";
import num from "@/components/ui/Numeric.module.css";
import { currentMonth } from "@/components/shipments/Commissions";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import {
  CATEGORIES,
  CATEGORY_LABEL,
  breakEvenText,
  quietMonths,
  shortMonth,
  withVat,
  withheld,
  toSupplier,
  type B2bOverview,
  type Expense,
  type ExpenseCategory,
  type FinanceMonth,
  type FinanceSummary,
  type RecurringExpense,
} from "./finance";
import styles from "./Finance.module.css";

const URL_FINANCE = `${API_URL}/finance`;

async function load<T>(url: string): Promise<T | null> {
  try {
    const res = await apiFetch(url);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/**
 * Finanzas (Daniel, 2026-12-06): how the business is doing, for the owner.
 * An estimate to decide with: the books and the tax returns are the gestoría's.
 */
export function FinancePage() {
  const now = currentMonth();
  const [from, setFrom] = useState(`${now.slice(0, 4)}-01`);
  const [to, setTo] = useState(now);
  const [month, setMonth] = useState(now);
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [b2b, setB2b] = useState<B2bOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const changed = () => setReload((n) => n + 1);

  useEffect(() => {
    let live = true;
    setFailed(false);
    void load<FinanceSummary>(
      `${URL_FINANCE}/summary?from=${from}&to=${to}`,
    ).then((s) => {
      if (!live) return;
      setSummary(s);
      setFailed(!s);
    });
    return () => {
      live = false;
    };
  }, [from, to, reload]);

  useEffect(() => {
    let live = true;
    void load<B2bOverview>(`${URL_FINANCE}/b2b?from=${from}&to=${to}`).then(
      (o) => {
        if (live) setB2b(o && Array.isArray(o.stores) ? o : null);
      },
    );
    return () => {
      live = false;
    };
  }, [from, to, reload]);

  const t = summary?.totals;
  // Only when something in Dinero is marked to count in Finanzas.
  const hasCash = summary?.months.some((m) => Number(m.cash) !== 0) ?? false;
  // Daniel, 2026-12-06: what each partner store kept, shown once there is any.
  const byStore = t?.commissionsByStore ?? [];
  const hasCommissions =
    byStore.length > 0 ||
    (summary?.months.some((m) => Number(m.commissions ?? 0) !== 0) ?? false);
  const columns = 6 + (hasCash ? 1 : 0) + (hasCommissions ? 1 : 0);
  return (
    <Page>
      <PageHeader
        title="Finanzas"
        controls={
          <PeriodPicker
            value={{ from, to }}
            max={now}
            onChange={(p) => {
              setFrom(p.from);
              setTo(p.to);
            }}
          />
        }
      />
      <p className={styles.muted}>
        Importes sin IVA. Es una estimación para que veas cómo va el negocio;
        los libros y los impuestos los presenta tu gestoría.
      </p>

      {failed && (
        <p role="alert" className={styles.error}>
          No se han podido cargar las finanzas. Comprueba la conexión.
        </p>
      )}
      {!summary && !failed && <p className={styles.muted}>Cargando…</p>}

      {t && summary && (
        <>
          <KpiGrid label="Resultado del periodo">
            <KpiTile
              label="Ingresos"
              value={formatEur(t.income)}
              sub={withVatSub("Cobrado a clientes, sin IVA", t.incomeGross)}
            />
            <KpiTile
              label="Piezas"
              value={formatEur(t.parts)}
              sub={withVatSub("Coste de los repuestos, sin IVA", t.partsGross)}
            />
            <KpiTile
              label="Gastos"
              value={formatEur(t.expenses)}
              sub={withVatSub("Fijos y sueltos, sin IVA", t.expensesGross)}
            />
            {hasCash && (
              <KpiTile
                label="Dinero marcado"
                value={formatEur(t.cash)}
                sub="Entradas menos salidas de Dinero que cuentan en Finanzas"
              />
            )}
            {hasCommissions && (
              <KpiTile
                label="Comisiones a tiendas"
                value={formatEur(t.commissions ?? "0.00")}
                sub="Lo que se quedan las aliadas, con IVA. Ya está descontado de Ingresos"
              />
            )}
            <KpiTile
              label="Beneficio"
              value={formatEur(t.profit)}
              sub="Ingresos − piezas − gastos"
              tone={Number(t.profit) < 0 ? "loss" : "strong"}
            />
            {Number(t.vat) < 0 ? (
              <KpiTile
                label="IVA a compensar"
                value={formatEur(-Number(t.vat))}
                sub="Has soportado más IVA del que has cobrado"
                tone="reserve"
              />
            ) : (
              <KpiTile
                label="IVA a apartar"
                value={formatEur(t.vat)}
                sub="IVA cobrado menos el de piezas y gastos"
                tone="reserve"
              />
            )}
            <KpiTile
              label="IRPF a apartar"
              value={formatEur(t.irpf)}
              sub="20 % del beneficio, orientativo (modelo 130)"
              tone="reserve"
            />
          </KpiGrid>
          <p className={styles.muted}>
            {t.repairs}{" "}
            {t.repairs === 1
              ? "reparación entregada"
              : "reparaciones entregadas"}
            . {breakEvenText(t)}
            {Number(t.pending) > 0 &&
              ` Gastos pendientes de pago: ${formatEur(t.pending)} con IVA.`}
            {Number(t.withheld) > 0 &&
              ` Retenciones de IRPF por ingresar a Hacienda (modelo 115): ${formatEur(t.withheld ?? "0")}.`}
          </p>

          {byStore.length > 0 && (
            <section
              className={styles.card}
              aria-labelledby="finance-commissions"
            >
              <h2 id="finance-commissions" className={styles.cardTitle}>
                Comisiones por tienda
              </h2>
              <ul
                className={styles.storeList}
                aria-label="Comisiones de cada tienda aliada"
              >
                {byStore.map((s) => (
                  <li key={s.storeId}>
                    <span>{s.store}</span>
                    <span className={styles.muted}>
                      {s.orders} {s.orders === 1 ? "orden" : "órdenes"}
                    </span>
                    <span className={styles.num}>{formatEur(s.amount)}</span>
                  </li>
                ))}
              </ul>
              <p className={styles.hint}>
                Con IVA, por las órdenes finalizadas en el periodo. Ya está
                descontado de Ingresos: es lo que la tienda se queda del precio
                de cada orden.
              </p>
            </section>
          )}

          {b2b && (b2b.stores.length > 0 || b2b.underpriced.length > 0) && (
            <section className={styles.card} aria-labelledby="finance-b2b">
              <h2 id="finance-b2b" className={styles.cardTitle}>
                Tiendas B2B
              </h2>
              {b2b.stores.length > 0 && (
                <ul
                  className={styles.storeList}
                  aria-label="Tiendas B2B del periodo"
                >
                  {b2b.stores.map((s) => (
                    <li key={s.storeId}>
                      <span>{s.store}</span>
                      <span className={styles.muted}>
                        {s.orders} {s.orders === 1 ? "orden" : "órdenes"} ·
                        cobran {formatEur(s.charged)} · tú facturas{" "}
                        {formatEur(s.kemova)}
                        {s.below > 0 && ` · ${s.below} por debajo del B2B`}
                        {s.fallback > 0 &&
                          ` · ${s.fallback} con líneas sin precio B2B`}
                      </span>
                      <span
                        className={num.num}
                        title="Lo que se queda la tienda"
                      >
                        {formatEur(s.storeShare)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className={styles.hint}>
                Con IVA, por las órdenes finalizadas en el periodo. A la
                derecha, lo que se queda cada tienda; en negativo si vendió por
                debajo del precio B2B (ese descuento lo asume la tienda, no tú).
                Tienes precio B2B en {b2b.coverage.withB2b} de{" "}
                {b2b.coverage.available} tarifas disponibles.
              </p>
              {b2b.underpriced.length > 0 && (
                <>
                  <h3 className={styles.cardTitle}>
                    Tarifas donde la tienda pierde
                  </h3>
                  <ul
                    className={styles.storeList}
                    aria-label="Tarifas con margen negativo para la tienda"
                  >
                    {b2b.underpriced.map((r) => (
                      <li key={r.id}>
                        <span>
                          {[r.model, r.name].filter(Boolean).join(" · ")}
                        </span>
                        <span className={styles.muted}>
                          precio {formatEur(r.price)} · B2B con IVA{" "}
                          {formatEur(r.b2bGross)}
                        </span>
                        <span className={num.num}>
                          -{formatEur(r.storeLoss)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className={styles.hint}>
                    El precio recomendado no cubre el B2B más IVA: la tienda
                    perdería dinero vendiendo al precio de la tarifa. Corrige el
                    precio o el B2B en Tarifas.
                  </p>
                </>
              )}
            </section>
          )}

          <section className={styles.card} aria-labelledby="finance-months">
            <h2 id="finance-months" className={styles.cardTitle}>
              Mes a mes
            </h2>
            <div className={styles.tableWrap}>
              <table className={num.table} aria-label="Resultado por mes">
                <thead>
                  <tr>
                    <th scope="col">Mes</th>
                    <th scope="col" className={num.num}>
                      Ingresos
                    </th>
                    <th scope="col" className={num.num}>
                      Piezas
                    </th>
                    <th scope="col" className={num.num}>
                      Gastos
                    </th>
                    {hasCash && (
                      <th scope="col" className={num.num}>
                        Dinero
                      </th>
                    )}
                    {hasCommissions && (
                      <th scope="col" className={num.num}>
                        Comisiones
                      </th>
                    )}
                    <th scope="col" className={num.num}>
                      Beneficio
                    </th>
                    <th scope="col" className={num.num}>
                      Reparaciones
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {groupQuiet(summary.months, quietMonth).map((run) =>
                    run.kind === "quiet" ? (
                      <tr key={run.rows[0].month} className={num.quiet}>
                        <td colSpan={columns}>{quietMonths(run.rows)}</td>
                      </tr>
                    ) : (
                      <MonthRow
                        key={run.row.month}
                        m={run.row}
                        hasCash={hasCash}
                        hasCommissions={hasCommissions}
                        onOpen={setMonth}
                      />
                    ),
                  )}
                </tbody>
                {summary.months.length > 1 && (
                  <tfoot>
                    <tr className={num.total}>
                      <th scope="row">Total</th>
                      <td className={num.num}>{formatEur(t.income)}</td>
                      <td className={num.num}>{formatEur(t.parts)}</td>
                      <td className={num.num}>{formatEur(t.expenses)}</td>
                      {hasCash && (
                        <td className={num.num}>{formatEur(t.cash)}</td>
                      )}
                      {hasCommissions && (
                        <td className={num.num}>
                          {formatEur(t.commissions ?? "0.00")}
                        </td>
                      )}
                      <td
                        className={`${num.num} ${Number(t.profit) < 0 ? num.loss : ""}`}
                      >
                        {formatEur(t.profit)}
                      </td>
                      <td className={num.num}>{t.repairs}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>
        </>
      )}

      <Expenses
        month={month}
        onMonth={setMonth}
        onChange={changed}
        reload={reload}
      />
      <Recurring onChange={changed} />
    </Page>
  );
}

/** Nothing happened that month: it joins the dimmed «sin actividad» row. */
const quietMonth = (m: FinanceMonth) =>
  m.repairs === 0 &&
  allZero(m.income, m.parts, m.expenses, m.cash, m.profit, m.commissions);

/** «<text> · X € con IVA» when the server sent the VAT-inclusive figure. */
const withVatSub = (text: string, gross?: string) =>
  gross === undefined ? text : `${text} · ${formatEur(gross)} con IVA`;

function MonthRow({
  m,
  hasCash,
  hasCommissions,
  onOpen,
}: {
  m: FinanceMonth;
  hasCash: boolean;
  hasCommissions: boolean;
  onOpen: (month: string) => void;
}) {
  return (
    <tr>
      <td>
        <button
          type="button"
          className={styles.link}
          onClick={() => onOpen(m.month)}
        >
          {shortMonth(m.month)}
        </button>
      </td>
      <td className={num.num}>{formatEur(m.income)}</td>
      <td className={num.num}>{formatEur(m.parts)}</td>
      <td className={num.num}>{formatEur(m.expenses)}</td>
      {hasCash && <td className={num.num}>{formatEur(m.cash)}</td>}
      {hasCommissions && (
        <td className={num.num}>{formatEur(m.commissions ?? "0.00")}</td>
      )}
      <td className={`${num.num} ${Number(m.profit) < 0 ? num.loss : ""}`}>
        {formatEur(m.profit)}
      </td>
      <td className={num.num}>{m.repairs}</td>
    </tr>
  );
}

const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });

/** The month's costs: mark them paid, add a one-off. */
function Expenses({
  month,
  onMonth,
  onChange,
  reload,
}: {
  month: string;
  onMonth: (m: string) => void;
  onChange: () => void;
  reload: number;
}) {
  const [rows, setRows] = useState<Expense[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void load<Expense[]>(`${URL_FINANCE}/expenses?month=${month}`).then(
      (r) => live && setRows(r),
    );
    return () => {
      live = false;
    };
  }, [month, reload]);

  const toggle = async (e: Expense) => {
    setProblem(null);
    const res = await apiFetch(`${URL_FINANCE}/expenses/${e.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: e.status === "paid" ? "pending" : "paid",
      }),
    }).catch(() => null);
    if (!res?.ok) {
      setProblem(
        res
          ? await errorMessage(res, "No se ha podido guardar.")
          : "No se ha podido guardar.",
      );
      return;
    }
    onChange();
  };

  return (
    <section className={styles.card} aria-labelledby="finance-expenses">
      <div className={styles.cardHead}>
        <h2 id="finance-expenses" className={styles.cardTitle}>
          Gastos de {shortMonth(month)}
        </h2>
        <MonthPicker label="Mes" hideLabel value={month} onChange={onMonth} />
      </div>
      {!rows ? (
        <p className={styles.muted}>Cargando…</p>
      ) : rows.length === 0 ? (
        <p className={styles.muted}>Ningún gasto este mes.</p>
      ) : (
        <ul className={styles.list}>
          {rows.map((e) =>
            editingId === e.id ? (
              <li key={e.id}>
                <ExpenseForm
                  kind="one-off"
                  month={month}
                  editing={e}
                  onCancel={() => setEditingId(null)}
                  onSaved={() => {
                    setEditingId(null);
                    onChange();
                  }}
                />
              </li>
            ) : (
              <li key={e.id} className={styles.row}>
                <span>
                  <strong>{e.concept}</strong>
                  <span className={styles.hint}>
                    {CATEGORY_LABEL[e.category]}
                    {e.recurringId ? " · fijo" : ""} · {shortDay(e.date)} ·{" "}
                    {formatEur(e.amount)} + IVA {e.vatPct} %
                    {e.irpfPct
                      ? ` − retención IRPF ${e.irpfPct} % (${formatEur(withheld(e))} a Hacienda)`
                      : ""}
                  </span>
                </span>
                <span className={styles.num}>{formatEur(toSupplier(e))}</span>
                <label className={styles.paid}>
                  <input
                    type="checkbox"
                    checked={e.status === "paid"}
                    onChange={() => void toggle(e)}
                  />
                  {e.status === "paid" ? "Pagado" : "Pendiente"}
                </label>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Cambiar ${e.concept}`}
                  onClick={() => setEditingId(e.id)}
                >
                  Cambiar
                </Button>
              </li>
            ),
          )}
        </ul>
      )}
      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
      {adding ? (
        <ExpenseForm
          kind="one-off"
          month={month}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            onChange();
          }}
        />
      ) : (
        <p>
          <Button size="sm" onClick={() => setAdding(true)}>
            Añadir un gasto
          </Button>
        </p>
      )}
    </section>
  );
}

/** «2026-12-05» as «05/12». */
const shortDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** The costs that come back each month. */
function Recurring({ onChange }: { onChange: () => void }) {
  const [rows, setRows] = useState<RecurringExpense[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const now = currentMonth();

  useEffect(() => {
    let live = true;
    void load<RecurringExpense[]>(`${URL_FINANCE}/recurring`).then(
      (r) => live && setRows(r),
    );
    return () => {
      live = false;
    };
  }, [reload]);

  const stop = async (r: RecurringExpense) => {
    await apiFetch(`${URL_FINANCE}/recurring/${r.id}`, {
      method: "DELETE",
    }).catch(() => null);
    setReload((n) => n + 1);
    onChange();
  };

  const active = rows?.filter((r) => !r.endMonth || r.endMonth >= now) ?? [];
  return (
    <section className={styles.card} aria-labelledby="finance-recurring">
      <h2 id="finance-recurring" className={styles.cardTitle}>
        Gastos fijos
      </h2>
      <p className={styles.muted}>
        Cada mes se apuntan solos como «pendiente»; tú marcas cuándo los pagas.
        Lo que cambies aquí vale para los meses que aún no se han apuntado; los
        ya apuntados se cambian en «Gastos de» su mes.
      </p>
      {rows && active.length === 0 && (
        <p className={styles.muted}>Aún no hay gastos fijos.</p>
      )}
      {active.length > 0 && (
        <ul className={styles.list}>
          {active.map((r) =>
            editingId === r.id ? (
              <li key={r.id}>
                <ExpenseForm
                  kind="recurring"
                  month={now}
                  editing={r}
                  onCancel={() => setEditingId(null)}
                  onSaved={() => {
                    setEditingId(null);
                    setReload((n) => n + 1);
                    onChange();
                  }}
                />
              </li>
            ) : (
              <li key={r.id} className={styles.row}>
                <span>
                  <strong>{r.concept}</strong>
                  <span className={styles.hint}>
                    {CATEGORY_LABEL[r.category]} · día {r.dayOfMonth} · desde{" "}
                    {shortMonth(r.startMonth)}
                    {r.endMonth ? ` hasta ${shortMonth(r.endMonth)}` : ""}
                  </span>
                </span>
                <span className={styles.num}>
                  {formatEur(r.amount)} + IVA {r.vatPct} %
                  {r.irpfPct ? ` − IRPF ${r.irpfPct} %` : ""}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Cambiar ${r.concept}`}
                  onClick={() => setEditingId(r.id)}
                >
                  Cambiar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void stop(r)}>
                  Dejar de apuntarlo
                </Button>
              </li>
            ),
          )}
        </ul>
      )}
      {adding ? (
        <ExpenseForm
          kind="recurring"
          month={now}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            setReload((n) => n + 1);
            onChange();
          }}
        />
      ) : (
        <p>
          <Button size="sm" onClick={() => setAdding(true)}>
            Añadir un gasto fijo
          </Button>
        </p>
      )}
    </section>
  );
}

function ExpenseForm({
  kind,
  month,
  onCancel,
  onSaved,
  editing,
}: {
  kind: "one-off" | "recurring";
  month: string;
  onCancel: () => void;
  onSaved: () => void;
  /**
   * Daniel, 2026-12-18: an expense or fixed cost already created is
   * changed with the same form, starting from what it has.
   */
  editing?: Expense | RecurringExpense;
}) {
  const recurring = kind === "recurring";
  const one = !recurring ? (editing as Expense | undefined) : undefined;
  const fixed = recurring
    ? (editing as RecurringExpense | undefined)
    : undefined;
  const [concept, setConcept] = useState(editing?.concept ?? "");
  const [category, setCategory] = useState<ExpenseCategory>(
    editing?.category ?? (recurring ? "rent" : "tools"),
  );
  const [amount, setAmount] = useState<number | null>(
    editing ? Number(editing.amount) : null,
  );
  const [vatPct, setVatPct] = useState(editing?.vatPct ?? 21);
  const [irpfPct, setIrpfPct] = useState(editing?.irpfPct ?? 0);
  const [date, setDate] = useState(
    one?.date ?? (month === currentMonth() ? today() : `${month}-01`),
  );
  const [paid, setPaid] = useState(one ? one.status === "paid" : !recurring);
  const [startMonth, setStartMonth] = useState(fixed?.startMonth ?? month);
  const [day, setDay] = useState(String(fixed?.dayOfMonth ?? 1));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const missing = !concept.trim()
    ? "Escribe el concepto."
    : amount === null || amount <= 0
      ? "Escribe el importe."
      : undefined;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (missing || saving) return;
    setSaving(true);
    setProblem(null);
    const body = recurring
      ? {
          concept,
          category,
          amount,
          vatPct,
          irpfPct,
          startMonth,
          dayOfMonth: Math.min(28, Math.max(1, Number(day) || 1)),
        }
      : {
          concept,
          category,
          amount,
          vatPct,
          irpfPct,
          date,
          status: paid ? "paid" : "pending",
        };
    try {
      const res = await apiFetch(
        `${URL_FINANCE}/${recurring ? "recurring" : "expenses"}${editing ? `/${editing.id}` : ""}`,
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido guardar."));
        return;
      }
      onSaved();
    } catch {
      setProblem("No se ha podido guardar. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className={styles.form}
      onSubmit={save}
      aria-label={
        editing
          ? recurring
            ? "Cambiar el gasto fijo"
            : "Cambiar el gasto"
          : recurring
            ? "Nuevo gasto fijo"
            : "Nuevo gasto"
      }
    >
      <TextField
        label="Concepto"
        value={concept}
        maxLength={80}
        onChange={(e) => setConcept(e.target.value)}
      />
      <label className={styles.select}>
        Categoría
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
      </label>
      <MoneyInput label="Importe sin IVA" value={amount} onChange={setAmount} />
      <label className={styles.select}>
        IVA
        <select
          value={vatPct}
          onChange={(e) => setVatPct(Number(e.target.value))}
        >
          <option value={21}>21 %</option>
          <option value={10}>10 %</option>
          <option value={4}>4 %</option>
          <option value={0}>Sin IVA</option>
        </select>
      </label>
      <label className={styles.select}>
        Retención de IRPF
        <select
          value={irpfPct}
          onChange={(e) => setIrpfPct(Number(e.target.value))}
        >
          <option value={0}>Sin retención</option>
          <option value={19}>19 % (alquiler de local)</option>
          <option value={15}>15 % (profesionales)</option>
          <option value={7}>7 % (profesionales nuevos)</option>
          <option value={21}>21 %</option>
        </select>
      </label>
      {recurring ? (
        <>
          <MonthPicker
            label="Desde"
            value={startMonth}
            onChange={setStartMonth}
          />
          <TextField
            label="Día del mes"
            inputMode="numeric"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </>
      ) : (
        <>
          <label className={styles.select}>
            Fecha
            <input
              type="date"
              value={date}
              // A month of a fixed cost stays in its month: that is how it is told apart.
              min={one?.recurringId ? `${one.month}-01` : undefined}
              max={one?.recurringId ? `${one.month}-31` : undefined}
              onChange={(e) => e.target.value && setDate(e.target.value)}
            />
          </label>
          <label className={styles.paid}>
            <input
              type="checkbox"
              checked={paid}
              onChange={(e) => setPaid(e.target.checked)}
            />
            Ya pagado
          </label>
        </>
      )}
      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
      <p className={styles.actions}>
        <Button
          type="submit"
          size="sm"
          variant="primary"
          loading={saving}
          loadingText="Guardando…"
          disabledReason={missing}
        >
          Guardar
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </p>
    </form>
  );
}
