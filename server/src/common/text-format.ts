/**
 * One way to write what people type (Daniel, 2026-12-03, «según el campo»):
 * - names of people and places: each word with a capital, the rest lower
 *   case, Spanish particles in lower case («María José de la Fuente»);
 * - free notes: first letter in capital, the rest as typed («iPhone» stays);
 * - models, emails, IMEI, references, SKUs: never touched.
 */

/** Words that stay in lower case inside a name or an address. */
const PARTICLES = new Set([
  'de',
  'del',
  'la',
  'las',
  'los',
  'el',
  'y',
  'e',
  'i',
  'da',
  'do',
  'dos',
  'van',
  'von',
]);

const capital = (word: string) =>
  word.charAt(0).toLocaleUpperCase('es') + word.slice(1);

/** «MARÍA JOSÉ DE LA FUENTE» → «María José de la Fuente»; «garcía-lópez» → «García-López». */
export function nameCase(text: string): string {
  const words = text.trim().replace(/\s+/g, ' ').split(' ');
  return words
    .map((word, i) => {
      // «3ºB», «C/12», «28A»: anything with a digit is kept as typed.
      if (/\d/.test(word)) return word;
      const lower = word.toLocaleLowerCase('es');
      if (i > 0 && PARTICLES.has(lower)) return lower;
      // Each part of «garcía-lópez» or «o'donnell» gets its capital.
      return lower.replace(
        /(^|[-'’])(\p{L})/gu,
        (_, sep: string, l: string) => sep + l.toLocaleUpperCase('es'),
      );
    })
    .join(' ');
}

/** «pantalla rota, no carga» → «Pantalla rota, no carga»; «iPhone mojado» stays. */
export function sentenceCase(text: string): string {
  const t = text.trim();
  // A first word with a capital inside («iPhone», «eBay») is a brand: kept.
  if (/^\p{Ll}+\p{Lu}/u.test(t)) return t;
  return capital(t);
}

type Value = { value: unknown };

/** class-transformer helpers: trim, empty to null, then the format. */
export const asName = ({ value }: Value) =>
  typeof value === 'string' ? nameCase(value) || null : value;
export const asSentence = ({ value }: Value) =>
  typeof value === 'string' ? sentenceCase(value) || null : value;
