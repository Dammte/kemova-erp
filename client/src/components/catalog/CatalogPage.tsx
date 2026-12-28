"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { typeIcon } from "@/components/intake/DevicePicker";
import { Button, Page, PageHeader, Select, SelectCards, SelectTiles, TextField } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import {
  DEVICE_TYPES,
  duplicateGroups,
  filterModels,
  mergeSummary,
  namesList,
  suggestedKeep,
  type CatalogModel,
  type DeviceType,
} from "./catalog";
import styles from "./Catalog.module.css";

const TYPE_OPTIONS = DEVICE_TYPES.map(([value, label]) => ({ value, label }));
const SCREEN_OPTIONS = [
  { value: "oled" as const, label: "Pantalla Oled" },
  { value: "lcd" as const, label: "Pantalla LCD" },
];
const TYPE_TILES = DEVICE_TYPES.map(([value, label]) => ({ value, label, icon: typeIcon(value, 24) }));

/** Design R2 3.8: partners only, like the menu entry. */
export function CatalogPage() {
  const { user } = useAuth();
  if (user && user.role !== "SUPER_ADMIN") {
    return (
      <Page>
        <div className={styles.empty}>
          <p>
            <strong>Sin permiso.</strong> El catálogo de marcas y modelos lo
            gestiona el administrador.
          </p>
          <Link href="/panel" className={styles.link}>
            Volver al Panel
          </Link>
        </div>
      </Page>
    );
  }
  return <Catalog />;
}

const URL = `${API_URL}/catalog/models`;

/** Models per page: some 560 in one table were too long to scroll (Daniel, 2026-12-03). */
export const CATALOG_PAGE = 50;

