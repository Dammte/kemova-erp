"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Copy, FileText, Plus, Search } from "lucide-react";
import { Button, Page, PageHeader, SegmentedControl } from "@/components/ui";
import { useAuth } from "@/components/auth/AuthProvider";
import { API_URL, apiFetch } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { formatMoneyInput, parseMoney } from "@/lib/money";
import { QUALITY_LABEL, qualityLabel } from "@/lib/qualities";
import {
  b2bLines,
  storeB2bLines,
  breakdownLines,
  buildMatrix,
  cellRate,
  choicesFor,
  pushRecent,
  readRecent,
  whatsappText,
  type Choice,
  type Quality,
  type RateGroup,
  type RateRow,
} from "./rates";
import { RateEditor } from "./RateEditor";
import { RatesTabs } from "./RatesTabs";
import { useRatesCsv } from "./useRatesCsv";
import { PricingRulePanel } from "./PricingRulePanel";
import { marginText } from "./pricing";
import styles from "./Rates.module.css";

const choiceLabel = (c: Choice) => (c === "all" ? "Todas" : QUALITY_LABEL[c]);

function Stock({ row }: { row: RateRow }) {
  if (!row.stock) return null;
  const { units, low } = row.stock;
  if (units <= 0) return <span className={styles.out}>Sin stock: se pide</span>;
  return <span className={low ? styles.low : styles.stock}>En stock {units}{low && " · bajo"}</span>;
}

function Price({ row, onEdit }: { row: RateRow | null; onEdit?: (id: string) => void }) {
  if (!row) return <span className={styles.none} aria-label="No se ofrece">—</span>;
  return (
    <span className={styles.price}>
      <strong>{formatEur(Number(row.price))}</strong>
      {row.estimated && <span className={styles.muted}>Orientativo</span>}
      <Stock row={row} />
      {row.margin && <span className={row.margin.low ? styles.low : styles.muted}>{marginText(row.margin)}</span>}
      {onEdit && (
        <button type="button" className={styles.edit} aria-label={`Editar ${row.name}`} onClick={() => onEdit(row.id)}>
          Editar
        </button>
      )}
    </span>
  );
}

/** The rate an intake starts with: the quoted one, or the cheapest when all are quoted. */
function intakeRate(g: RateGroup, choice: Choice): RateRow | null {
  if (choice !== "all") return g.options.find((r) => r.quality === choice) ?? null;
  return g.single ?? g.options[0] ?? null;
}

/** The text for the customer, with the price to quote and a copy button. */
function WhatsApp({ group }: { group: RateGroup }) {
  const choices = choicesFor(group);
  const [choice, setChoice] = useState<Choice>(choices[0] ?? "all");
  const [copied, setCopied] = useState(false);
  const text = whatsappText(group, choice);
  const start = intakeRate(group, choice);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={styles.whatsapp} aria-label="Texto para WhatsApp" role="region">
      {choices.length > 1 && (
        <SegmentedControl
          label="Precio que se cita"
          options={choices.map((c) => ({ value: c, label: choiceLabel(c) }))}
          value={choice}
          onChange={(c) => {
            setChoice(c);
            setCopied(false);
          }}
        />
      )}
      <p className={styles.message}>{text}</p>
      <p className={styles.copyRow}>
        <Button variant="primary" size="sm" icon={<Copy size={16} aria-hidden />} onClick={() => void copy()}>
          Copiar para WhatsApp
        </Button>
        {start && (
          <Link className={styles.intake} href={`/ordenes/nueva?servicio=${start.id}`}>
            <Plus size={16} aria-hidden /> Dar de alta
          </Link>
        )}
        {start && (
          <Link className={styles.intake} href={`/presupuestos?presupuesto=nuevo&servicio=${start.id}`}>
            <FileText size={16} aria-hidden /> Crear presupuesto
          </Link>
        )}
        <span role="status" className={styles.muted}>
          {copied ? "Copiado." : ""}
        </span>
      </p>
    </div>
  );
}

type CellState = "idle" | "saving" | "bad" | "failed";

/**
 * Design R3 decision 08: in «Editar matriz» a cell is the price field itself.
 * Tab moves on and saves, Intro saves, Esc puts the price back.
 */
