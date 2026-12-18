/** How far back an order's entry date can go: enough to type in old paperwork. */
export const MAX_BACKDATE_DAYS = 730;

/**
 * Why an order cannot take this entry date, or null. Orders typed in later
 * can go back in time, but never into the future, nor after the order was
 * finished or delivered.
 */
export function receivedAtProblem(
  when: Date,
  now: Date,
  finishedAt?: Date | null,
  deliveredAt?: Date | null,
): string | null {
  if (Number.isNaN(when.getTime())) return 'La fecha no es válida.';
  // A minute of margin for the clock of the computer at the counter.
  if (when.getTime() > now.getTime() + 60_000)
    return 'La fecha de entrada no puede ser futura.';
  if (now.getTime() - when.getTime() > MAX_BACKDATE_DAYS * 86_400_000)
    return 'La fecha de entrada no puede ser de hace más de dos años.';
  const after = [finishedAt, deliveredAt].find(
    (d) => d && d.getTime() < when.getTime(),
  );
  if (after)
    return 'La fecha de entrada no puede ser posterior a cuando se terminó o entregó.';
  return null;
}

const MADRID = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** «03/12/2026, 10:00» in Madrid, for the history. */
export const madridDateTime = (d: Date) => MADRID.format(d);

/**
 * Why a finish or delivery date cannot be set, or null (Daniel, 2026-12-18).
 * They default to the moment the button was pressed and can be moved when
 * the work was recorded later: never into the future, never before the order
 * came in, and the delivery never before the finish.
 */
export function workDatesProblem(
  next: { finishedAt?: Date; deliveredAt?: Date },
  order: {
    createdAt: Date;
    finishedAt?: Date | null;
    deliveredAt?: Date | null;
  },
  now: Date,
): string | null {
  const finished = next.finishedAt ?? order.finishedAt ?? null;
  const delivered = next.deliveredAt ?? order.deliveredAt ?? null;
  for (const [label, when] of [
    ['terminó', next.finishedAt],
    ['entregó', next.deliveredAt],
  ] as const) {
    if (!when) continue;
    if (Number.isNaN(when.getTime())) return 'La fecha no es válida.';
    if (when.getTime() > now.getTime() + 60_000)
      return `La fecha en que se ${label} no puede ser futura.`;
    if (when.getTime() < order.createdAt.getTime())
      return `La fecha en que se ${label} no puede ser anterior a la entrada de la orden.`;
    if (now.getTime() - when.getTime() > MAX_BACKDATE_DAYS * 86_400_000)
      return `La fecha en que se ${label} no puede ser de hace más de dos años.`;
  }
  if (finished && delivered && delivered.getTime() < finished.getTime())
    return 'La entrega no puede ser anterior a cuando se terminó.';
  return null;
}
