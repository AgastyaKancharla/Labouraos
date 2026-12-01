import { en, type MessageKey } from './en';
import { hi } from './hi';
import { kn } from './kn';
import { ml } from './ml';
import { ta } from './ta';
import { te } from './te';

/**
 * The app's languages (Agastya, 1 Dec 2026; replaces "English only", rev 193,
 * for the customer app's own screens). The person picks one on the first
 * screen and can change it in Settings. Anything not translated yet shows in
 * English. Texts that come from the server (the terms, notifications, the
 * agreement) and the messages sent by WhatsApp/SMS stay English for now.
 */
export type Language = 'en' | 'hi' | 'kn' | 'te' | 'ta' | 'ml';

/** `name`: the language's own name, as shown on the picker; `english`: its name in English. */
export const LANGUAGES: readonly { code: Language; label: string; name: string; english: string }[] = [
  { code: 'en', label: 'EN', name: 'English', english: 'English' },
  { code: 'hi', label: 'हि', name: 'हिन्दी', english: 'Hindi' },
  { code: 'kn', label: 'ಕ', name: 'ಕನ್ನಡ', english: 'Kannada' },
  { code: 'te', label: 'తె', name: 'తెలుగు', english: 'Telugu' },
  { code: 'ta', label: 'த', name: 'தமிழ்', english: 'Tamil' },
  { code: 'ml', label: 'മ', name: 'മലയാളം', english: 'Malayalam' },
];

export const DEFAULT_LANGUAGE: Language = 'en';

export type Params = Record<string, string | number>;

const DICTIONARIES: Record<Language, Partial<Record<MessageKey, string>>> = { en, hi, kn, te, ta, ml };

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(DICTIONARIES, value);
}

/** Looks a key up in the language (falling back to English, then the key) and fills `{name}` slots. */
export function translate(language: Language, key: MessageKey, params?: Params): string {
  const template = DICTIONARIES[language]?.[key] || en[key] || key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}

/** Keys that have `.one` / `.other` forms, without the suffix. */
export type PluralKey = {
  [K in MessageKey]: K extends `${infer Base}.one` ? Base : never;
}[MessageKey];

export function translatePlural(language: Language, key: PluralKey, count: number, params?: Params): string {
  const form = (count === 1 ? `${key}.one` : `${key}.other`) as MessageKey;
  return translate(language, form, { count, ...params });
}
