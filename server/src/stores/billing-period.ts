import { BadRequestException } from '@nestjs/common';

export type PeriodKind = 'month' | 'week';

export interface Period {
  kind: PeriodKind;
  /** First day, AAAA-MM-DD, included. */
  from: string;
  /** Day after the last one, AAAA-MM-DD. */
  to: string;
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const WEEK = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/;
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Monday of ISO week 1 of the year (the week with 4 January). */
const week1Monday = (year: number) => {
  const jan4 = Date.UTC(year, 0, 4);
  const weekday = (new Date(jan4).getUTCDay() + 6) % 7; // Monday = 0
  return jan4 - weekday * DAY;
};

/** Today in Madrid, AAAA-MM-DD. */
export const todayMadrid = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

/** «O-KE-0042»: the invoice of a single order (Daniel, 2026-12-15). */
export const isOrderKey = (key: string) => /^O-[A-Za-z0-9-]{1,30}$/.test(key);
export const orderKey = (code: string) => `O-${code}`;
export const orderCodeOf = (key: string) => key.slice(2);

/**
 * What a billing period key stands for: «2026-12» is a calendar month and
 * «2026-W51» an ISO week (Monday to Sunday). Daniel, 2026-12-15.
 */
export function parsePeriod(key: string): Period {
  const m = MONTH.exec(key);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    return {
      kind: 'month',
      from: iso(Date.UTC(year, month - 1, 1)),
      to: iso(Date.UTC(year, month, 1)),
    };
  }
  const w = WEEK.exec(key);
  if (w) {
    const year = Number(w[1]);
    const week = Number(w[2]);
    const start = week1Monday(year) + (week - 1) * 7 * DAY;
    // Week 53 only exists in some years: it must not spill into week 1.
    if (start >= week1Monday(year + 1)) {
      throw new BadRequestException(
        `El año ${year} no tiene la semana ${week}`,
      );
    }
    return { kind: 'week', from: iso(start), to: iso(start + 7 * DAY) };
  }
  throw new BadRequestException(
    'El periodo debe tener la forma AAAA-MM o AAAA-Www',
  );
}

/** The period of the given kind that today falls in. */
export function currentKey(kind: PeriodKind): string {
  const today = todayMadrid();
  if (kind === 'month') return today.slice(0, 7);
  const t = Date.parse(today);
  // The ISO year of a date is the one of its Thursday.
  const thursday = t + (3 - ((new Date(t).getUTCDay() + 6) % 7)) * DAY;
  const year = new Date(thursday).getUTCFullYear();
  const week = Math.floor((thursday - week1Monday(year)) / (7 * DAY)) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Has the period ended (its last day is past)? An order's has, once finished. */
export const isClosed = (key: string) =>
  isOrderKey(key) || parsePeriod(key).to <= todayMadrid();

/** Has it started? */
export const hasStarted = (key: string) =>
  isOrderKey(key) || parsePeriod(key).from <= todayMadrid();

/** Does the month or week `key` include the day AAAA-MM-DD? */
export function covers(key: string, day: string): boolean {
  const { from, to } = parsePeriod(key);
  return from <= day && day < to;
}

/** Do two periods share any day? */
export function overlaps(a: string, b: string): boolean {
  const x = parsePeriod(a);
  const y = parsePeriod(b);
  return x.from < y.to && y.from < x.to;
}
