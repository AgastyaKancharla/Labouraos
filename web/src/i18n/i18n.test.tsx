import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { en, type MessageKey } from './en';
import { consentShortEn } from './consentShort';
import { hi } from './hiConsentShort';
import { kn } from './kn';
import { I18nProvider, interpolate, LANGUAGES, translate, translateDisplay, useT } from './I18nProvider';

/** Kannada (U+0C80–U+0CFF) or Devanagari (U+0900–U+097F) letters. */
const INDIC = /\p{Script=Kannada}|\p{Script=Devanagari}/u;

/** Every source file of the web app (screens, portals, public pages), as text. */
const SOURCES = import.meta.glob(['../**/*.ts', '../**/*.tsx', '!../**/*.test.ts', '!../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Kannada words live only here (owner, 18 Dec 2026: the public link pages' "English | Kannada" switch). */
const KANNADA_FILES = /^\.\/kn[A-Za-z]*\.ts$/;
/** 30 Dec 2026: the only Hindi, for the short box on the job seeker consent page. */
const HINDI_FILE = './hiConsentShort.ts';

/** The public link pages and what they draw on: every word key they use must have Kannada. */
const PUBLIC_SOURCES = Object.entries(SOURCES).filter(([file]) =>
  /^\.\.\/screens\/public\//.test(file)
  || /^\.\.\/components\/fields\/(DateField|MobileField|MoneyField|OtpInput|TextField|Field)\.tsx$/.test(file)
  || /^\.\/LinkLanguage\.tsx$/.test(file));

/** Keys that read the same in Kannada (examples, names of apps), so English is right there. */
const SAME_IN_KANNADA = new Set<string>([
  'app.name', 'pub.upiApps.bhim', 'pub.upiApps.gpay', 'pub.upiApps.paytm', 'pub.upiApps.phonepe', 'form.dob.placeholder',
  'pub.sb.value.bank_upi.ph', 'pub.sb.value.fssai.ph', 'pub.sb.value.gst.ph', 'pub.sb.value.udyam.ph', 'pub.sb.value.website_listing.ph',
]);

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('i18n — English, with Kannada on the public link pages', () => {
  it('records and staff screens stay English: one record language', () => {
    expect(LANGUAGES).toEqual(['en']);
  });

  it('every English string is filled in', () => {
    for (const [key, value] of Object.entries(en)) expect(value.trim(), key).not.toBe('');
  });

  it('no screen, portal or page carries Kannada or Hindi text outside the Kannada word files and the one Hindi file', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
    const offenders = Object.entries(SOURCES).filter(([file, text]) => !KANNADA_FILES.test(file) && file !== HINDI_FILE && INDIC.test(text)).map(([file]) => file);
    expect(offenders).toEqual([]);
  });

  it('every word key a public link page uses has Kannada', () => {
    const used = new Set<string>();
    for (const [, text] of PUBLIC_SOURCES) {
      for (const m of text.matchAll(/['"`]([a-zA-Z0-9_.-]+)['"`]/g)) if (m[1] in en) used.add(m[1]);
      // `pub.sb.proof.${k}`-style keys: every key with that start and end.
      for (const m of text.matchAll(/`([a-zA-Z0-9_.]+)\$\{[^}]+\}([a-zA-Z0-9_.]*)`/g)) {
        for (const key of Object.keys(en)) if (key.startsWith(m[1]) && key.endsWith(m[2]) && !key.slice(m[1].length, key.length - m[2].length).includes('.')) used.add(key);
      }
    }
    expect(used.size).toBeGreaterThan(500);
    const missing = [...used].filter((key) => !(key in kn) && !SAME_IN_KANNADA.has(key));
    expect(missing).toEqual([]);
  });

  it('Kannada keeps every amount, number and name the English carries ({placeholders} match)', () => {
    for (const [key, text] of Object.entries(kn)) {
      expect(key in en, key).toBe(true);
      expect(placeholders(text), key).toEqual(placeholders(en[key as MessageKey]));
      expect(text.trim(), key).not.toBe('');
    }
  });

  it('Hindi covers exactly the consent page short box, with every amount and number (30 Dec 2026)', () => {
    expect(Object.keys(hi).sort()).toEqual(Object.keys(consentShortEn).sort());
    for (const [key, text] of Object.entries(hi)) {
      expect(placeholders(text), key).toEqual(placeholders(en[key as MessageKey]));
      expect(kn[key as MessageKey], key).toBeTruthy();
    }
    expect(translateDisplay('hi', 'common.logout')).toBe('Log out');
  });

  it('the short box writes no amount or number of days itself: they all come from Settings', () => {
    for (const words of [consentShortEn, hi, kn]) {
      for (const [key, text] of Object.entries(words)) if (key.startsWith('pub.short.')) expect(text, key).not.toMatch(/[\d₹०-९೦-೯]/);
    }
  });

  it('Kannada falls back to English for a key with no Kannada', () => {
    expect(translateDisplay('kn', 'common.logout')).toBe('Log out');
    expect(translateDisplay('kn', 'pub.otp.send', { phone: '******2345' })).toContain('******2345');
    expect(translateDisplay('en', 'pub.otp.send', { phone: '******2345' })).toBe('Send code to ******2345');
  });

  it('interpolates variables', () => {
    expect(interpolate('Hello {name}, {n} new', { name: 'Ravi', n: 3 })).toBe('Hello Ravi, 3 new');
    expect(interpolate('Keep {unknown}', {})).toBe('Keep {unknown}');
    expect(translate('en', 'common.logout')).toBe('Log out');
  });

  it('renders English and sets <html lang="en">, whatever an old saved choice says', () => {
    localStorage.setItem('laboura_lang', 'kn');
    function Probe() {
      const t = useT();
      return <p>{t('common.logout')}</p>;
    }
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByText('Log out')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
    expect(screen.queryByRole('group', { name: 'Language' })).toBeNull();
  });
});
