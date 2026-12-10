/** GET /api/today (design 3.1). */
export interface List<T> {
  total: number;
  rows: T[];
}
export interface TodaySummary {
  date: string;
  counts: {
    received: number;
    receivedLastWeek: number;
    inProgress: number;
    inProgressUrgent: number;
    waitingParts: number;
    waitingPartsLate: number;
    ready: number;
    readyNotNotified: number;
    collectedToday: string;
    pendingBalance: string;
  };
  toNotify: List<{ id: string; code: string; clientName: string; model: string | null; days: number }>;
  lateParts: List<{ id: string; code: string; clientName: string; model: string | null; days: number }>;
  uncollected: List<{
    id: string;
    code: string;
    clientName: string;
    phone: string | null;
    model: string | null;
    days: number;
    balance: string;
    notices: number;
  }>;
  expiringQuotes: List<{ id: string; code: string; clientName: string; validUntil: string; daysLeft: number }>;
  lowStock: List<{ id: string; sku: string; name: string; stock: number; minimalStock: number }> | null;
  /** Shipments on their way here: to the workshop for partners, to its store for a store. */
  incoming?: List<{ id: string; code: string; fromStore: string; devices: number; sentAt: string }>;
  /** Daniel, 2026-12-06: clients expected today or tomorrow, and missed ones still waiting. */
  appointments?: List<{
    id: string;
    code: string;
    clientName: string;
    phone: string | null;
    model: string | null;
    status: string;
    at: string;
    note: string | null;
    /** 0 today, 1 tomorrow, negative: the client did not come. */
    dayOffset: number;
  }>;
  /** Partners only: a store's important or urgent notes not read yet (Daniel, 2026-12-10). */
  storeNotes?: List<{
    id: number;
    orderId: string;
    code: string;
    store: string;
    author: string | null;
    type: "important" | "urgent";
    content: string;
    createdAt: string;
  }> | null;
  /** Partners only: supplier orders to check and receive; null for a store. */
  supplierOrders?: List<{
    id: string;
    reference: string;
    supplier: string;
    lines: number;
    amount: string | null;
    supplierStatus: string | null;
  }> | null;
}

const WEEKDAY = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

/** «2 más que el jueves pasado», «igual que…», «1 menos que…». */
export function versusLastWeek(today: number, lastWeek: number, date: string): string {
  const name = `el ${WEEKDAY[weekday(date)]} pasado`;
  const diff = today - lastWeek;
  if (diff === 0) return `Igual que ${name}`;
  return `${Math.abs(diff)} ${diff > 0 ? "más" : "menos"} que ${name}`;
}

/** «Jueves, 29/10/2026». */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  const name = WEEKDAY[weekday(iso)];
  return `${name[0].toUpperCase()}${name.slice(1)}, ${d}/${m}/${y}`;
}

/** «hoy», «ayer», «hace 3 días». */
export const ago = (days: number) => (days <= 0 ? "hoy" : days === 1 ? "ayer" : `hace ${days} días`);

/** «Caduca hoy», «Caduca mañana», «Caduca en 3 días». */
export const expiresIn = (days: number) =>
  days <= 0 ? "Caduca hoy" : days === 1 ? "Caduca mañana" : `Caduca en ${days} días`;

/** «Salió el 30/11» from the shipment's date. */
export function sentOn(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `Salió el ${dd}/${mm}`;
}

/** «Hoy · 10:30», «Mañana · todo el día», «Hace 2 días · no ha venido». */
export function appointmentWhen(at: string, dayOffset: number): string {
  const d = new Date(at);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const time = hh === "00" && mm === "00" ? "todo el día" : `${hh}:${mm}`;
  if (dayOffset < 0) return `${dayOffset === -1 ? "Ayer" : `Hace ${-dayOffset} días`} · no ha venido`;
  return `${dayOffset === 0 ? "Hoy" : "Mañana"} · ${time}`;
}
