import { Priority } from './entities/service-order.entity';

/**
 * Design R3 3.4: every edit of the order leaves a line in its history, such as
 * «Edición · Prioridad: Media → Alta». Only the fields people edit by hand;
 * status, money and lines have their own entries.
 */
const PRIORITY: Record<Priority, string> = {
  [Priority.LOW]: 'Baja',
  [Priority.MEDIUM]: 'Media',
  [Priority.HIGH]: 'Alta',
  [Priority.URGENT]: 'Urgente',
};

/** The same names the screens use (client orderList.ts FAULT_LABEL). */
const FAULT: Record<string, string> = {
  broken_screen: 'Pantalla',
  battery: 'Batería',
  charging: 'No carga',
  not_turning_on: 'No enciende',
  liquid_damage: 'Mojado',
  signal: 'Sin señal / WiFi',
  audio: 'Sonido / micrófono',
  camera: 'Cámara',
  slow_performance: 'Lento / software',
  other: 'Otro',
  connectivity: 'Conectividad / carga',
  partial: 'Funciona parcialmente',
  working: 'Funciona bien',
};

const LABEL = {
  priority: 'Prioridad',
  reportedFaults: 'Avería',
  faultNotes: 'Detalle de la avería',
  physicalCondition: 'Estado físico',
  accessories: 'Accesorios',
  observations: 'Observaciones',
  appointmentAt: 'Cita',
  appointmentNote: 'Nota de la cita',
} as const;
export type EditedField = keyof typeof LABEL;

const MAX = 60;
/** «12/12 10:30» in Madrid; «12/12 (todo el día)» at 00:00, no hour given. */
export function appointmentText(value: Date | string): string {
  const parts = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const get = (t: string) =>
    (parts.find((p) => p.type === t)?.value ?? '').padStart(2, '0');
  const time = `${get('hour')}:${get('minute')}`;
  return `${get('day')}/${get('month')} ${time === '00:00' ? '(todo el día)' : time}`;
}
const shown = (field: EditedField, value: unknown): string => {
  if (value === null || value === undefined || value === '') return 'vacío';
  if (field === 'appointmentAt') return appointmentText(value as Date | string);
  if (field === 'priority') return PRIORITY[value as Priority] ?? String(value);
  if (field === 'reportedFaults') {
    const list = (value as string[]).map((f) => FAULT[f] ?? f);
    return list.length ? list.join(', ') : 'vacío';
  }
  const text = String(value);
  return text.length > MAX ? `${text.slice(0, MAX - 1)}…` : text;
};

const time = (v: unknown): number | null =>
  v === null || v === undefined || v === ''
    ? null
    : new Date(v as string).getTime();

const same = (a: unknown, b: unknown): boolean => {
  if (a instanceof Date || b instanceof Date) return time(a) === time(b);
  if (Array.isArray(a) || Array.isArray(b))
    return (
      [...((a as string[]) ?? [])].sort().join() ===
      [...((b as string[]) ?? [])].sort().join()
    );
  return (a ?? null) === (b ?? null) || ((a ?? '') === '' && (b ?? '') === '');
};

/** «Edición · Prioridad: Media → Alta · Accesorios: vacío → Funda», or null. */
export function describeEdits(
  before: Partial<Record<EditedField, unknown>>,
  changes: Partial<Record<EditedField, unknown>>,
): string | null {
  const parts = (Object.keys(LABEL) as EditedField[])
    .filter(
      (f) =>
        f in changes &&
        changes[f] !== undefined &&
        !same(before[f], changes[f]),
    )
    .map(
      (f) => `${LABEL[f]}: ${shown(f, before[f])} → ${shown(f, changes[f])}`,
    );
  return parts.length ? `Edición · ${parts.join(' · ')}` : null;
}

/** «149,00 €» from cents. */
export const eur = (cents: number): string =>
  `${(cents / 100).toFixed(2).replace('.', ',')} €`;

interface LineSummary {
  description: string;
  cents: number;
  quantity: number;
}

const lineText = (l: LineSummary) =>
  `${l.description}${l.quantity > 1 ? ` × ${l.quantity}` : ''}`;

/**
 * «Edición · Servicios: + Funda · − Ajuste · Pantalla 149,00 € → 139,00 € ·
 * Total: 149,00 € → 139,00 €», or null if the lines did not change. Lines are
 * matched by their text, as people read them.
 */
export function describeLineEdits(
  before: LineSummary[],
  after: LineSummary[],
  totalBefore: number,
  totalAfter: number,
): string | null {
  const left = [...before];
  const parts: string[] = [];
  for (const line of after) {
    const i = left.findIndex((l) => l.description === line.description);
    if (i === -1) {
      parts.push(`+ ${lineText(line)}`);
      continue;
    }
    const [old] = left.splice(i, 1);
    if (old.cents !== line.cents)
      parts.push(`${line.description} ${eur(old.cents)} → ${eur(line.cents)}`);
    if (old.quantity !== line.quantity)
      parts.push(`${line.description} × ${old.quantity} → × ${line.quantity}`);
  }
  for (const old of left) parts.push(`− ${lineText(old)}`);
  if (!parts.length && totalBefore === totalAfter) return null;
  const text = `Edición · Servicios: ${parts.join(' · ') || 'sin cambios'} · Total: ${eur(totalBefore)} → ${eur(totalAfter)}`;
  return text.length > 500 ? `${text.slice(0, 499)}…` : text;
}

const DEVICE_TYPE: Record<string, string> = {
  movil: 'Móvil',
  smartphone: 'Móvil',
  tablet: 'Tablet',
  computador: 'Ordenador',
  otro: 'Otro',
};
const DEVICE_LABEL = {
  type: 'Tipo',
  brand: 'Marca',
  model: 'Modelo',
  imei: 'IMEI',
} as const;
export type DeviceField = keyof typeof DEVICE_LABEL;
export type SecretEdit = 'CODE' | 'PATTERN' | 'cleared' | null;

/**
 * «Edición · Equipo: Modelo: iPhone 13 → iPhone 13 Pro · Desbloqueo: PIN
 * nuevo», or null. The unlock secret itself never goes into the history.
 */
export function describeDeviceEdits(
  before: Partial<Record<DeviceField, string | null>>,
  changes: Partial<Record<DeviceField, string | null>>,
  secret: SecretEdit,
): string | null {
  const show = (f: DeviceField, v: string | null | undefined) =>
    !v ? 'vacío' : f === 'type' ? (DEVICE_TYPE[v] ?? v) : v;
  const parts = (Object.keys(DEVICE_LABEL) as DeviceField[])
    .filter((f) => f in changes && !same(before[f], changes[f]))
    .map(
      (f) =>
        `${DEVICE_LABEL[f]}: ${show(f, before[f])} → ${show(f, changes[f])}`,
    );
  if (secret === 'CODE') parts.push('Desbloqueo: PIN o contraseña nuevo');
  if (secret === 'PATTERN') parts.push('Desbloqueo: patrón nuevo');
  if (secret === 'cleared') parts.push('Desbloqueo: quitado');
  return parts.length ? `Edición · Equipo: ${parts.join(' · ')}` : null;
}