function Catalog() {
  const [rows, setRows] = useState<CatalogModel[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState("");
  // The page counts within one search; another search starts again at 1.
  const [paging, setPaging] = useState({ query: "", page: 1 });
  const page = paging.query === query ? paging.page : 1;
  const [problem, setProblem] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [merging, setMerging] = useState<CatalogModel[] | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(false);
    apiFetch(URL)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as CatalogModel[];
        if (live) setRows(body);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [reload]);

  /** Sends a change; answers whether it went through. */
  const change = async (
    url: string,
    init: RequestInit,
    fallback: string,
  ): Promise<boolean> => {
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
      return true;
    } catch {
      setProblem(`${fallback} Revisa la conexión y vuelve a intentarlo.`);
      return false;
    } finally {
      setReload((n) => n + 1);
    }
  };

  const patch = (row: CatalogModel, body: object, fallback: string) =>
    change(
      `${URL}/${row.id}`,
      { method: "PATCH", body: JSON.stringify(body) },
      fallback,
    );

  if (failed && !rows) {
    return (
      <Page label="Marcas y modelos">
        <PageHeader title="Marcas y modelos" />
        <p className={styles.error} role="alert">
          No se ha podido cargar el catálogo.{" "}
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => setReload((n) => n + 1)}
          >
            Reintentar
          </button>
        </p>
      </Page>
    );
  }

  const groups = rows ? duplicateGroups(rows) : [];
  const found = rows ? filterModels(rows, query) : [];
  const pages = Math.max(1, Math.ceil(found.length / CATALOG_PAGE));
  const shown = found.slice((Math.min(page, pages) - 1) * CATALOG_PAGE, Math.min(page, pages) * CATALOG_PAGE);
  const turn = (next: number) => {
    setPaging({ query, page: next });
    document.querySelector('[aria-label="Marcas y modelos"]')?.scrollIntoView?.({ block: "start" });
  };

  return (
    <Page label="Marcas y modelos">
      <PageHeader
        title="Marcas y modelos"
        primary={
          !creating && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              Nuevo modelo
            </Button>
          )
        }
      />
      <input
        type="search"
        className={styles.search}
        placeholder="Buscar marca o modelo…"
        aria-label="Buscar marca o modelo"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {creating && (
        <NewModelForm
          onCancel={() => setCreating(false)}
          onSave={async (body) => {
            const ok = await change(
              URL,
              { method: "POST", body: JSON.stringify(body) },
              "No se ha podido crear el modelo.",
            );
            if (ok) {
              setCreating(false);
              // The new model shows on its own, ready to check.
              setQuery(body.name);
            }
          }}
        />
      )}

      {merging ? (
        <MergePanel
          group={merging}
          onCancel={() => setMerging(null)}
          onMerge={async (keep) => {
            for (const from of merging.filter((r) => r.id !== keep.id)) {
              const ok = await change(
                `${URL}/${keep.id}/merge`,
                { method: "POST", body: JSON.stringify({ fromId: from.id }) },
                `No se ha podido unir ${from.name}.`,
              );
              if (!ok) return;
            }
            setMerging(null);
          }}
        />
      ) : (
        groups.map((g) => (
          <div key={g[0].id} className={styles.warn} role="status">
            <p>
              Posibles duplicados: {namesList(g)}
              {g[0].brand && ` (${g[0].brand.name})`}.
            </p>
            <Button size="sm" onClick={() => setMerging(g)}>
              Revisar y unir
            </Button>
          </div>
        ))
      )}

      {problem && (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      )}

      {!rows ? (
        <p className={styles.muted}>Cargando modelos…</p>
      ) : rows.length === 0 ? (
        <div className={styles.empty}>
          <p>Aún no hay modelos. Crea el primero con «Nuevo modelo».</p>
        </div>
      ) : found.length === 0 ? (
        <p className={styles.muted}>Ningún modelo coincide con «{query}».</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Marca</th>
                <th scope="col">Modelo</th>
                <th scope="col">Tipo</th>
                <th scope="col" className={styles.num}>
                  Equipos
                </th>
                <th scope="col" className={styles.num}>
                  Tarifas
                </th>
                <th scope="col">
                  <span className={styles.hidden}>Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.id} data-inactive={row.active ? undefined : ""}>
                  <td className={styles.brandCell}>{row.brand?.name ?? "—"}</td>
                  <td className={styles.modelCell}>
                    {renaming === row.id ? (
                      <RenameForm
                        row={row}
                        onCancel={() => setRenaming(null)}
                        onSave={async (name) => {
                          if (
                            await patch(
                              row,
                              { name },
                              "No se ha podido renombrar el modelo.",
                            )
                          )
                            setRenaming(null);
                        }}
                      />
                    ) : (
                      <>
                        <span className={styles.name}>{row.name}</span>
                        {row.duplicates.length > 0 && (
                          <span className={styles.badgeWarn}>¿Duplicado?</span>
                        )}
                        {!row.active && (
                          <span className={styles.badge}>Desactivado</span>
                        )}
                      </>
                    )}
                  </td>
                  <td>
                    <Select
                      label={`Tipo de ${row.name}`}
                      hideLabel
                      placeholder="Sin tipo"
                      className={styles.typePick}
                      options={TYPE_OPTIONS}
                      value={row.deviceType ?? null}
                      onChange={(deviceType) =>
                        void patch(row, { deviceType }, "No se ha podido cambiar el tipo.")
                      }
                    />
                    <Select
                      label={`Pantalla de ${row.name}`}
                      hideLabel
                      className={styles.typePick}
                      options={SCREEN_OPTIONS}
                      value={row.screenType}
                      onChange={(screenType) =>
                        void patch(row, { screenType }, "No se ha podido cambiar el tipo de pantalla.")
                      }
                    />
                  </td>
                  <td className={styles.num} data-label="Equipos">
                    {row.devices}
                  </td>
                  <td className={styles.num} data-label="Tarifas">
                    {row.rates}
                  </td>
                  <td className={styles.actions}>
                    <button
                      type="button"
                      className={styles.linkButton}
                      aria-label={`Renombrar ${row.name}`}
                      onClick={() => setRenaming(row.id)}
                    >
                      Renombrar
                    </button>
                    <button
                      type="button"
                      className={styles.linkButton}
                      aria-label={`${row.active ? "Desactivar" : "Reactivar"} ${row.name}`}
                      onClick={() =>
                        void patch(
                          row,
                          { active: !row.active },
                          "No se ha podido cambiar el modelo.",
                        )
                      }
                    >
                      {row.active ? "Desactivar" : "Reactivar"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className={styles.pager} aria-label="Páginas">
          <Button
            size="sm"
            disabledReason={page <= 1 ? "Es la primera página" : undefined}
            onClick={() => turn(page - 1)}
          >
            Anterior
          </Button>
          <span className={styles.muted}>
            Página {Math.min(page, pages)} de {pages} · {found.length} modelos
          </span>
          <Button
            size="sm"
            disabledReason={page >= pages ? "Es la última página" : undefined}
            onClick={() => turn(page + 1)}
          >
            Siguiente
          </Button>
        </nav>
      )}
      <p className={styles.muted}>
        El tipo de cada modelo es el que se propone al dar de alta un equipo. Un
        modelo desactivado no se ofrece en el alta ni en las tarifas, pero sus
        equipos y tarifas se conservan.
      </p>
    </Page>
  );
}

