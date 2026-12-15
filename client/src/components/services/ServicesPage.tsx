"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button, Switch } from "@/components/ui";
import { API_URL, apiFetch } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { RatesTabs } from "@/components/rates/RatesTabs";
import { mainRank } from "@/components/rates/rates";
import { ServiceForm } from "./ServiceForm";
import { useRatesCsv } from "@/components/rates/useRatesCsv";
import { categoryCounts, defaultsAddedText, estimatesAddedText, filterCatalog, modelLabel, type CatalogRow } from "./services";
import styles from "./Services.module.css";

/** Rows drawn at a time. */
const PAGE = 200;
/** Rates turned on or off per call; the server takes up to 1000. */
const BULK_SIZE = 1000;

/** «las 12 tarifas», «la tarifa». */
const countText = (n: number) => (n === 1 ? "la tarifa" : `las ${n.toLocaleString("es-ES")} tarifas`);
const bulkDoneText = (n: number, on: boolean) =>
  `${n === 1 ? "1 tarifa" : `${n.toLocaleString("es-ES")} tarifas`} ${on ? "activada" : "desactivada"}${n === 1 ? "" : "s"}.`;

/**
 * Design 3.5 «Servicios»: the catalog of what is charged, kept without leaving
 * the list. Since 2026-12-01 it is the «Lista» view of Tarifas
 * (/tarifas?vista=lista). Partners only.
 */
export function ServicesPage() {
  const { user } = useAuth();
  if (user && user.role !== "SUPER_ADMIN") {
    return (
      <div className={styles.page}>
        <div className={styles.empty}>
          <p>
            <strong>Sin permiso.</strong> El catálogo de servicios lo gestiona el administrador.
          </p>
          <Link href="/tarifas" className={styles.link}>
            Ir a Tarifas
          </Link>
        </div>
      </div>
    );
  }
  return <Services />;
}

