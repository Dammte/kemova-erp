import type { AuthUser } from '../auth/auth.types';
import { UserRole } from '../users/entities/user.entity';

/**
 * A partner store reads the type of part in an order's history, never the
 * supplier's article name: with the name, the part's price could be looked up
 * on the supplier's site and Kemova's cost rebuilt (Daniel, 2026-12-14).
 * The stored text is not changed; only what is sent is.
 */
const KINDS: readonly [string, RegExp][] = [
  ['Pantalla', /pantalla|display|\blcd\b|oled|incell|screen/i],
  ['Batería', /bater[ií]a|battery/i],
  ['Cámara', /c[aá]mara|camera|lente/i],
  ['Conector de carga', /conector|carga|puerto|dock/i],
  ['Tapa trasera', /tapa|carcasa|back cover|housing/i],
  ['Altavoz', /altavoz|speaker|buzzer/i],
  ['Auricular', /auricular|earpiece/i],
];

/** «Pantalla», «Batería, Cámara»… or «Repuesto» when the name says nothing. */
export function partKinds(text: string | null | undefined): string {
  const found = KINDS.filter(([, re]) => re.test(text ?? '')).map(([k]) => k);
  return found.length > 0 ? found.join(', ') : 'Repuesto';
}

interface HistoryText {
  action: string;
  description: string;
  partsReplaced?: string | null;
}

/** The entry for a store: parts by type only. Others are returned as they are. */
export function maskPartNames<T extends HistoryText>(entry: T): T {
  if (entry.action === 'piezas_usadas') {
    const kinds = partKinds(entry.partsReplaced ?? entry.description);
    return {
      ...entry,
      description: `${kinds.includes(',') ? 'Repuestos utilizados' : 'Repuesto utilizado'}: ${kinds}`,
      partsReplaced: entry.partsReplaced ? kinds : entry.partsReplaced,
    };
  }
  if (entry.action === 'pieza_recibida') {
    return {
      ...entry,
      description: `Pieza recibida: ${partKinds(entry.description)}`,
    };
  }
  return entry;
}

/** Masks the entries unless the actor is the owner. Without an actor (internal calls) nothing changes. */
export function historyFor<T extends HistoryText>(
  entries: T[] | undefined,
  actor?: AuthUser,
): T[] | undefined {
  if (!entries || !actor || actor.role === UserRole.SUPER_ADMIN) return entries;
  return entries.map(maskPartNames);
}
