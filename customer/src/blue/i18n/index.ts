import type { Language } from '@/i18n/translate';
import { ACCOUNT } from './extra/account';
import { BUSINESS } from './extra/business';
import { DATA } from './extra/data';
import { KIT } from './extra/kit';
import { SEEKER } from './extra/seeker';
import { START } from './extra/start';
import { en } from './lines/en';
import { hi } from './lines/hi';
import { kn } from './lines/kn';
import { ml } from './lines/ml';
import { ta } from './lines/ta';
import { te } from './lines/te';

/**
 * The blue app in six languages. The English sentence is the key: `t('Choose your language')`.
 *
 * - The approved words are in `lines/` (made by scripts/blue-lang.py). A sentence that is not there gets its own line in
 *   `extra/` (each area has its own file).
 * - Something inside a sentence: `t('{n} jobs', { n })`, never a template string.
 * - Numbers need no care: `t('Code works for 3:58')` finds the line "Code works for 4:32", and
 *   `t('No suitable offer? {fee} comes back.', { fee })` finds the line that says "₹499".
 * - `<Txt>` and the other blocks translate the plain words they are given. What a person typed, a name, or a message from
 *   the server is shown as it is: `<Txt raw>`.
 * - A sentence without a line shows in English, and in development it is kept in `missingLines()`.
 */
export type Vars = Record<string, string | number>;
type Other = Exclude<Language, 'en'>;

const LISTS: Record<Language, readonly string[]> = { en, kn, hi, te, ta, ml };
const EXTRA_ORDER: readonly Other[] = ['kn', 'hi', 'te', 'ta', 'ml'];
const EXTRAS = [KIT, DATA, START, SEEKER, BUSINESS, ACCOUNT];

/** A number as it stands in a sentence: 499, 15,000, 4:32, 2.5. */
const NUMBER = /\d(?:[\d,.:]*\d)?/g;
const shape = (text: string) => text.replace(NUMBER, '#').toLowerCase();

interface Book {
  exact: Map<string, string>;
  lower: Map<string, string>;
  /** "code works for #" → [the English line, its translation]. */
  shapes: Map<string, [string, string][]>;
  /** Lines with slots, longest first: "{n} jobs in {a}". */
  slots: { test: RegExp; names: string[]; line: string }[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function makeBook(language: Other): Book {
  const book: Book = { exact: new Map(), lower: new Map(), shapes: new Map(), slots: [] };
  const add = (from: string, to: string | undefined) => {
    if (!to) return;
    book.exact.set(from, to);
    if (!book.lower.has(from.toLowerCase())) book.lower.set(from.toLowerCase(), to);
    if (/\{\w+\}/.test(from)) {
      const names: string[] = [];
      const pattern = from
        .split(/(\{\w+\})/)
        .map((piece) => {
          const slot = /^\{(\w+)\}$/.exec(piece)?.[1];
          if (!slot) return escape(piece);
          names.push(slot);
          return slot === 'n' || slot === 'k' ? '([\\d,]+\\+?)' : '(.+?)';
        })
        .join('');
      book.slots.push({ test: new RegExp(`^${pattern}$`), names, line: to });
    } else if (/\d/.test(from)) {
      const key = shape(from);
      book.shapes.set(key, [...(book.shapes.get(key) ?? []), [from, to]]);
    }
  };
  const list = LISTS[language];
  en.forEach((from, i) => add(from, list[i]));
  for (const extra of EXTRAS) for (const [from, words] of Object.entries(extra)) add(from, words[EXTRA_ORDER.indexOf(language)]);
  book.slots.sort((a, b) => b.test.source.replace(/\(.*?\)/g, '').length - a.test.source.replace(/\(.*?\)/g, '').length);
  return book;
}

const books: Partial<Record<Other, Book>> = {};
const bookOf = (language: Other): Book => (books[language] ??= makeBook(language));

export function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match));
}

/** The same sentence with other numbers in it. */
function byNumbers(book: Book, text: string): string | null {
  const mine = text.match(NUMBER) ?? [];
  if (mine.length === 0) return null;
  for (const [from, to] of book.shapes.get(shape(text)) ?? []) {
    const swap = new Map<string, string>();
    const fits = (from.match(NUMBER) ?? []).every((was, i) => {
      if (swap.has(was) && swap.get(was) !== mine[i]) return false;
      swap.set(was, mine[i] ?? '');
      return true;
    });
    if (fits && (to.match(NUMBER) ?? []).every((was) => swap.has(was))) return to.replace(NUMBER, (was) => swap.get(was) ?? was);
  }
  return null;
}

const PLAIN = /^[₹\d:.,\s–+%-]*( ?(AM|PM|km))?$/;

function find(language: Other, text: string, deep = true): string | null {
  const book = bookOf(language);
  const own = book.exact.get(text) ?? book.lower.get(text.toLowerCase()) ?? byNumbers(book, text);
  if (own !== null && own !== undefined) return own;
  if (!deep) return null;
  for (const rule of book.slots) {
    const match = rule.test.exec(text);
    if (match) return fill(rule.line, Object.fromEntries(rule.names.map((name, i) => [name, find(language, match[i + 1] ?? '', false) ?? match[i + 1] ?? ''])));
  }
  // "Delivery, 1 year": each part between commas is a known word, a number or a time.
  const parts = text.split(', ');
  if (parts.length < 2) return null;
  let known = 0;
  const done = parts.map((part) => {
    if (PLAIN.test(part)) return part;
    const line = find(language, part, false);
    if (line !== null) known += 1;
    return line;
  });
  return known > 0 && done.every((part) => part !== null) ? done.join(', ') : null;
}

const missing = new Set<string>();

/** Development: the sentences that were shown without a line in the chosen language. */
export const missingLines = (): string[] => [...missing].sort();
if (__DEV__) (globalThis as { __blueMissing?: () => string[] }).__blueMissing = missingLines;

/** The English sentence in a given language, with its {slots} filled. */
export function tIn(language: Language, text: string, vars?: Vars): string {
  const english = fill(text, vars);
  if (language === 'en' || !/[A-Za-z]/.test(text.replace(/\{\w+\}/g, ''))) return english;
  const line = vars ? find(language, text, false) : null;
  if (line !== null) return fill(line, vars);
  const found = find(language, english);
  if (found !== null) return found;
  if (__DEV__ && /[A-Za-z]{2}/.test(text) && !/[\u0900-\u0D7F]/.test(text) && !/^(WhatsApp|UPI|Laboura|English|AM|PM|km|ID|GST|OTP|DD \/ MM \/ YYYY)$/.test(text)) missing.add(text);
  return english;
}

let current: Language = 'en';

/** Called by the app (state/BlueApp) with the chosen language, before the pages under it are drawn. */
export function setBlueLanguage(language: Language): void {
  current = language;
}

export function blueLanguage(): Language {
  return current;
}

/** The English sentence in the app's language. */
export function t(text: string, vars?: Vars): string {
  return tIn(current, text, vars);
}
