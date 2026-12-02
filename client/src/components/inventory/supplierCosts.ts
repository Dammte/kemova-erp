/** GET /api/supplier-costs: the run going on, or else the last one. */
export interface CostRun {
  trigger: "manual" | "nightly";
  startedAt: string;
  finishedAt: string | null;
  checked: number;
  changed: number;
  notFound: number;
  ambiguous: number;
  noPrice: number;
  left: number;
  problems: string[];
}

export interface CostStatus {
  running: boolean;
  run: CostRun | null;
  /** Parts with a supplier reference. */
  parts: number;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What the last run did, in a line; null when nothing has run since the server started. */
export function costRunLine(s: CostStatus): string | null {
  if (s.running) return "Leyendo los precios del proveedor…";
  const r = s.run;
  if (!r) return null;
  const parts = [
    `${r.trigger === "nightly" ? "Revisión nocturna" : "Última vez"} (${when(r.finishedAt ?? r.startedAt)}): ${plural(r.checked, "pieza consultada", "piezas consultadas")}`,
    plural(r.changed, "precio cambiado", "precios cambiados"),
  ];
  const review = r.notFound + r.ambiguous + r.noPrice;
  if (review) parts.push(`${plural(review, "por revisar", "por revisar")}`);
  if (r.left) parts.push(`${r.left} para la próxima`);
  return `${parts.join(", ")}.${r.problems.length ? ` ${r.problems.join(" ")}` : ""}`;
}
