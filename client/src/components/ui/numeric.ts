/**
 * Design R5 D «Reglas de tabla numérica»: rows with nothing in them are not
 * listed one by one; a run of them reads as one dimmed row
 * («ene–ago 2026 · sin actividad»).
 */
export type NumericRun<T> =
  | { kind: "row"; row: T }
  | { kind: "quiet"; rows: T[] };

/** Groups each run of consecutive quiet rows, keeping the order. */
export function groupQuiet<T>(
  rows: readonly T[],
  quiet: (row: T) => boolean,
): NumericRun<T>[] {
  const out: NumericRun<T>[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (!quiet(row)) out.push({ kind: "row", row });
    else if (last?.kind === "quiet") last.rows.push(row);
    else out.push({ kind: "quiet", rows: [row] });
  }
  return out;
}

/** True when every amount is zero (or missing): nothing happened. */
export const allZero = (
  ...values: (string | number | null | undefined)[]
): boolean => values.every((v) => Number(v ?? 0) === 0);
