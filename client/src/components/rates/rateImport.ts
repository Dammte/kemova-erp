import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { qualityLabel } from "@/lib/qualities";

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

export type ImportKind = "new" | "changed" | "error";

/** One row of the preview table: Fila · Tarifa · Cambio · Qué hacer. */
export interface ImportRow {
  line: number;
  kind: ImportKind;
  rate: string;
  change: string;
  todo: string;
}

const n = (v: number) => v.toLocaleString("es-ES");

/** «1.240 tarifas: 300 nuevas, 900 cambian…», only the parts that happen. */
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

/** What applying the file changes: new and changed rates, hidden estimates, new models and brands. */
export function changeCount(r: ImportResult): number {
  return r.created + r.updated + r.hidden + r.newModels + r.newBrands;
}

/** The preview rows in file order: errors say how to fix them. */
export function importRows(r: ImportResult): ImportRow[] {
  const rows: ImportRow[] = [
    ...r.changes.map((c) => ({
      line: c.line,
      kind: (c.from === null ? "new" : "changed") as ImportKind,
      rate: [c.repair, `${c.brand} ${c.model}`, c.quality && qualityLabel(c.quality)].filter(Boolean).join(" · "),
      change: c.from === null ? `nueva · ${formatEur(c.to)}` : `${formatEur(c.from)} → ${formatEur(c.to)}`,
      todo: c.from === null ? "Se añade" : "Se actualiza",
    })),
    ...r.problems.map((p) => ({
      line: p.line,
      kind: "error" as const,
      rate: "",
      change: "error",
      todo: p.message,
    })),
  ];
  return rows.sort((a, b) => a.line - b.line);
}

/** GET /services/export as a file named by today's date. */
export async function downloadRates(): Promise<void> {
  const res = await apiFetch(`${API_URL}/services/export`);
  if (!res.ok) throw new Error("No se ha podido exportar. Reintenta.");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `tarifas-kemova-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** POST the file; without apply the server only says what would change. */
export async function sendRates(file: File, apply: boolean): Promise<ImportResult> {
  const body = new FormData();
  body.append("file", file);
  const res = await apiFetch(`${API_URL}/services/import${apply ? "?apply=true" : ""}`, { method: "POST", body });
  if (!res.ok) throw new Error(await errorMessage(res, "No se ha podido leer el archivo."));
  return (await res.json()) as ImportResult;
}
