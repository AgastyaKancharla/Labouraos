import { Children, type ReactNode } from 'react';
import { LANGUAGES, type Language } from '@/i18n/translate';
import { LINES } from './lines';

/**
 * The remade screens in Hindi and Kannada (owner, 25 Dec 2026). The English sentence is the key: a screen is written
 * in English, and `t2` finds the same sentence in `lines/` (English, Hindi, Kannada side by side).
 *
 * - The building blocks (`ui.tsx`) translate the plain words they are given, so `<Txt>Try again</Txt>` and
 *   `<Btn label="Try again" />` need nothing more.
 * - A sentence with something in it is written `t2('Reply by {when}', { when })`, never with a template string.
 *   Bold words inside a sentence: `rich('… <b>area</b> …')` (rich.tsx).
 * - What a person typed, a name or a message from the server goes through `asTyped`, so it is never translated.
 *
 * The language is the app's own choice (I18nProvider, saved on the phone); it tells this module each time it is drawn.
 * Tamil, Telugu and Malayalam are not offered until their lines are written (`SPOKEN_LANGUAGES`); they would show English, and so does any sentence without a line.
 * `i18n.test.tsx` fails when a sentence on a connected screen has no line.
 */
export type V2Vars = Record<string, string | number>;

const COLUMN = { hi: 1, kn: 2 } as const;
type Translated = keyof typeof COLUMN;

const BOOK: ReadonlyMap<string, readonly [string, string, string]> = new Map(LINES.map((line) => [line[0], line] as const));

let current: Language = 'en';

/** Called by the app's I18nProvider with the chosen language, before the screens under it are drawn. */
export function setV2Language(language: Language): void {
  current = language;
}

export function v2Language(): Language {
  return current;
}

/** Whether the remade screens have this language's own words. */
export function v2Speaks(language: Language): boolean {
  return language === 'en' || language in COLUMN;
}

/** The languages a person can pick: only those whose screens are written. */
export const SPOKEN_LANGUAGES = LANGUAGES.filter((l) => v2Speaks(l.code));

/** Hindi or Kannada is showing now: their letters are taller than English ones and need more room between lines. */
export function tallScript(): boolean {
  return current in COLUMN;
}

function find(language: Language, text: string): string | null {
  if (!(language in COLUMN)) return null;
  return BOOK.get(text)?.[COLUMN[language as Translated]] || null;
}

function fill(text: string, vars: V2Vars | undefined): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match));
}

/** The English sentence in a given language, with its {slots} filled. */
export function t2In(language: Language, text: string, vars?: V2Vars): string {
  const found = find(language, text);
  if (found !== null) return fill(found, vars);
  // "5 km" and "3 people" are found as "{n} km" and "{n} people".
  const counted = vars ? null : /^(\d+) (\D+)$/.exec(text);
  const line = counted ? find(language, `{n} ${counted[2]}`) : null;
  return counted && line !== null ? fill(line, { n: counted[1] ?? '' }) : fill(text, vars);
}

/** The English sentence in the app's language, with its {slots} filled. English when there is no line for it. */
export function t2(text: string, vars?: V2Vars): string {
  return t2In(current, text, vars);
}

/** Several pieces in one string, each in the app's language, leaving out what is missing. */
export function t2Join(parts: readonly (string | null | undefined | false)[], between = ', '): string {
  return parts.filter((part): part is string => Boolean(part)).map((part) => t2(part)).join(between);
}

/**
 * What a person typed, a name, or a message as the server sent it: shown as it is. Only text that happens to be one of
 * the app's own words (a shop called "Bakery") needs help: an invisible space in front keeps the building blocks from
 * finding it.
 */
export function asTyped(text: string): string {
  return t2(text) === text ? text : `\u200B${text}`;
}

/** The children of a text block: plain words in the app's language, everything else untouched. */
export function trText(children: ReactNode): ReactNode {
  if (typeof children === 'string') return t2(children);
  if (!Array.isArray(children) || !tallScript()) return children;
  return Children.map(children as ReactNode[], (child) => {
    if (typeof child !== 'string') return child;
    const words = child.trim();
    return words ? child.replace(words, () => t2(words)) : child;
  });
}
