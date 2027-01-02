import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { en, type MessageKey } from './en';
import { hi } from './hiConsentShort';
import { kn } from './kn';

/**
 * English everywhere (Master Guide rev 193, decided 17 Nov): every portal and the call agent console show
 * English, and everything recorded or sent (consents, signed texts, messages) is English. Words still go
 * through `t('key')` so they live in one place (en.ts).
 *
 * Owner, 18 Dec 2026: the public link pages (/p/…) get an "English | Kannada" switch so a job seeker or shop
 * owner can read the page in Kannada. That changes only the words on screen (`display`); `language` stays
 * English, so what is recorded, signed or sent does not change. Kannada words are in kn.ts; a key with no
 * Kannada falls back to English.
 *
 * 30 Dec 2026: the job seeker consent page also offers Hindi, for its short box only (hiConsentShort.ts); every
 * other word there falls back to English.
 */
export const LANGUAGES = ['en'] as const;
export type Language = (typeof LANGUAGES)[number];
/** The words on screen: Kannada only on the public link pages, Hindi only on the job seeker consent page's short box. */
export type DisplayLanguage = 'en' | 'kn' | 'hi';

export type TranslateVars = Record<string, string | number>;
export type Translate = (key: MessageKey, vars?: TranslateVars) => string;

export function interpolate(template: string, vars?: TranslateVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

export function translate(_language: Language, key: MessageKey, vars?: TranslateVars): string {
  return interpolate(en[key] ?? key, vars);
}

/** The words for the screen in the chosen display language (Kannada and Hindi fall back to English key by key). */
export function translateDisplay(display: DisplayLanguage, key: MessageKey, vars?: TranslateVars): string {
  const text = (display === 'kn' ? kn[key] : display === 'hi' ? hi[key] : undefined) ?? en[key];
  return interpolate(text ?? key, vars);
}

interface I18nValue {
  /** Always "en": the language of what is recorded and sent, and of dates and numbers. */
  language: Language;
  /** The language of the words on screen ("kn" only on a public link page whose reader chose Kannada). */
  display: DisplayLanguage;
  t: Translate;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.documentElement.lang = 'en';
  }, []);
  const value = useMemo<I18nValue>(() => ({ language: 'en', display: 'en', t: (key, vars) => translate('en', key, vars) }), []);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Shows the words below it in `display` (the public link pages' language switch); records stay English. */
export function DisplayLanguageProvider({ display, children }: { display: DisplayLanguage; children: ReactNode }) {
  const value = useMemo<I18nValue>(() => ({ language: 'en', display, t: (key, vars) => translateDisplay(display, key, vars) }), [display]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside <I18nProvider>');
  return value;
}

/** The translate function: `const t = useT(); t('common.save')`. */
export function useT(): Translate {
  return useI18n().t;
}
