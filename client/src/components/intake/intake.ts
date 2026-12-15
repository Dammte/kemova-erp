import { documentProblem } from "@/components/clients/clients";
import type { Method } from "@/components/orders/ChargeForm";
import { appointmentLabel } from "@/components/orders/orderDetail";

/** A client as GET /api/clients/search returns it. */
export interface FoundClient {
  id: string;
  firstName: string;
  lastName: string | null;
  phoneNumber: string | null;
  dniType?: string | null;
  dni?: string | null;
}

/** A device as GET /api/devices/client/:id returns it. */
export interface KnownDevice {
  id: string;
  type: string;
  brand: string;
  model: string;
  imei: string | null;
  createdAt: string;
}

/**
 * A client being registered at the counter. The name is one field, «Nombre y
 * apellidos» (Daniel, 2026-12-01: two fields caused mistakes); it is split into
 * first name and surnames when sent. The phone is optional; the document and
 * the billing address are for invoices and identification.
 */
export interface NewClient {
  name: string;
  phoneNumber: string;
  email: string;
  dniType: string;
  dni: string;
  address: string;
  postalCode: string;
  city: string;
}

export interface NewDevice {
  type: string;
  brand: string;
  model: string;
  imei: string;
  /** How the device is unlocked; only the chosen secret is sent. */
  unlock: Unlock;
  /** PIN or password. */
  code: string;
  /** Pattern dots 1-9 joined with "-", e.g. "1-5-9-6". */
  pattern: string;
}

export type Unlock = "none" | "code" | "pattern";

export const UNLOCKS: [Unlock, string][] = [
  ["none", "Sin código"],
  ["code", "PIN o contraseña"],
  ["pattern", "Patrón"],
];

/** The server's pattern format; Android asks for 4 dots at least. */
export const PATTERN_RE = /^[1-9](-[1-9]){3,8}$/;

export type Priority = "low" | "medium" | "high" | "urgent";

/** A rate of the price list (GET /api/services/:id), for «Dar de alta». */
export interface PricedService {
  id: string;
  name: string;
  /** Decimal as the server sends it, e.g. "149.00". */
  price: string | number;
}

/** A service added to the order: what will be done and what it costs. */
export interface IntakeLine {
  key: string;
  description: string;
  /** Euros. */
  price: number;
  /** The rate it came from, when added with a tap on one: lets the server warn about a missing part. */
  serviceId?: string;
}

/** The service being written, before «Añadir» puts it on the list. */
export interface ServiceDraft {
  description: string;
  price: number | null;
}

export const EMPTY_DRAFT: ServiceDraft = { description: "", price: null };

let lineSeq = 0;
export const newLine = (description: string, price: number, serviceId?: string): IntakeLine => ({
  key: `line-${++lineSeq}`,
  description: description.trim(),
  price,
  ...(serviceId ? { serviceId } : {}),
});

/** The draft can go on the list: it says what is done and what it costs. */
/** A service can be added once it says what will be done; no amount means 0 € (Daniel, 2026-12-01). */
export const draftReady = (d: ServiceDraft) => d.description.trim() !== "";

/** Suggested jobs: a tap writes them in «Servicio», still editable. */
export const QUICK_SERVICES = [
  "Revisión",
  "Cambio de pantalla",
  "Cambio de batería",
  "Cambio de conector de carga",
  "Software / restauración",
];