function RenameForm({
  row,
  onSave,
  onCancel,
}: {
  row: CatalogModel;
  onSave: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(row.name);
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    await onSave(name.trim());
    setSaving(false);
  };
  return (
    <form
      className={styles.rename}
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
      aria-label={`Renombrar ${row.name}`}
    >
      <TextField
        label="Nuevo nombre"
        value={name}
        maxLength={50}
        autoFocus
        onChange={(e) => setName(e.target.value)}
      />
      <div className={styles.formActions}>
        <Button
          type="submit"
          size="sm"
          variant="primary"
          loading={saving}
          disabledReason={name.trim() ? undefined : "Escribe el nombre."}
        >
          Guardar
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function MergePanel({
  group,
  onMerge,
  onCancel,
}: {
  group: CatalogModel[];
  onMerge: (keep: CatalogModel) => Promise<void>;
  onCancel: () => void;
}) {
  const [keepId, setKeepId] = useState(() => suggestedKeep(group).id);
  const [saving, setSaving] = useState(false);
  const keep = group.find((r) => r.id === keepId) ?? group[0];
  return (
    <section className={styles.merge} aria-label="Unir duplicados">
      <h2 className={styles.subtitle}>
        Unir {namesList(group)}
        {group[0].brand && ` (${group[0].brand.name})`}
      </h2>
      <SelectCards
        label="¿Cuál se conserva?"
        options={group.map((r) => ({
          value: r.id,
          label: r.name,
          sub: `${r.devices} ${r.devices === 1 ? "equipo" : "equipos"} · ${r.rates} ${r.rates === 1 ? "tarifa" : "tarifas"}`,
        }))}
        value={keepId}
        onChange={setKeepId}
      />
      <p>{mergeSummary(keep, group)}</p>
      <div className={styles.formActions}>
        <Button
          variant="primary"
          loading={saving}
          loadingText="Uniendo…"
          onClick={async () => {
            setSaving(true);
            await onMerge(keep);
            setSaving(false);
          }}
        >
          Unir en «{keep.name}»
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </section>
  );
}

interface NewModel {
  brandId: string;
  name: string;
  deviceType?: DeviceType;
}

/** «Nuevo modelo»: a brand, a name and, if known, its type. */
function NewModelForm({
  onSave,
  onCancel,
}: {
  onSave: (body: NewModel) => Promise<void>;
  onCancel: () => void;
}) {
  const [brands, setBrands] = useState<{ id: string; name: string }[] | null>(null);
  const [brandId, setBrandId] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<DeviceType | "">("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    apiFetch(`${API_URL}/brands`)
      .then(async (res) => (res.ok ? ((await res.json()) as { id: string; name: string }[]) : []))
      .catch(() => [])
      .then((list) => {
        if (!live) return;
        setBrands([...list].sort((a, b) => a.name.localeCompare(b.name, "es")));
      });
    return () => {
      live = false;
    };
  }, []);

  const missing = !brandId ? "Elige la marca." : !name.trim() ? "Escribe el nombre." : undefined;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (missing || saving) return;
    setSaving(true);
    await onSave({ brandId, name: name.trim(), ...(type ? { deviceType: type } : {}) });
    setSaving(false);
  };

  return (
    <form
      className={styles.merge}
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
      aria-label="Nuevo modelo"
    >
      <h2 className={styles.subtitle}>Nuevo modelo</h2>
      <div className={styles.newFields}>
        <Select
          label="Marca"
          placeholder={brands ? "Elige la marca" : "Cargando marcas…"}
          options={(brands ?? []).map((b) => ({ value: b.id, label: b.name }))}
          value={brandId || null}
          onChange={setBrandId}
        />
        <TextField label="Modelo" value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />
      </div>
      <SelectTiles
        label="Tipo"
        labelNote="opcional"
        columns={4}
        options={TYPE_TILES}
        value={type || null}
        onChange={setType}
      />
      <div className={styles.formActions}>
        <Button type="submit" variant="primary" loading={saving} disabledReason={missing}>
          Crear modelo
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
