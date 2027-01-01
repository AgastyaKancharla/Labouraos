import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { secureStorage, type KeyValueStore } from '@/lib/storage';
import { setV2Language } from '@/v2/i18n';
import type { MessageKey } from './en';
import { DEFAULT_LANGUAGE, isLanguage, translate, translatePlural, type Language, type Params, type PluralKey } from './translate';

/** Where the phone remembers the chosen language. */
export const LANGUAGE_STORAGE_KEY = 'laboura_app_language';

interface I18nValue {
  language: Language;
  /** null while the saved choice is being read; false until the person has picked a language. */
  chosen: boolean | null;
  setLanguage: (language: Language) => Promise<void>;
  t: (key: MessageKey, params?: Params) => string;
  tn: (key: PluralKey, count: number, params?: Params) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

interface Props {
  children: ReactNode;
  storage?: KeyValueStore;
  /** Tests: start in this language, already chosen. */
  initialLanguage?: Language;
}

/** The app language (1 Dec): picked on the first screen, saved on the phone, changeable in Settings. */
export function I18nProvider({ children, storage = secureStorage, initialLanguage }: Props) {
  const [language, setLanguageState] = useState<Language>(initialLanguage ?? DEFAULT_LANGUAGE);
  const [chosen, setChosen] = useState<boolean | null>(initialLanguage ? true : null);

  useEffect(() => {
    if (initialLanguage) return;
    let live = true;
    void storage.getItem(LANGUAGE_STORAGE_KEY).then((saved) => {
      if (!live) return;
      if (isLanguage(saved)) setLanguageState(saved);
      setChosen(isLanguage(saved));
    });
    return () => {
      live = false;
    };
  }, [storage, initialLanguage]);

  const setLanguage = useCallback(
    async (next: Language) => {
      setLanguageState(next);
      setChosen(true);
      await storage.setItem(LANGUAGE_STORAGE_KEY, next);
    },
    [storage],
  );

  // The remade screens (src/v2) read the language from here: set before anything under this provider is drawn.
  setV2Language(language);

  const value = useMemo<I18nValue>(
    () => ({
      language,
      chosen,
      setLanguage,
      t: (key, params) => translate(language, key, params),
      tn: (key, count, params) => translatePlural(language, key, count, params),
    }),
    [language, chosen, setLanguage],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** The app's words where a screen may also be drawn outside the provider (the test-mode strip): null there. */
export function useOptionalI18n(): I18nValue | null {
  return useContext(I18nContext);
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside <I18nProvider>');
  return value;
}