export interface IntakeState {
  client: FoundClient | NewClient | null;
  /** A device the client already had, or a new one. */
  device: KnownDevice | NewDevice | null;
  faults: string[];
  faultNotes: string;
  physicalCondition: string;
  accessories: string;
  priority: Priority;
  observations: string;
  /** What will be done and its price; the total is their sum. */
  lines: IntakeLine[];
  /**
   * The total agreed with the customer when it is not the sum (a discount or
   * a rounding); the order keeps the difference as an «Ajuste» line. Null:
   * the sum.
   */
  agreedTotal?: number | null;
  /** The service being written in the entry row. */
  draft: ServiceDraft;
  /** Paid on account at intake. */
  deposit: number | null;
  method: Method | null;
  /** The customer waives a written quote (RD 58/1988); the receipt says so. */
  waivesQuote: boolean;
  /** The accepted quote this intake comes from; creating the order accepts it. */
  quote?: { id: string; code: string } | null;
  /** The delivered order this intake is a warranty claim of. */
  warrantyOf?: { id: string; code: string } | null;
  /** Daniel, 2026-12-06: the status it starts in; «En progreso» when unset. */
  start?: StartStatus;
  /** Only with «Pendiente cliente»: when the client is expected, all optional. */
  appointment?: AppointmentDraft;
}

export type StartStatus = "en_progreso" | "pendiente_cliente" | "pendiente_piezas";

export const START_STATUSES: [StartStatus, string][] = [
  ["en_progreso", "En progreso"],
  ["pendiente_cliente", "Pendiente cliente"],
  ["pendiente_piezas", "Pendiente piezas"],
];

/** Design R5 B·5.5: what each start means, under the choice. */
export const START_HELP: Record<StartStatus, string> = {
  en_progreso: "Entra a reparar ya.",
  pendiente_cliente: "Esperando su respuesta o que venga.",
  pendiente_piezas: "No se puede empezar hasta que llegue la pieza.",
};

const startName = (start: StartStatus) => START_STATUSES.find(([v]) => v === start)![1];

/** «Pendiente cliente · cita Sáb 12/12 · 17:30»: the summary's «Estado». */
export function startLine(s: Pick<IntakeState, "start" | "appointment">): string {
  const start = s.start ?? "en_progreso";
  const at = start === "pendiente_cliente" && s.appointment ? appointmentIso(s.appointment) : null;
  return at ? `${startName(start)} · cita ${appointmentLabel(at)}` : startName(start);
}

