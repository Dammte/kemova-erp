import { DataSource } from 'typeorm';
import { digitsSql, fold, foldSql } from '../common/text-search';

/**
 * How a typed text finds a client (Daniel, 2026-12-01): no matter the case,
 * accents, punctuation or word order, across the name, phone, email and
 * document; and, when that finds nobody, a close spelling of the name
 * («Lusia Fernandes» finds «Lucía Fernández»).
 *
 * `bind` adds a value to the caller's parameters and returns its placeholder,
 * so the same SQL serves the query builder (`:p0`) and raw queries (`$3`).
 */
export type Bind = (value: unknown) => string;

/** Most words a search looks at; the rest are ignored. */
const MAX_WORDS = 5;
/** How close a misspelt name must be (pg_trgm word_similarity, 0 to 1). */
export const FUZZY_THRESHOLD = 0.4;

/** Lowercase, no accents, only letters, digits and single spaces. */
export function plain(text: string): string {
  return fold(text)
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** SQL counterpart of `plain` for a column expression. */
export function plainSql(expr: string): string {
  return `regexp_replace(${foldSql(expr)}, '[^a-z0-9 ]', '', 'g')`;
}

const nameSql = (a: string) =>
  plainSql(`${a}."firstName" || ' ' || coalesce(${a}."lastName", '')`);

/**
 * Every word in at least one field, in any order; null when the text is too
 * short to search.
 */
export function clientWordsSql(
  a: string,
  raw: string,
  bind: Bind,
): string | null {
  const text = raw.trim().slice(0, 100);
  if (text.length < 2) return null;
  const words = [
    ...new Set(
      fold(text)
        .split(/\s+/)
        .map((w) => w.replace(/[\\%_]/g, '').trim())
        .filter(Boolean),
    ),
  ].slice(0, MAX_WORDS);
  const parts = words.map((word) => {
    const bare = word.replace(/[^a-z0-9]/g, '');
    const fields = [`${foldSql(`${a}.email`)} LIKE ${bind(`%${word}%`)}`];
    if (bare) {
      const like = bind(`%${bare}%`);
      fields.push(
        `${nameSql(a)} LIKE ${like}`,
        `${plainSql(`${a}.dni`)} LIKE ${like}`,
      );
    }
    if (/^\d{3,}$/.test(bare)) {
      fields.push(
        `${digitsSql(`${a}."phoneNumber"`)} LIKE ${bind(`%${bare}%`)}`,
      );
    }
    return `(${fields.join(' OR ')})`;
  });
  // A phone typed with spaces («612 34 56») is one number, not three words.
  const digits = text.replace(/\D/g, '');
  const phone =
    /^[+\d\s().-]+$/.test(text) && digits.length >= 3
      ? ` OR ${digitsSql(`${a}."phoneNumber"`)} LIKE ${bind(`%${digits}%`)}`
      : '';
  return `((${parts.join(' AND ')})${phone})`;
}

/**
 * A close spelling of the name, for when the words found nobody. Null when the
 * text has no letters or pg_trgm is not installed.
 */
export function clientFuzzySql(
  a: string,
  raw: string,
  bind: Bind,
  similarity: string | null,
): { where: string; score: string } | null {
  const text = plain(raw.slice(0, 100));
  if (!similarity || text.replace(/[^a-z]/g, '').length < 3) return null;
  const score = `${similarity}(${bind(text)}, ${nameSql(a)})`;
  return { where: `${score} >= ${bind(FUZZY_THRESHOLD)}`, score };
}

let trgm: Promise<string | null> | undefined;

/**
 * `word_similarity` qualified with the schema pg_trgm lives in (Supabase puts
 * extensions in `extensions`), or null without the extension.
 */
export function wordSimilarityFn(db: DataSource): Promise<string | null> {
  trgm ??= db
    .query<{ schema: string }[]>(
      `SELECT n.nspname AS "schema" FROM pg_extension e
         JOIN pg_namespace n ON n.oid = e.extnamespace
        WHERE e.extname = 'pg_trgm'`,
    )
    .then(([row]) => (row ? `"${row.schema}".word_similarity` : null))
    .catch(() => {
      trgm = undefined;
      return null;
    });
  return trgm;
}
