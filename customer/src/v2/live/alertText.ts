import { asTyped, t2 } from '../i18n';
import { ALERT_LINES } from '../i18n/lines/alerts';

const escaped = (text: string) => text.replace(/[.*+?^$()|[\]\\]/g, '\\$&');

/** The alerts with a value in them ("Vacancy {vacancyCode} is confirmed."): how to read the value back from what was sent. */
const WITH_VALUES = ALERT_LINES.filter(([en]) => en.includes('{')).map(([en]) => ({
  en,
  names: [...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!),
  match: new RegExp(`^${en.split(/\{\w+\}/).map(escaped).join('(.+?)')}$`),
}));

/** An alert as the server sent it (English), in the app's language; one the app does not know stays as it was sent. */
export function alertText(text: string): string {
  const same = t2(text);
  if (same !== text) return same;
  for (const { en, names, match } of WITH_VALUES) {
    const found = match.exec(text);
    if (found) return t2(en, Object.fromEntries(names.map((name, i) => [name, found[i + 1]!])));
  }
  return asTyped(text);
}