function PriceCell({ rate, label, onSaved }: { rate: RateRow; label: string; onSaved: (price: string) => void }) {
  const saved = formatMoneyInput(Number(rate.price));
  const [text, setText] = useState(saved);
  const [state, setState] = useState<CellState>("idle");

  const save = async () => {
    if (text === saved) return setState("idle");
    const price = parseMoney(text);
    if (price === null) return setState("bad");
    setState("saving");
    try {
      const res = await apiFetch(`${API_URL}/services/${rate.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setState("idle");
      onSaved(price.toFixed(2));
    } catch {
      setState("failed");
    }
  };

  const problem = state === "bad" ? "Precio no válido" : state === "failed" ? "No se ha guardado" : null;
  return (
    <span className={styles.editCell}>
      <input
        className={styles.priceInput}
        inputMode="decimal"
        aria-label={`Precio ${label}`}
        aria-invalid={problem ? true : undefined}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (state !== "saving") setState("idle");
        }}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === "Enter") void save();
          if (e.key === "Escape") {
            setText(saved);
            setState("idle");
          }
        }}
      />
      <span className={problem ? styles.out : styles.muted} role={problem ? "alert" : undefined}>
        {problem ?? (state === "saving" ? "Guardando…" : "\u00a0")}
      </span>
    </span>
  );
}

/**
 * Owner only: what one price is made of, line by line (design R5 E·5.11: its
 * own card in the panel, no longer a row to unfold). With several qualities
 * a segmented control picks whose breakdown it shows.
 */
function Breakdown({ rows }: { rows: RateRow[] }) {
  const priced = rows.filter((r) => r.breakdown);
  const [chosen, setChosen] = useState(priced[0]?.id ?? "");
  const row = priced.find((r) => r.id === chosen) ?? priced[0];
  if (!row?.breakdown) return null;
  const quality = row.quality ? ` · ${qualityLabel(row.quality, row.model?.screenType, row.qualityNote)}` : "";
  return (
    <section className={styles.breakdown} aria-labelledby={`desglose-${row.id}`}>
      <h3 id={`desglose-${row.id}`} className={styles.breakdownTitle}>
        Desglose del precio{quality}
        <span className={styles.ownerOnly}>solo tú</span>
      </h3>
      {priced.length > 1 && (
        <SegmentedControl
          label="Calidad del desglose"
          options={priced.map((r) => ({ value: r.id, label: r.quality ? qualityLabel(r.quality, r.model?.screenType, r.qualityNote) : "Precio" }))}
          value={row.id}
          onChange={setChosen}
        />
      )}
      <dl aria-label={`Desglose del precio${quality}`}>
        {breakdownLines(row.breakdown).map((l) => (
          <div key={l.label} className={l.kind === "result" ? (row.breakdown?.low ? styles.resultLow : styles.result) : undefined}>
            <dt>{l.label}</dt>
            <dd>{l.amount}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.muted}>
        Si la orden llega por una tienda aliada, a lo que te queda se le resta su comisión.
      </p>
      {row.b2b && (
        <dl aria-label="Tienda B2B">
          {b2bLines(row.b2b).map((l) => (
            <div key={l.label} className={l.kind === "result" ? styles.result : l.kind === "minus" ? styles.resultLow : undefined}>
              <dt>{l.label}</dt>
              <dd>{l.amount}</dd>
            </div>
          ))}
        </dl>
      )}
      {row.b2b?.negative && (
        <p className={styles.low} role="alert">
          El B2B supera el precio recomendado: una tienda B2B perdería dinero con esta tarifa.
        </p>
      )}
    </section>
  );
}

/**
 * A store on the B2B model: what it pays Kemova for each quality and what it
 * keeps at the recommended price (Daniel, 2026-12-29). The owner has it in the
 * breakdown instead.
 */
function StoreB2b({ rows }: { rows: RateRow[] }) {
  const priced = rows.filter((r) => r.b2b && !r.breakdown);
  if (!priced.length) return null;
  return (
    <section className={styles.breakdown} aria-label="Tu precio B2B">
      <h3 className={styles.breakdownTitle}>Tu precio B2B</h3>
      {priced.map((r) => {
        const quality = r.quality ? qualityLabel(r.quality, r.model?.screenType, r.qualityNote) : null;
        return (
          <dl key={r.id} aria-label={`Tu precio B2B${quality ? ` · ${quality}` : ""}`}>
            {quality && (
              <div>
                <dt>
                  <strong>{quality}</strong>
                </dt>
                <dd />
              </div>
            )}
            {storeB2bLines(r.b2b!, Number(r.price)).map((l) => (
              <div key={l.label} className={l.kind === "result" ? styles.result : l.kind === "minus" ? styles.resultLow : undefined}>
                <dt>{l.label}</dt>
                <dd>{l.amount}</dd>
              </div>
            ))}
          </dl>
        );
      })}
      <p className={styles.muted}>
        El precio al cliente es una recomendación: puedes cobrar lo que quieras. Lo que cobres de menos sale de tu margen.
      </p>
    </section>
  );
}

/** The chosen repair for one model: its prices, the time and the WhatsApp text. */
function RateCard({
  group,
  onEdit,
  editing,
  onEditDone,
}: {
  group: RateGroup;
  onEdit?: (id: string) => void;
  editing: string | null;
  onEditDone: (saved: boolean) => void;
}) {
  const g = group;
  return (
    <section className={styles.card} aria-label="Tarifa elegida">
      <div>
        <p className={styles.model}>
          {g.repair} · {g.model?.name ?? "General"}
        </p>
        {g.model?.brand && <p className={styles.muted}>{g.model.brand}</p>}
      </div>
      <dl className={styles.grid}>
        {g.single ? (
          <div>
            <dt>Precio</dt>
            <dd>
              <Price row={g.single} onEdit={onEdit} />
            </dd>
          </div>
        ) : (
          g.options.map((r) => (
            <div key={r.id}>
              <dt>{r.quality ? qualityLabel(r.quality, r.model?.screenType, r.qualityNote) : "Precio"}</dt>
              <dd>
                <Price row={r} onEdit={onEdit} />
              </dd>
            </div>
          ))
        )}
        <div>
          <dt>Tiempo</dt>
          <dd>{g.estimatedTime ?? "—"}</dd>
        </div>
      </dl>
      <Breakdown key={g.key} rows={g.single ? [g.single] : g.options} />
      <StoreB2b key={`b2b-${g.key}`} rows={g.single ? [g.single] : g.options} />
      {editing && [g.single, ...g.options].some((r) => r?.id === editing) ? (
        <RateEditor id={editing} onCancel={() => onEditDone(false)} onSaved={() => onEditDone(true)} />
      ) : (
        <WhatsApp key={g.key} group={g} />
      )}
    </section>
  );
}

/**
 * Design R3 «Tarifas · matriz» (design 2.3 before it): answers «¿cuánto
 * cuesta…?» at the counter in a few seconds. A row per model, a column per
 * repair; the chosen cell gives the WhatsApp text, the intake and the quote.
 */
export function RatesPage() {
  const [filter, setFilter] = useState("");
  // Each cell shows its cheapest price; the other qualities are in the card of the cell.
  const quality: Quality = "desde";
  const [rows, setRows] = useState<RateRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [editMatrix, setEditMatrix] = useState(false);
  const { user } = useAuth();
  // Decision: the partners keep the price list; stores only read it.
  const onEdit = user?.role === "SUPER_ADMIN" ? setEditing : undefined;
  const csv = useRatesCsv();
  const input = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => setRecent(readRecent()), []);

  useEffect(() => {
    let live = true;
    setFailed(false);
    apiFetch(`${API_URL}/services/rates/all`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const all = (await res.json()) as RateRow[];
        if (live) setRows(all);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [reload]);

  const matrix = buildMatrix(rows ?? [], filter);
  const cellKey = (rowKey: string, repair: string) => `${rowKey}|${repair}`;
  const pickedGroup = picked
    ? matrix.rows.flatMap((r) => Object.entries(r.cells).map(([repair, g]) => [cellKey(r.key, repair), g] as const))
        .find(([k]) => k === picked)?.[1]
    : undefined;

  const pick = (key: string) => {
    // Pressing the chosen cell again closes the card and gives the matrix its room back.
    if (picked === key) {
      setPicked(null);
      return;
    }
    setPicked(key);
    setEditing(null);
    setRecent((list) => pushRecent(list, filter));
    // On a narrow screen the card is under the table.
    requestAnimationFrame(() => card.current?.scrollIntoView?.({ block: "nearest" }));
  };
  const applyRecent = (q: string) => {
    setFilter(q);
    setPicked(null);
    input.current?.focus();
  };

  return (
    <Page>
      <PageHeader
        title="Tarifas"
        meta={rows ? `${rows.length} ${rows.length === 1 ? "precio" : "precios"}` : undefined}
        controls={<RatesTabs current="matriz" />}
        actions={csv.actions}
      />
      {csv.error && <p role="alert">{csv.error}</p>}
      {onEdit && rows && <PricingRulePanel lowCount={rows.filter((r) => r.margin?.low).length} />}

      <div className={styles.toolbar}>
        <div className={styles.searchBox}>
          <Search size={18} aria-hidden className={styles.searchIcon} />
          <input
            ref={input}
            type="search"
            className={styles.search}
            aria-label="Filtrar tarifas"
            placeholder="Modelo o reparación: a54, batería iphone 1…"
            autoComplete="off"
            autoFocus
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setEditing(null);
            }}
          />
        </div>
        {onEdit && (
          <Button size="sm" variant={editMatrix ? "primary" : "secondary"} onClick={() => setEditMatrix((on) => !on)}>
            {editMatrix ? "Terminar edición" : "Editar matriz"}
          </Button>
        )}
      </div>

      {recent.length > 0 && (
        <p className={styles.recent}>
          <span className={styles.muted}>Recientes:</span>
          {recent.map((r) => (
            <button key={r} type="button" className={styles.chip} onClick={() => applyRecent(r)}>
              {r}
            </button>
          ))}
        </p>
      )}

      {failed ? (
        <p className={styles.error} role="alert">
          No se han podido cargar las tarifas. Prueba otra vez.
        </p>
      ) : !rows ? (
        <p className={styles.muted}>Cargando las tarifas…</p>
      ) : rows.length === 0 ? (
        <p className={styles.muted}>Aún no hay tarifas. Se añaden desde Servicios.</p>
      ) : matrix.rows.length === 0 ? (
        <p className={styles.muted}>
          Ninguna tarifa coincide con «{filter.trim()}». Prueba con menos palabras o solo el modelo.
        </p>
      ) : (
        <div className={`${styles.layout} ${pickedGroup ? styles.withSide : ""}`}>
          {!pickedGroup && (
            <p className={`${styles.muted} ${styles.hint}`}>
              Elige una celda para ver el precio, el texto para WhatsApp y dar de alta.
            </p>
          )}
          <div className={styles.matrixWrap}>
            <table className={styles.matrix} aria-label="Tarifas por modelo y reparación">
              <thead>
                <tr>
                  <th scope="col">Modelo</th>
                  {matrix.repairs.map((r) => (
                    <th key={r} scope="col">
                      {r}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">
                      <span className={styles.rowName}>
                        <strong>{row.model?.name ?? "General"}</strong>
                        {row.model?.brand && <span className={styles.muted}>{row.model.brand}</span>}
                      </span>
                    </th>
                    {matrix.repairs.map((repair) => {
                      const g = row.cells[repair];
                      if (!g) {
                        return (
                          <td key={repair} className={styles.empty} aria-label="No se hace">
                            —
                          </td>
                        );
                      }
                      const { rate, fallback } = cellRate(g, quality);
                      const key = cellKey(row.key, repair);
                      const price = rate ? formatEur(Number(rate.price)) : "—";
                      const stock = rate?.stock;
                      const label = `${repair} ${row.model?.name ?? "general"}`;
                      // Only the price of the quality shown; a fallback is another rate.
                      if (editMatrix && onEdit && rate && !fallback) {
                        return (
                          <td key={repair}>
                            <PriceCell
                              key={`${rate.id}-${rate.price}`}
                              rate={rate}
                              label={label}
                              onSaved={(next) =>
                                setRows((all) => all && all.map((r) => (r.id === rate.id ? { ...r, price: next, estimated: false } : r)))
                              }
                            />
                          </td>
                        );
                      }
                      return (
                        <td key={repair}>
                          <button
                            type="button"
                            className={styles.cell}
                            aria-pressed={picked === key}
                            aria-label={`${label}: ${price}`}
                            onClick={() => pick(key)}
                          >
                            <strong>{price}</strong>
                            {rate?.estimated && <span className={styles.muted}>orientativo</span>}
                            {stock ? (
                              <span className={stock.units > 0 ? styles.stock : styles.out}>
                                {stock.units > 0 ? `stock ${stock.units}` : "sin stock"}
                              </span>
                            ) : fallback && rate?.quality ? (
                              <span className={styles.muted}>solo {qualityLabel(rate.quality, rate.model?.screenType, rate.qualityNote).toLowerCase()}</span>
                            ) : quality === "desde" && g.options.length > 1 ? (
                              <span className={styles.muted}>{g.options.length} calidades</span>
                            ) : null}
                            {rate?.margin?.low && !fallback && <span className={styles.low}>margen bajo</span>}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pickedGroup && (
            <div ref={card} className={styles.side}>
              <RateCard
                group={pickedGroup}
                onEdit={onEdit}
                editing={editing}
                onEditDone={(saved) => {
                  setEditing(null);
                  if (saved) setReload((n) => n + 1);
                }}
              />
            </div>
          )}
        </div>
      )}
    </Page>
  );
}
