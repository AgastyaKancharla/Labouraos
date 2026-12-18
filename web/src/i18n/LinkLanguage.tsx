import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DisplayLanguageProvider, useI18n, type DisplayLanguage } from './I18nProvider';
import { KANNADA_NAME } from './kn';

/**
 * Owner, 18 Dec 2026: "a button where you can just click on it so that the English will change to Kannada".
 * The public link pages (/p/…) carry an "English | Kannada" switch. The choice is kept in this browser, so every
 * step of a link (and the next link opened on the same phone) stays in the language picked. Only the words on
 * screen change: what is recorded, signed or sent stays English (`useI18n().language`).
 */
export const LINK_LANGUAGE_KEY = 'laboura_link_lang';

export function savedLinkLanguage(): DisplayLanguage {
  try {
    return localStorage.getItem(LINK_LANGUAGE_KEY) === 'kn' ? 'kn' : 'en';
  } catch {
    return 'en';
  }
}

function saveLinkLanguage(display: DisplayLanguage) {
  try {
    localStorage.setItem(LINK_LANGUAGE_KEY, display);
  } catch {
    // Private mode or storage blocked: the choice holds for this page only.
  }
}

const SetLanguageContext = createContext<((display: DisplayLanguage) => void) | null>(null);

export function LinkLanguageProvider({ children }: { children: ReactNode }) {
  const [display, setDisplayState] = useState<DisplayLanguage>(savedLinkLanguage);
  const setDisplay = useCallback((next: DisplayLanguage) => {
    setDisplayState(next);
    saveLinkLanguage(next);
  }, []);
  useEffect(() => {
    document.documentElement.lang = display;
    return () => {
      document.documentElement.lang = 'en';
    };
  }, [display]);
  return (
    <SetLanguageContext.Provider value={setDisplay}>
      <DisplayLanguageProvider display={display}>{children}</DisplayLanguageProvider>
    </SetLanguageContext.Provider>
  );
}

/** "English | Kannada" at the top of every public link page. */
export function LanguageSwitch() {
  const { t, display } = useI18n();
  const setDisplay = useContext(SetLanguageContext);
  const options = useMemo(
    () => [
      { value: 'en' as const, label: 'English', lang: 'en' },
      { value: 'kn' as const, label: KANNADA_NAME, lang: 'kn' },
    ],
    [],
  );
  if (!setDisplay) return null;
  return (
    <div className="lb-lang" role="group" aria-label={t('pub.lang.label')} data-testid="language-switch">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          lang={o.lang}
          className={display === o.value ? 'lb-lang__btn on' : 'lb-lang__btn'}
          aria-pressed={display === o.value}
          onClick={() => setDisplay(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
