import { htmlToText } from '@/lib/html';
import { t2 } from './index';
import type { Line } from './lines/line';
import { LEGAL_LINES } from './lines/legal';

const escaped = (text: string) => text.replace(/[.*+?^$()|[\]\\]/g, '\\$&');

/**
 * Reads a sentence the server wrote in English in the app's language. A line may hold values ("Vacancy {code} is confirmed."):
 * they are read back from what was sent. Null in English, and for a sentence that is not, word for word, one of these lines.
 */
export function readerOf(lines: readonly Line[]): (text: string) => string | null {
  const plain = new Set(lines.filter(([en]) => !en.includes('{')).map(([en]) => en));
  const withValues = lines
    .filter(([en]) => en.includes('{'))
    .map(([en]) => ({ en, names: [...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!), match: new RegExp(`^${en.split(/\{\w+\}/).map(escaped).join('(.*?)')}$`) }));
  return (text) => {
    if (plain.has(text)) return t2(text) === text ? null : t2(text);
    for (const { en, names, match } of withValues) {
      const found = match.exec(text);
      if (!found) continue;
      if (t2(en) === en) return null;
      return t2(en, Object.fromEntries(names.map((name, i) => [name, valueWords(found[i + 1]!)])));
    }
    return null;
  };
}

/** The values a sentence holds, read back from what was sent ({fee}, {days}); null when it is not, word for word, this sentence. */
export function lineValues(en: string, text: string): Record<string, string> | null {
  const names = [...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
  const found = new RegExp(`^${en.split(/\{\w+\}/).map(escaped).join('(.*?)')}$`).exec(text);
  return found ? Object.fromEntries(names.map((name, i) => [name, found[i + 1]!])) : null;
}

/** The one value that is words and not a number: ", plus 18% GST". */
export function valueWords(value: string): string {
  const gst = /^, plus (\d+(?:\.\d+)?)% GST$/.exec(value);
  return gst ? t2(', plus {n}% GST', { n: gst[1]! }) : value;
}

const legal = readerOf(LEGAL_LINES);

/** The "In short" lines in the app's language, or null when the app is in English or any line has no reading. */
export function summaryReading(summaryHtml: string | null | undefined): string[] | null {
  const items = [...(summaryHtml ?? '').matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => legal(htmlToText(m[1]!)));
  return items.length > 0 && items.every((item): item is string => item !== null) ? items : null;
}

/** What taking a permission back means, in the app's language. */
export const withdrawalReading = (text: string): string | null => legal(text);

/** A permission in the app's language: its name and what it says; null when either has no reading. */
export function permissionReading(consent: { title: string; description: string }): { title: string; description: string } | null {
  const title = legal(consent.title);
  const description = legal(consent.description);
  return title !== null && description !== null ? { title, description } : null;
}