function Services() {
  const csv = useRatesCsv();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const category = params.get("categoria");
  const hideUnavailable = params.get("ocultar") === "1";
  const onlyEstimated = params.get("orientativos") === "1";
  const openId = params.get("servicio");
  const creating = openId === "nuevo";

  const [q, setQ] = useState("");
  const [rows, setRows] = useState<CatalogRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [defaults, setDefaults] = useState<{ missing: number } | null>(null);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [estimates, setEstimates] = useState<{ missing: number } | null>(null);
  const [estimating, setEstimating] = useState(false);
  // Thousands of rates draw slowly: a page at a time, more on demand.
  const [limit, setLimit] = useState(PAGE);
  const [toggling, setToggling] = useState<string | null>(null);
  const [bulk, setBulk] = useState<boolean | null>(null);
  const [minorAsk, setMinorAsk] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkDone, setBulkDone] = useState<string | null>(null);
  const [toggleProblem, setToggleProblem] = useState<string | null>(null);

  // Turns a rate on or off from the list, without opening it.
  const toggle = async (row: CatalogRow) => {
    setToggling(row.id);
    setToggleProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/services/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ available: !row.available }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setRows((all) => all && all.map((r) => (r.id === row.id ? { ...r, available: !row.available } : r)));
    } catch {
      setToggleProblem(`No se ha podido cambiar «${row.name}». Nada ha cambiado; vuelve a intentarlo.`);
    } finally {
      setToggling(null);
    }
  };

  const go = (next: Record<string, string | null>) => {
    const all = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v) all.set(k, v);
      else all.delete(k);
    }
    const s = all.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  useEffect(() => {
    let live = true;
    setFailed(false);
    apiFetch(`${API_URL}/services/catalog`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        if (live) setRows((await res.json()) as CatalogRow[]);
      })
      .catch(() => live && setFailed(true));
    // Only offers the button; without it the list works the same.
    apiFetch(`${API_URL}/services/defaults`)
      .then(async (res) => {
        if (res.ok && live) setDefaults((await res.json()) as { missing: number });
      })
      .catch(() => {});
    apiFetch(`${API_URL}/services/estimates`)
      .then(async (res) => {
        if (res.ok && live) setEstimates((await res.json()) as { missing: number });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [attempt]);

  const addDefaults = async () => {
    setAdding(true);
    setAdded(null);
    try {
      const res = await apiFetch(`${API_URL}/services/defaults`, { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
      const { created } = (await res.json()) as { created: number };
      setAdded(defaultsAddedText(created));
      if (created) go({ ocultar: null });
      setAttempt((n) => n + 1);
    } catch {
      setAdded("No se han podido añadir. Reintenta.");
    } finally {
      setAdding(false);
    }
  };

  const addEstimates = async () => {
    setEstimating(true);
    setAdded(null);
    try {
      const res = await apiFetch(`${API_URL}/services/estimates`, { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
      const { created } = (await res.json()) as { created: number };
      setAdded(estimatesAddedText(created));
      setAttempt((n) => n + 1);
    } catch {
      setAdded("No se han podido añadir. Reintenta.");
    } finally {
      setEstimating(false);
    }
  };

  // Turns on or off every rate the filters show, in parts of BULK_SIZE.
  const applyBulk = async (available: boolean, ids: string[]) => {
    setBulkBusy(true);
    setBulkDone(null);
    let done = 0;
    try {
      for (let i = 0; i < ids.length; i += BULK_SIZE) {
        const part = ids.slice(i, i + BULK_SIZE);
        const res = await apiFetch(`${API_URL}/services/availability`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: part, available }),
        });
        if (!res.ok) throw new Error(String(res.status));
        const set = new Set(part);
        setRows((all) => all && all.map((r) => (set.has(r.id) ? { ...r, available } : r)));
        done += part.length;
      }
      setBulkDone(bulkDoneText(done, available));
    } catch {
      setBulkDone(
        done
          ? `${bulkDoneText(done, available)} El resto no se ha podido cambiar; vuelve a intentarlo.`
          : "No se ha podido cambiar ninguna. Nada ha cambiado; vuelve a intentarlo.",
      );
    } finally {
      setBulkBusy(false);
      setBulk(null);
    }
  };

  const categories = rows ? categoryCounts(rows) : [];
  const matching = rows ? filterCatalog(rows, { q, category, hideUnavailable, onlyEstimated }) : [];
  const shown = matching.slice(0, limit);
  const filtered = Boolean(q.trim() || category || hideUnavailable || onlyEstimated);
  const toTurnOff = matching.filter((r) => r.available).map((r) => r.id);
  const toTurnOn = matching.filter((r) => !r.available).map((r) => r.id);
  // Daniel, 2026-12-15: for now only the main repairs show; the model rates of the rest can be hidden in one go (general services stay).
  const toHideMinor = rows ? rows.filter((r) => r.available && r.model && mainRank(r.name) >= 2).map((r) => r.id) : [];

  return (
    <div className={`${styles.page} ${openId ? styles.withCard : ""}`}>
      <section className={styles.listPane} aria-label="Servicios">
        <header className={styles.top}>
          <h1 className={styles.title}>Tarifas</h1>
          <Button variant="primary" size="sm" onClick={() => go({ servicio: "nuevo" })}>
            + Nuevo servicio
          </Button>
        </header>
        <RatesTabs current="lista" />
        {csv.actions.length > 0 && (
          <p className={styles.csvRow}>
            {csv.actions.map((a) =>
              a.href ? (
                <Link key={a.label} href={a.href} className={styles.csvLink}>
                  {a.icon}
                  {a.label}
                </Link>
              ) : (
                <Button key={a.label} size="sm" icon={a.icon} loading={a.disabled} loadingText={a.label} onClick={a.onClick}>
                  {a.label}
                </Button>
              ),
            )}
          </p>
        )}
        {csv.error && (
          <p role="alert" className={styles.error}>
            {csv.error}
          </p>
        )}
        {defaults && defaults.missing > 0 && (
          <p className={styles.defaults}>
            <span>
              {defaults.missing === 1
                ? "Falta 1 reparación habitual sin modelo."
                : `Faltan ${defaults.missing} reparaciones habituales sin modelo.`}{" "}
              Se añaden sin precio y no disponibles; tú les pones el precio.
            </span>
            <Button size="sm" loading={adding} loadingText="Añadiendo…" onClick={addDefaults}>
              Añadir servicios básicos
            </Button>
          </p>
        )}
        {estimates && estimates.missing > 0 && (
          <p className={styles.defaults}>
            <span>
              {estimates.missing.toLocaleString("es-ES")} tarifas por modelo sin precio todavía (pantalla, batería,
              conector, cámara, tapa). Se crean con un precio orientativo según la gama del modelo, para que lo
              ajustes después.
            </span>
            <Button size="sm" loading={estimating} loadingText="Añadiendo…" onClick={addEstimates}>
              Añadir tarifas orientativas
            </Button>
          </p>
        )}
        {added && (
          <p className={styles.muted} role="status">
            {added}
          </p>
        )}

        <input
          type="search"
          className={styles.search}
          placeholder="Servicio, modelo o marca: pantalla 12, bateria a54…"
          aria-label="Buscar servicio"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />

        <div className={styles.filters}>
          <div className={styles.chips} role="group" aria-label="Categoría">
            <button type="button" className={styles.chip} aria-pressed={!category} onClick={() => go({ categoria: null })}>
              Todas
            </button>
            {categories.map(([c, n]) => (
              <button
                key={c}
                type="button"
                className={styles.chip}
                aria-pressed={category === c}
                onClick={() => go({ categoria: category === c ? null : c })}
              >
                {c} <span className={styles.count}>{n}</span>
              </button>
            ))}
          </div>
          <Switch
            label="Ocultar no disponibles"
            checked={hideUnavailable}
            onChange={(on) => go({ ocultar: on ? "1" : null })}
          />
          <Switch
            label="Solo orientativos"
            checked={onlyEstimated}
            onChange={(on) => go({ orientativos: on ? "1" : null })}
          />
        </div>

        {toHideMinor.length > 0 && (
          <div className={styles.bulk} role="group" aria-label="Dejar solo lo principal">
            {!minorAsk ? (
              <>
                <span className={styles.muted}>Ahora salen tarifas de más reparaciones que Pantalla y Batería.</span>
                <Button size="sm" onClick={() => setMinorAsk(true)}>
                  Dejar solo Pantalla y Batería
                </Button>
              </>
            ) : (
              <>
                <span>
                  ¿Desactivar {countText(toHideMinor.length)} que no son de pantalla ni batería? Dejan de salir al crear
                  órdenes; no cambian precios ni las órdenes antiguas. Puedes volver a activarlas por categoría.
                </span>
                <Button
                  variant="danger"
                  size="sm"
                  loading={bulkBusy}
                  loadingText="Cambiando…"
                  onClick={() => void applyBulk(false, toHideMinor).then(() => setMinorAsk(false))}
                >
                  Sí, desactivar
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setMinorAsk(false)}>
                  No
                </Button>
              </>
            )}
          </div>
        )}

        {filtered && matching.length > 0 && (
          <div className={styles.bulk} role="group" aria-label="Cambiar las que se ven">
            {bulk === null ? (
              <>
                <span className={styles.muted}>Con las que se ven:</span>
                {toTurnOff.length > 0 && (
                  <Button size="sm" onClick={() => setBulk(false)}>
                    Desactivar {countText(toTurnOff.length)}
                  </Button>
                )}
                {toTurnOn.length > 0 && (
                  <Button size="sm" onClick={() => setBulk(true)}>
                    Activar {countText(toTurnOn.length)}
                  </Button>
                )}
              </>
            ) : (
              <>
                <span>
                  ¿{bulk ? "Activar" : "Desactivar"} {countText((bulk ? toTurnOn : toTurnOff).length)}?
                  {bulk ? "" : " Dejan de salir al crear órdenes; las órdenes antiguas no cambian."}
                </span>
                <Button
                  variant={bulk ? "primary" : "danger"}
                  size="sm"
                  loading={bulkBusy}
                  loadingText="Cambiando…"
                  onClick={() => applyBulk(bulk, bulk ? toTurnOn : toTurnOff)}
                >
                  Sí, {bulk ? "activar" : "desactivar"}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setBulk(null)}>
                  No
                </Button>
              </>
            )}
          </div>
        )}
        {bulkDone && (
          <p className={styles.muted} role="status">
            {bulkDone}
          </p>
        )}

        {failed && (
          <div role="alert" className={styles.error}>
            No se ha podido cargar el catálogo.{" "}
            <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>
              Reintentar
            </Button>
          </div>
        )}
        {!rows && !failed && <p className={styles.muted}>Cargando…</p>}
        {rows && rows.length === 0 && (
          <div className={styles.empty}>
            <p>Aún no hay servicios. Crea el primero con «+ Nuevo servicio».</p>
          </div>
        )}
        {rows && rows.length > 0 && matching.length === 0 && (
          <div className={styles.empty}>
            <p>Ningún servicio coincide{q.trim() ? ` con «${q.trim()}»` : ""}.</p>
            {filtered && (
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => {
                  setQ("");
                  go({ categoria: null, ocultar: null });
                }}
              >
                Quitar filtros
              </button>
            )}
          </div>
        )}
        {shown.length > 0 && (
          <>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Servicio</th>
                  <th className={styles.wide}>Categoría</th>
                  <th>Modelo · calidad</th>
                  <th className={styles.wide}>Tiempo</th>
                  <th className={styles.num}>Precio</th>
                  <th className={styles.wide}>Disponible</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => (
                  <tr
                    key={s.id}
                    className={[s.id === openId ? styles.selected : "", s.available ? "" : styles.off].join(" ")}
                    onClick={() => go({ servicio: s.id })}
                  >
                    <td>
                      <button
                        type="button"
                        className={styles.rowName}
                        onClick={(e) => {
                          e.stopPropagation();
                          go({ servicio: s.id });
                        }}
                      >
                        {s.name}
                      </button>
                      {s.description && <span className={styles.sub}>{s.description}</span>}
                    </td>
                    <td className={styles.wide}>{s.category ?? "—"}</td>
                    <td>{modelLabel(s)}</td>
                    <td className={`${styles.wide} ${styles.nowrap}`}>{s.estimatedTime ?? "—"}</td>
                    <td className={styles.num}>
                      {formatEur(s.price)}
                      {s.estimated && <span className={styles.sub}>Orientativo</span>}
                    </td>
                    <td className={styles.wide}>
                      <button
                        type="button"
                        className={`${styles.toggle} ${s.available ? styles.on : styles.offText}`}
                        aria-pressed={s.available}
                        aria-label={`${s.available ? "Desactivar" : "Activar"} ${s.name}`}
                        title={s.available ? "Pulsa para desactivarla" : "Pulsa para activarla"}
                        disabled={toggling === s.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          void toggle(s);
                        }}
                      >
                        {s.available ? "Disponible" : "No disponible"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {toggleProblem && (
              <p role="alert" className={styles.error}>
                {toggleProblem}
              </p>
            )}
            <p className={styles.muted}>
              {matching.length} {matching.length === 1 ? "servicio" : "servicios"}
              {matching.length !== rows?.length ? ` de ${rows?.length}` : ""}
              {shown.length < matching.length && ` · se ven ${shown.length}`}
            </p>
            {shown.length < matching.length && (
              <Button size="sm" onClick={() => setLimit((n) => n + PAGE)}>
                Ver {Math.min(PAGE, matching.length - shown.length)} más
              </Button>
            )}
          </>
        )}
      </section>

      {openId && rows && (
        <ServiceForm
          key={`${openId}-${attempt}`}
          id={creating ? undefined : openId}
          categories={categories.map(([c]) => c)}
          onSaved={(saved) => {
            go({ servicio: saved });
            setAttempt((n) => n + 1);
          }}
          onCancel={() => go({ servicio: null })}
          onDeleted={() => {
            setRows((all) => all && all.filter((r) => r.id !== openId));
            go({ servicio: null });
          }}
        />
      )}
    </div>
  );
}
