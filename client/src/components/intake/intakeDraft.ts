import { EMPTY_DRAFT, isKnown, newLine, type IntakeState, type NewDevice } from "./intake";

/**
 * An unfinished «Nueva orden» kept in this browser (Daniel, 2026-12-03): closing
 * the page half way no longer loses what was typed. It stays on this computer,
 * one per user, never in the database, and is forgotten after a day: it holds
 * the customer's data. The unlock PIN or pattern is never kept.
 */
export interface IntakeDraft {
  savedAt: number;
  state: IntakeState;
}

/** A draft older than this is dropped instead of offered. */
export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export const draftKey = (userId: string) => `kemova.intake-draft.${userId}`;

/** Worth keeping: something the person would have to type again. */
export function hasContent(s: IntakeState): boolean {
  return Boolean(
    s.client ||
      s.device ||
      s.faults.length ||
      s.faultNotes.trim() ||
      s.physicalCondition.trim() ||
      s.accessories.trim() ||
      s.observations.trim() ||
      s.lines.length ||
      s.draft.description.trim() ||
      s.deposit,
  );
}

/** What is stored: everything but the unlock secret. */
export function forStorage(s: IntakeState): IntakeState {
  if (!s.device || isKnown(s.device)) return s;
  const device: NewDevice = { ...s.device, code: "", pattern: "" };
  return { ...s, device };
}

export function saveDraft(storage: Storage, userId: string, s: IntakeState, now = Date.now()) {
  try {
    if (!hasContent(s)) storage.removeItem(draftKey(userId));
    else storage.setItem(draftKey(userId), JSON.stringify({ savedAt: now, state: forStorage(s) }));
  } catch {
    // Private mode or a full storage: the intake works the same without drafts.
  }
}

export function clearDraft(storage: Storage, userId: string) {
  try {
    storage.removeItem(draftKey(userId));
  } catch {
    // Nothing to clear.
  }
}

/** The user's draft, if there is a recent one that can be read. */
export function loadDraft(storage: Storage, userId: string, now = Date.now()): IntakeDraft | null {
  let raw: string | null = null;
  try {
    raw = storage.getItem(draftKey(userId));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as IntakeDraft;
    if (typeof d?.savedAt !== "number" || !d.state || now - d.savedAt > DRAFT_TTL_MS || !hasContent(d.state)) {
      clearDraft(storage, userId);
      return null;
    }
    return d;
  } catch {
    clearDraft(storage, userId);
    return null;
  }
}

/** Back into the form: the lines get fresh keys so new ones never repeat them. */
export function restore(d: IntakeDraft): IntakeState {
  const s = d.state;
  return {
    ...s,
    lines: (s.lines ?? []).map((l) => newLine(l.description, Number(l.price))),
    draft: s.draft ?? EMPTY_DRAFT,
  };
}

/** «hace 10 min», «hace 3 h»: how long ago the draft was last written. */
export function agoText(savedAt: number, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - savedAt) / 60000));
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  return `hace ${Math.round(min / 60)} h`;
}
