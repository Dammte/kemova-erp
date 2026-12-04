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
