import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { createMemoryStore } from '@/lib/storage';
import { en, type MessageKey } from './en';
import { hi } from './hi';
import { kn } from './kn';
import { ml } from './ml';
import { ta } from './ta';
import { te } from './te';
import { I18nProvider, LANGUAGE_STORAGE_KEY, useI18n } from './I18nProvider';
import { LANGUAGES, translate } from './translate';
import { PUSH_STRINGS } from '@/push/strings';

const slots = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join(',');
const TRANSLATIONS = { hi, kn, te, ta, ml } as const;

describe('the app languages (1 Dec)', () => {
  it('offers English, Hindi, Kannada, Telugu, Tamil and Malayalam', () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual(['en', 'hi', 'kn', 'te', 'ta', 'ml']);
  });

  it('every English string is filled in', () => {
    for (const [key, value] of Object.entries(en)) expect([key, value.trim().length > 0]).toEqual([key, true]);
  });

  it.each(Object.entries(TRANSLATIONS))('%s: only known keys, never empty, and the same {slots} as English', (_code, dict) => {
    for (const [key, value] of Object.entries(dict)) {
      expect([key, key in en]).toEqual([key, true]);
      expect([key, (value ?? '').trim().length > 0]).toEqual([key, true]);
      expect([key, slots(value ?? '')]).toEqual([key, slots(en[key as MessageKey])]);
    }
  });

  // 5 Dec: the payout screen and "My signed documents" were English in every other language.
  it.each(Object.entries(TRANSLATIONS))('%s: every screen word is translated (no English left over)', (_code, dict) => {
    // The brand tagline stays English: it is part of the logo on the welcome screen.
    const englishByDesign = new Set<string>(['welcome.brandTagline']);
    const missing = Object.keys(en).filter((key) => !englishByDesign.has(key) && !(dict as Record<string, string | undefined>)[key]);
    expect(missing).toEqual([]);
  });

  it.each(['hi', 'kn', 'te', 'ta', 'ml'] as const)('%s inbox words keep the same {slots} as English', (code) => {
    for (const [key, value] of Object.entries(PUSH_STRINGS[code])) {
      expect([key, slots(value ?? '')]).toEqual([key, slots(PUSH_STRINGS.en[key as keyof typeof PUSH_STRINGS.en])]);
    }
  });

  it('fills {slots} and falls back to English for a missing key', () => {
    expect(translate('en', 'jsHome.dayOf', { day: 12, total: 30 })).toBe('Day 12 of 30');
    expect(translate('hi', 'settings.mockMode')).toBe(hi['settings.mockMode'] ?? en['settings.mockMode']);
  });
});

function Probe() {
  const { t, language, chosen, setLanguage } = useI18n();
  return (
    <>
      <Text testID="probe">{`${t('settings.language')} ${language} ${String(chosen)}`}</Text>
      <Pressable testID="pick-kn" onPress={() => void setLanguage('kn')} />
    </>
  );
}

describe('the chosen language', () => {
  it('is not chosen on a new phone; picking one saves it', async () => {
    const storage = createMemoryStore();
    await render(<I18nProvider storage={storage}><Probe /></I18nProvider>);
    expect(await screen.findByText(/false$/)).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('pick-kn')));
    expect(await storage.getItem(LANGUAGE_STORAGE_KEY)).toBe('kn');
    expect(screen.getByTestId('probe')).toHaveTextContent(`${kn['settings.language'] ?? 'Language'} kn true`);
  });

  it('comes back from the phone on the next start', async () => {
    const storage = createMemoryStore({ [LANGUAGE_STORAGE_KEY]: 'hi' });
    await render(<I18nProvider storage={storage}><Probe /></I18nProvider>);
    expect(await screen.findByText(/ hi true$/)).toBeTruthy();
  });

  it('ignores an unknown saved value', async () => {
    const storage = createMemoryStore({ [LANGUAGE_STORAGE_KEY]: 'fr' });
    await render(<I18nProvider storage={storage}><Probe /></I18nProvider>);
    expect(await screen.findByText(/ en false$/)).toBeTruthy();
  });
});