/** The line under «Crear orden»: where it starts and what comes after. */
export function createNote(s: Pick<IntakeState, "start" | "appointment">, ordersParts: boolean): string {
  const start = s.start ?? "en_progreso";
  const at = start === "pendiente_cliente" && s.appointment ? appointmentIso(s.appointment) : null;
  return [
    `Ctrl + Intro · entra en «${startName(start)}»${at ? ` con cita ${appointmentLabel(at)}` : ""}`,
    start === "pendiente_piezas" && ordersParts ? "la orden abre con «Pedir pieza…»" : null,
    "después se abre el resguardo",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** As typed: «2026-12-12», «10:30» (or empty: all day) and a short note. */
export interface AppointmentDraft {
  date: string;
  time: string;
  note: string;
}

export const EMPTY_APPOINTMENT: AppointmentDraft = { date: "", time: "", note: "" };

/**
 * The instant to send, read in this browser's time zone (the shop's). With no
 * hour it is 00:00, which the screens show as «todo el día». Null: no date.
 */
export function appointmentIso(a: Pick<AppointmentDraft, "date" | "time">): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date)) return null;
  const at = new Date(`${a.date}T${/^\d{2}:\d{2}$/.test(a.time) ? a.time : "00:00"}`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** What the intake takes from a quote (GET /api/quotes/:id). */
export interface QuoteForIntake {
  id: string;
  code: string;
  clientId?: string | null;
  clientName: string;
  clientPhone: string;
  brand: string | null;
  model: string;
  fault: string | null;
  total: string;
  lines: { serviceId: string | null; description: string; unitPrice: string }[];
}

/**
 * The intake as the quote leaves it: the client (an existing one with that
 * exact phone, or a new one), the device and the quote's lines as written.
 */
export function fromQuote(prev: IntakeState, q: QuoteForIntake, samePhone: FoundClient | null): IntakeState {
  return {
    ...prev,
    client: samePhone ?? { ...EMPTY_CLIENT, name: q.clientName.trim(), phoneNumber: q.clientPhone },
    device: { ...EMPTY_DEVICE, brand: q.brand ?? "", model: q.model },
    faultNotes: q.fault ?? "",
    lines: q.lines.map((l) => newLine(l.description, Number(l.unitPrice))),
    quote: { id: q.id, code: q.code },
  };
}

export const EMPTY_CLIENT: NewClient = {
  name: "",
  phoneNumber: "",
  email: "",
  dniType: "NIF",
  dni: "",
  address: "",
  postalCode: "",
  city: "",
};

/** «María del Carmen Gutiérrez» → first name «María», surnames «del Carmen Gutiérrez». */
export function splitName(full: string): { firstName: string; lastName: string } {
  const [firstName = "", ...rest] = full.trim().split(/\s+/);
  return { firstName, lastName: rest.join(" ") };
}
export const EMPTY_DEVICE: NewDevice = { type: "movil", brand: "", model: "", imei: "", unlock: "none", code: "", pattern: "" };

export const DEVICE_TYPES = [
  ["movil", "Móvil"],
  ["tablet", "Tablet"],
  ["computador", "Ordenador"],
  ["otro", "Otro"],
] as const;

/** The symptoms the intake offers, in screen order (labels in FAULT_LABEL). */
export const FAULTS = [
  "broken_screen",
  "battery",
  "charging",
  "not_turning_on",
  "liquid_damage",
  "signal",
  "audio",
  "camera",
  "slow_performance",
  "other",
];

/** The usual job each symptom points to, offered first under Servicios. */
export const SYMPTOM_SERVICE: Record<string, string> = {
  broken_screen: "Cambio de pantalla",
  battery: "Cambio de batería",
  charging: "Cambio de conector de carga",
  slow_performance: "Software / restauración",
  not_turning_on: "Revisión",
  liquid_damage: "Revisión",
};

/** The quick jobs the chosen symptoms suggest, without repeats. */
export const suggestedServices = (faults: string[]) => [
  ...new Set(faults.flatMap((f) => (SYMPTOM_SERVICE[f] ? [SYMPTOM_SERVICE[f]] : []))),
];

export const PRIORITIES: [Priority, string][] = [
  ["low", "Baja"],
  ["medium", "Media"],
  ["high", "Alta"],
  ["urgent", "Urgente"],
];

export const ACCESSORY_CHIPS = ["Funda", "Cargador", "Tarjeta SIM"];
export const CONDITION_CHIPS = ["Arañazos", "Pantalla rota", "Golpes"];

export const isKnown = <T extends { id: string }>(x: T | object | null): x is T =>
  Boolean(x && "id" in x);

const digits = (s: string) => s.replace(/\D/g, "");

/**
 * Design 1.3: what was typed in the client search fills the new client. Digits
 * go to the phone, an @ to the email, anything else to the name.
 */
export function newClientFrom(search: string): NewClient {
  const text = search.trim();
  if (text.includes("@")) return { ...EMPTY_CLIENT, email: text };
  const phone = text.match(/[\d\s]{3,}/)?.[0].trim() ?? "";
  const name = text.replace(phone, "").replace(/\s+/g, " ").trim();
  return { ...EMPTY_CLIENT, phoneNumber: phone, name: name ? name[0].toUpperCase() + name.slice(1) : "" };
}

/** IMEIs come from a scanner or a paste: no spaces or dashes. */
export const cleanImei = (s: string) => s.replace(/[\s-]/g, "");

const cents = (n: number | string) => Math.round(Number(n) * 100);

/** The sum of the lines, in euros. */
export const linesTotal = (s: Pick<IntakeState, "lines">) =>
  s.lines.reduce((sum, l) => sum + cents(l.price), 0) / 100;

/** The order total: the one agreed with the customer, or else the sum of the lines. */
export const orderTotal = (s: Pick<IntakeState, "lines" | "agreedTotal">) =>
  s.agreedTotal ?? linesTotal(s);

/** Agreed total minus the sum, in euros: negative for a discount; 0 when there is none. */
export const totalAdjustment = (s: Pick<IntakeState, "lines" | "agreedTotal">) =>
  s.agreedTotal == null ? 0 : (cents(s.agreedTotal) - cents(linesTotal(s))) / 100;

/** What still stops the order from being created, in screen order. */
export function missing(s: IntakeState): { field: string; text: string }[] {
  const out: { field: string; text: string }[] = [];
  if (!s.client) out.push({ field: "client-search", text: "Cliente" });
  else if (!isKnown(s.client)) {
    if (!s.client.name.trim()) out.push({ field: "client-name", text: "Cliente: nombre y apellidos" });
    // The phone is optional, but one that is written must be whole.
    const phone = digits(s.client.phoneNumber).length;
    if (phone > 0 && phone < 9) out.push({ field: "client-phone", text: "Cliente: teléfono de 9 cifras" });
    if (documentProblem(s.client.dniType, s.client.dni.trim() || null))
      out.push({ field: "client-dni", text: "Cliente: documento" });
  }
  if (!s.device) out.push({ field: "device", text: "Equipo" });
  else if (!isKnown(s.device)) {
    // One «Modelo» field: the brand is asked only once a model is written.
    if (!s.device.model.trim()) out.push({ field: "device-model", text: "Equipo: modelo" });
    else if (!s.device.brand.trim()) out.push({ field: "device-brand", text: "Equipo: marca" });
    // Nothing written is «no tiene» (sinCodigo); only a pattern started and
    // left short stops the order, since it would be saved wrong.
    if (s.device.unlock === "pattern" && s.device.pattern && !PATTERN_RE.test(s.device.pattern))
      out.push({ field: "device-pattern", text: "Desbloqueo: patrón de 4 puntos o más" });
  }
  // A symptom or the client's own words: either is enough.
  if (s.faults.length === 0 && !s.faultNotes.trim()) out.push({ field: "faults", text: "Avería (elige un síntoma)" });
  // Something written in the entry row that was not added would be lost.
  const draft = s.draft.description.trim();
  if (draft || s.draft.price !== null)
    out.push({
      field: "service-entry",
      text: draft ? `Pulsa «Añadir» para incluir «${draft}»` : "Escribe el servicio y pulsa «Añadir»",
    });
  if (s.deposit && cents(s.deposit) > cents(orderTotal(s)))
    out.push({ field: "deposit", text: "Anticipo mayor que el total" });
  if (s.deposit && !s.method) out.push({ field: "method", text: "Forma de pago del anticipo" });
  // An hour or a note without the day would be lost.
  const a = s.start === "pendiente_cliente" ? s.appointment : undefined;
  if (a && !appointmentIso(a) && (a.date || a.time || a.note.trim()))
    out.push({ field: "appointment-date", text: "Cita: indica el día (o borra la hora y la nota)" });
  return out;
}

/**
 * A new device that goes without PIN or pattern, whatever was picked: it is
 * saved as «no tiene» and the list says so in a toast after creating it.
 */
export function sinCodigo(s: IntakeState): boolean {
  const device = s.device;
  if (!device || isKnown(device)) return false;
  if (device.unlock === "code") return !device.code.trim();
  if (device.unlock === "pattern") return !PATTERN_RE.test(device.pattern);
  return true;
}

const orNull = (s: string) => s.trim() || null;

/**
 * POST /api/service-orders/intake. New orders start "En progreso" (decision D1)
 * unless another open status is chosen (Daniel, 2026-12-06).
 */
export function intakePayload(s: IntakeState) {
  const client = s.client!;
  const device = s.device!;
  const status = s.start ?? "en_progreso";
  const appointmentAt = status === "pendiente_cliente" && s.appointment ? appointmentIso(s.appointment) : null;
  const appointmentNote = appointmentAt ? s.appointment!.note.trim() : "";
  return {
    ...(isKnown(client)
      ? { clientId: client.id }
      : {
          client: {
            ...(({ firstName, lastName }) => ({ firstName, lastName: orNull(lastName) }))(splitName(client.name)),
            phoneNumber: orNull(client.phoneNumber),
            email: orNull(client.email),
            ...(client.dni.trim() ? { dniType: client.dniType, dni: client.dni.trim() } : {}),
            address: orNull(client.address),
            postalCode: orNull(client.postalCode),
            city: orNull(client.city),
          },
        }),
    ...(isKnown(device)
      ? { deviceId: device.id }
      : {
          device: {
            type: device.type,
            brand: device.brand.trim(),
            model: device.model.trim(),
            imei: orNull(cleanImei(device.imei)),
            ...(device.unlock === "code" && device.code.trim() ? { code: device.code.trim() } : {}),
            ...(device.unlock === "pattern" && PATTERN_RE.test(device.pattern) ? { pattern: device.pattern } : {}),
          },
        }),
    order: {
      status,
      ...(appointmentAt ? { appointmentAt } : {}),
      ...(appointmentNote ? { appointmentNote } : {}),
      priority: s.priority,
      reportedFaults: FAULTS.filter((f) => s.faults.includes(f)),
      faultNotes: orNull(s.faultNotes),
      physicalCondition: orNull(s.physicalCondition),
      accessories: orNull(s.accessories),
      ...(s.observations.trim() ? { observations: s.observations.trim() } : {}),
      ...(s.lines.length ? { lines: s.lines.map((l) => ({ description: l.description, unitPrice: l.price, ...(l.serviceId ? { serviceId: l.serviceId } : {}) })) } : {}),
      ...(totalAdjustment(s) !== 0 ? { totalPrice: s.agreedTotal } : {}),
      ...(s.deposit ? { amountPaid: s.deposit, paymentMethod: s.method } : {}),
      ...(s.waivesQuote ? { waivesQuote: true } : {}),
      ...(s.warrantyOf ? { warrantyOfId: s.warrantyOf.id } : {}),
    },
    ...(s.quote ? { quoteId: s.quote.id } : {}),
  };
}

/**
 * Design R3 3.5: a numbered block turns into ✓ when nothing is missing in it.
 * Services are optional, so that block is done once it has a line.
 */
export function blocksDone(s: IntakeState, todo = missing(s)) {
  const lacks = (test: (field: string) => boolean) => todo.some((t) => test(t.field));
  return {
    client: !!s.client && !lacks((f) => f.startsWith("client")),
    device: !!s.device && !lacks((f) => f === "device" || f.startsWith("device-")),
    faults: !lacks((f) => f === "faults"),
    services: s.lines.length > 0 && !lacks((f) => f === "service-entry" || f === "deposit" || f === "method"),
  };
}

/**
 * Design R3 3.5, mobile only: the intake in steps. The fifth one, «Revisar»,
 * is the summary with «Más detalles» and «Crear orden».
 */
export const STEPS = ["Cliente", "Equipo", "Avería", "Precio", "Revisar"] as const;

/** The step that holds a field a «Falta» line names. */
export function stepOf(field: string): number {
  if (field.startsWith("client")) return 0;
  if (field === "device" || field.startsWith("device-")) return 1;
  if (field === "faults" || field === "faultNotes" || field.startsWith("appointment")) return 2;
  return 3;
}

/** «Lucía F.»: the chip the next steps show for the chosen client. */
export function shortName(
  c: { firstName: string; lastName: string | null; phoneNumber?: string | null } | NewClient,
): string {
  const { firstName, lastName } = "name" in c ? splitName(c.name) : c;
  const first = firstName.trim();
  const initial = lastName?.trim().charAt(0);
  if (!first) return c.phoneNumber?.trim() ?? "";
  return initial ? `${first} ${initial.toUpperCase()}.` : first;
}
