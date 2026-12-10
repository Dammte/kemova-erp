"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type DragEvent } from "react";
import { Download, Upload } from "lucide-react";
import { Button, Page, PageHeader, QuickFilters, Steps } from "@/components/ui";
import num from "@/components/ui/Numeric.module.css";
import {
  changeCount,
  downloadRates,
  importRows,
  importSummary,
  sendRates,
  type ImportKind,
  type ImportResult,
} from "./rateImport";
import styles from "./RateImport.module.css";

const LIST = "/tarifas?vista=lista";

const n = (v: number) => v.toLocaleString("es-ES");

const KIND_LABEL: Record<ImportKind, string> = {
  new: "Nuevas",
  changed: "Cambiadas",
  error: "Con error",
};

/**
 * Design R5 E·5.11 «Importar CSV»: a three-step page (Elegir archivo → Vista
 * previa → Aplicar). Nothing is loaded without going through the preview, and
 * every error names its row and how to fix it. The server loads a file only
 * when it has no errors, so a file with errors stops at the preview.
 */
export function RateImportPage() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<"export" | "preview" | "apply" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [kinds, setKinds] = useState<ImportKind[]>([]);
  const [dragging, setDragging] = useState(false);

  const step = done ? 2 : preview ? 1 : 0;

  const exportCopy = async () => {
    setBusy("export");
    setMessage(null);
    try {
      await downloadRates();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    setFile(chosen);
    setPreview(null);
    setKinds([]);
    setMessage(null);
    setBusy("preview");
    try {
      setPreview(await sendRates(chosen, false));
    } catch (e) {
      setFile(null);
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
      setDone(await sendRates(file, true));
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const restart = () => {
    setFile(null);
    setPreview(null);
    setDone(null);
    setKinds([]);
    setMessage(null);
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void choose(e.dataTransfer.files?.[0]);
  };

  const rows = preview ? importRows(preview) : [];
  const shown = kinds.length ? rows.filter((r) => kinds.includes(r.kind)) : rows;
  const errors = preview?.problems.length ?? 0;
  const changes = preview ? changeCount(preview) : 0;

  return (
    <Page width="read">
      <PageHeader
        title="Importar tarifas desde CSV"
        meta="Primero ves lo que cambia; nada se aplica sin la vista previa."
      />
      <Steps
        label="Pasos de la importación"
        current={step}
        steps={[{ label: "Elegir archivo" }, { label: "Vista previa" }, { label: "Aplicar" }]}
      />

      {message && (
        <p className={styles.message} role="alert">
          {message}
        </p>
      )}

      {step === 0 && (
        <section className={styles.body} aria-label="Elegir archivo">
          <p className={styles.backup}>
            <span>Exporta antes una copia. Si algo sale mal, podrás volver a importarla tal cual.</span>
            <Button
              size="sm"
              icon={<Download size={16} aria-hidden />}
              loading={busy === "export"}
              loadingText="Exportando…"
              onClick={() => void exportCopy()}
            >
              Exportar copia
            </Button>
          </p>
          <button
            type="button"
            className={styles.drop}
            data-dragging={dragging || undefined}
            disabled={busy === "preview"}
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={drop}
          >
            <Upload size={24} aria-hidden />
            <strong>
              {busy === "preview" ? "Leyendo el archivo…" : "Arrastra el archivo CSV o pulsa para elegirlo"}
            </strong>
            <span className={styles.hint}>
              Columnas: marca; modelo; reparación; precio y, si quieres, calidad, minutos, tiempo, nota, orientativo,
              disponible · separador «;» · decimales con coma
            </span>
          </button>
          <input
            ref={input}
            type="file"
            accept=".csv,text/csv"
            hidden
            aria-label="Archivo CSV de tarifas"
            onChange={(e) => void choose(e.target.files?.[0])}
          />
        </section>
      )}

      {step === 1 && preview && (
        <section className={styles.body} aria-label="Vista previa de la importación">
          <p className={styles.file}>
            <strong>{file?.name}</strong> · {n(preview.rows + errors)}{" "}
            {preview.rows + errors === 1 ? "fila leída" : "filas leídas"}
          </p>
          <p className={styles.summary}>{importSummary(preview)}</p>
          <QuickFilters
            label="Filtrar la vista previa"
            filters={[
              { id: "new", label: KIND_LABEL.new, count: preview.created },
              { id: "changed", label: KIND_LABEL.changed, count: preview.updated },
              { id: "error", label: KIND_LABEL.error, count: errors },
            ]}
            active={kinds}
            onToggle={(k) => setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]))}
            onClear={() => setKinds([])}
          />
          {errors > 0 && (
            <p className={styles.errors} role="alert">
              {errors === 1 ? "1 fila tiene un error" : `${n(errors)} filas tienen un error`}. Corrígelas en el archivo
              y vuelve a elegirlo: no se aplica nada hasta que el archivo esté limpio.
            </p>
          )}
          {shown.length > 0 ? (
            <div className={styles.tableWrap}>
              <table className={`${num.table} ${styles.table}`} aria-label="Cambios del archivo">
                <thead>
                  <tr>
                    <th scope="col" className={num.num}>
                      Fila
                    </th>
                    <th scope="col">Tarifa</th>
                    <th scope="col">Cambio</th>
                    <th scope="col">Qué hacer</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={`${r.kind}-${r.line}-${r.todo}`} data-kind={r.kind}>
                      <td className={num.num}>{r.line}</td>
                      <td>{r.rate}</td>
                      <td className={styles.change}>{r.change}</td>
                      <td>{r.todo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {(preview.changes.length < preview.created + preview.updated || errors > preview.problems.length) && (
                <p className={styles.hint}>Se muestran las primeras filas de cada tipo.</p>
              )}
            </div>
          ) : (
            <p className={styles.hint}>
              {kinds.length ? "Ninguna fila de este tipo." : "El archivo no cambia ningún precio."}
            </p>
          )}
        </section>
      )}

      {step === 2 && done && (
        <section className={styles.done} aria-label="Resultado de la importación">
          <h2>Tarifas actualizadas</h2>
          <p>
            {n(done.created)} {done.created === 1 ? "nueva" : "nuevas"} y {n(done.updated)}{" "}
            {done.updated === 1 ? "cambiada" : "cambiadas"}. {importSummary(done)}
          </p>
        </section>
      )}

      <footer className={styles.foot}>
        {step === 0 && (
          <>
            <Button variant="ghost" onClick={() => router.push(LIST)}>
              Cancelar
            </Button>
            <Button variant="primary" disabledReason="Elige un archivo">
              Aplicar
            </Button>
          </>
        )}
        {step === 1 && (
          <>
            <Button variant="ghost" onClick={restart}>
              Elegir otro archivo
            </Button>
            <Button
              variant="primary"
              loading={busy === "apply"}
              loadingText="Aplicando…"
              disabledReason={
                errors > 0
                  ? `Corrige ${errors === 1 ? "la fila con error" : `las ${n(errors)} filas con error`}`
                  : changes === 0
                    ? "El archivo no cambia nada"
                    : undefined
              }
              onClick={() => void apply()}
            >
              Aplicar {n(changes)} {changes === 1 ? "cambio" : "cambios"}
            </Button>
          </>
        )}
        {step === 2 && (
          <>
            <Button variant="ghost" onClick={restart}>
              Importar otro archivo
            </Button>
            <Button variant="primary" onClick={() => router.push(LIST)}>
              Ver tarifas
            </Button>
          </>
        )}
      </footer>
    </Page>
  );
}
