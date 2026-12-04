"use client";

import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { Button } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { qualityLabel } from "@/lib/qualities";
import styles from "./Services.module.css";

/** POST /api/services/import: what loading the file did, or would do. */
export interface ImportResult {
  applied: boolean;
  rows: number;
  newBrands: number;
  newModels: number;
  created: number;
  updated: number;
  unchanged: number;
  hidden: number;
  kept: number;
  changes: {
    line: number;
    brand: string;
    model: string;
    repair: string;
    quality: string | null;
    from: number | null;
    to: number;
  }[];
  problems: { line: number; message: string }[];
}

const n = (v: number) => v.toLocaleString("es-ES");

/** «1.240 tarifas: 300 nuevas, 900 cambian de precio…», only the parts that happen. */
export function importSummary(r: ImportResult): string {
  const parts = [
    r.created && `${n(r.created)} nuevas`,
    r.updated && `${n(r.updated)} cambian`,
    r.unchanged && `${n(r.unchanged)} sin cambios`,
    r.hidden && `${n(r.hidden)} orientativas dejan de ofrecerse`,
    r.kept && `${n(r.kept)} puestas a mano se mantienen`,
    r.newModels && `${n(r.newModels)} modelos nuevos`,
    r.newBrands && `${n(r.newBrands)} marcas nuevas`,
  ].filter(Boolean);
  return `${n(r.rows)} ${r.rows === 1 ? "tarifa" : "tarifas"} en el archivo${parts.length ? `: ${parts.join(", ")}` : ""}.`;
}

const SHOWN = 20;

/**
 * Tarifas › Lista: «Exportar tarifas» saves the price list as a CSV for Excel;
 * «Importar tarifas» first shows what the file would change and only loads it
 * when confirmed. It never deletes: estimated rates it replaces stop being offered.
 */
export function RateImport({ onImported }: { onImported: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<"export" | "preview" | "apply" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const exportRates = async () => {
    setBusy("export");
    setMessage(null);
    try {
      const res = await apiFetch(`${API_URL}/services/export`);
      if (!res.ok) throw new Error(String(res.status));
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `tarifas-kemova-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setMessage("No se ha podido exportar. Reintenta.");
    } finally {
      setBusy(null);
    }
  };

  const send = async (chosen: File, apply: boolean): Promise<ImportResult> => {
    const body = new FormData();
    body.append("file", chosen);
    const res = await apiFetch(`${API_URL}/services/import${apply ? "?apply=true" : ""}`, { method: "POST", body });
    if (!res.ok) throw new Error(await errorMessage(res, "No se ha podido leer el archivo."));
    return (await res.json()) as ImportResult;
  };

  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    setFile(chosen);
    setPreview(null);
    setMessage(null);
    setBusy("preview");
    try {
      setPreview(await send(chosen, false));
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  };

  const apply = async () => {
    if (!file) return;
    setBusy("apply");
    setMessage(null);
    try {
      const done = await send(file, true);
      setPreview(null);
      setFile(null);
      setMessage(`Importado. ${importSummary(done)}`);
      onImported();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const changes = preview && preview.created + preview.updated + preview.hidden + preview.newModels + preview.newBrands;
  return (
    <section className={styles.import} aria-label="Importar y exportar tarifas">
      <p className={styles.importRow}>
        <Button size="sm" icon={<Download size={16} aria-hidden />} loading={busy === "export"} loadingText="Exportando…" onClick={() => void exportRates()}>
          Exportar tarifas
        </Button>
        <Button size="sm" icon={<Upload size={16} aria-hidden />} loading={busy === "preview"} loadingText="Leyendo…" onClick={() => input.current?.click()}>
          Importar tarifas
        </Button>
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv"
          hidden
          aria-label="Archivo CSV de tarifas"
          onChange={(e) => void choose(e.target.files?.[0])}
        />
      </p>
      {message && (
        <p className={styles.muted} role="status">
          {message}
        </p>
      )}
      {preview && (
        <div className={styles.importPreview} role="region" aria-label="Vista previa de la importación">
          <p>
            <strong>{file?.name}</strong>: {importSummary(preview)}
          </p>
          {preview.problems.length > 0 ? (
            <>
              <p className={styles.error} role="alert">
                {preview.problems.length === 1 ? "1 fila tiene" : `${n(preview.problems.length)} filas tienen`} un problema.
                Corrígelas en el archivo y vuelve a elegirlo; no se ha cambiado nada.
              </p>
              <ul className={styles.problems}>
                {preview.problems.slice(0, SHOWN).map((p) => (
                  <li key={`${p.line}-${p.message}`}>
                    Fila {p.line}: {p.message}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              {preview.changes.length > 0 && (
                <div className={styles.tableWrap}>
                  <table className={styles.changes} aria-label="Cambios de precio">
                    <thead>
                      <tr>
                        <th scope="col">Modelo</th>
                        <th scope="col">Reparación</th>
                        <th scope="col">Antes</th>
                        <th scope="col">Después</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.changes.slice(0, SHOWN).map((c) => (
                        <tr key={c.line}>
                          <td>
                            {c.brand} {c.model}
                          </td>
                          <td>
                            {c.repair}
                            {c.quality && ` · ${qualityLabel(c.quality)}`}
                          </td>
                          <td>{c.from === null ? "Nueva" : formatEur(c.from)}</td>
                          <td>{formatEur(c.to)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {preview.changes.length > SHOWN && (
                    <p className={styles.muted}>Y {n(preview.created + preview.updated - SHOWN)} cambios más.</p>
                  )}
                </div>
              )}
              <p className={styles.muted}>
                Antes de importar, guarda una copia con «Exportar tarifas»: con ella puedes volver a cargar los precios de
                hoy.
              </p>
              <p className={styles.importRow}>
                <Button
                  variant="primary"
                  size="sm"
                  loading={busy === "apply"}
                  loadingText="Importando…"
                  disabledReason={changes ? undefined : "El archivo no cambia nada"}
                  onClick={() => void apply()}
                >
                  Importar {n(preview.rows)} tarifas
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>
                  Cancelar
                </Button>
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
