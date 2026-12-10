// «1.234,56 €»: Spanish leaves 4-digit amounts ungrouped by default; tables
// read better with the point always there (design R5 D).
const eur = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  useGrouping: "always",
});

/**
 * Formats an amount as euros ("25,00 €"). Accepts the string decimals the API
 * returns. A negative one takes the typographic minus, glued to the number
 * («−560,41 €»), the only sign the app uses (design R5 D, tabla numérica).
 */
export const formatEur = (value: number | string | null | undefined): string =>
  // «+ 0» turns −0 into 0, so a rounded nothing never reads «−0,00 €».
  eur.format(Number(value ?? 0) + 0).replace(/^-/, "\u2212");

/** A movement with its sign: «+50,00 €» in, «−12,50 €» out, «0,00 €». */
export const formatSignedEur = (value: number | string | null | undefined): string => {
  const n = Number(value ?? 0);
  return n > 0 ? `+${formatEur(n)}` : formatEur(n);
};

/** The order number people read (MP-0142); the id prefix only for data that predates it. */
export const orderCode = (order: { id: string; code?: string }): string =>
  order.code ?? `#${order.id.substring(0, 8).toUpperCase()}`;

/** Estimated time is free text ("2", "1-2 horas"); only bare numbers get the "h" unit. */
export const formatEstimatedTime = (value: string | number): string => {
  const text = String(value).trim();
  return /^\d+([.,]\d+)?$/.test(text) ? `${text} h` : text;
};
