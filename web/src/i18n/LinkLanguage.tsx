import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DisplayLanguageProvider, useI18n, type DisplayLanguage } from './I18nProvider';
import { HINDI_NAME } from './hiConsentShort';
import { KANNADA_NAME } from './kn';

/**
 * Owner, 18 Dec 2026: "a button where you can just click on it so that the English will change to Kannada".
 * The public link pages (/p/…) carry an "English | Kannada" switch. The choice is kept in this browser, so every
 * step of a link (and the next link opened on the same phone) stays in the language picked. Only the words on
 * screen change: what is recorded, signed or sent stays English (`useI18n().language`).
 *
 * 30 Dec 2026: on the job seeker consent page (`useConsentPageLanguages`) the switch also offers Hindi, for the page's
 * short box, and a person who never picked a language starts in the phone's own one.
 */
export const LINK_LANGUAGE_KEY = 'laboura_link_lang';

/** The language picked on this phone before, or null when none was picked. */
function pickedLinkLanguage(): DisplayLanguage | null {
  try {
    const saved = localStorage.getItem(LINK_LANGUAGE_KEY);
    return saved === 'en' || saved === 'kn' || saved === 'hi' ? saved : null;
  } catch {
    return null;
  }
}

/** The first of the phone's own languages that the consent page has, else English. */
function phoneLanguage(): DisplayLanguage {
  const wanted = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of wanted) {
    const code = (tag ?? '').toLowerCase().split('-')[0];
    if (code === 'en' || code === 'kn' || code === 'hi') return code;
  }
  return 'en';
}

function saveLinkLanguage(display: DisplayLanguage) {
  try {
    localStorage.setItem(LINK_LANGUAGE_KEY, display);
  } catch {
    // Private mode or storage blocked: the choice holds for this page only.
  }
}

interface LinkLanguageValue {
  pick: (display: DisplayLanguage) => void;
  hindiOffered: boolean;
  /** The consent page is open: offer Hindi and start in the phone's language. Returns the clean-up. */
  openConsentPage: () => () => void;
}

const LinkLanguageContext = createContext<LinkLanguageValue | null>(null);

export function LinkLanguageProvider({ children }: { children: ReactNode }) {
  const [chosen, setChosen] = useState<DisplayLanguage | null>(pickedLinkLanguage);
  const [hindiOffered, setHindiOffered] = useState(false);
  const pick = useCallback((next: DisplayLanguage) => {
    setChosen(next);
    saveLinkLanguage(next);
  }, []);
  const openConsentPage = useCallback(() => {
    setHindiOffered(true);
    // The phone's language is only a starting point: it is not saved as the person's choice.
    setChosen((was) => was ?? phoneLanguage());
    return () => setHindiOffered(false);
  }, []);
  // Hindi exists only on the consent page: the other link pages show English to someone who picked it.
  const display: DisplayLanguage = chosen === 'hi' && !hindiOffered ? 'en' : (chosen ?? 'en');
  useEffect(() => {
    // With Hindi only the short box is in Hindi (it carries its own lang); the page itself is in English.
    document.documentElement.lang = display === 'kn' ? 'kn' : 'en';
    return () => {
      document.documentElement.lang = 'en';
    };
  }, [display]);
  const value = useMemo(() => ({ pick, hindiOffered, openConsentPage }), [pick, hindiOffered, openConsentPage]);
  return (
    <LinkLanguageContext.Provider value={value}>
      <DisplayLanguageProvider display={display}>{children}</DisplayLanguageProvider>
    </LinkLanguageContext.Provider>
  );
}

/** For the job seeker consent page only: Hindi in the switch, and the phone's language to start with. */
export function useConsentPageLanguages(): void {
  const open = useContext(LinkLanguageContext)?.openConsentPage;
  useEffect(() => open?.(), [open]);
}

/** "English | Kannada" at the top of every public link page ("English | Kannada | Hindi" on the consent page). */
export function LanguageSwitch() {
  const { t, display } = useI18n();
  const link = useContext(LinkLanguageContext);
  const hindi = link?.hindiOffered === true;
  const options = useMemo(
    () => [
      { value: 'en' as const, label: 'English', lang: 'en' },
      { value: 'kn' as const, label: KANNADA_NAME, lang: 'kn' },
      ...(hindi ? [{ value: 'hi' as const, label: HINDI_NAME, lang: 'hi' }] : []),
    ],
    [hindi],
  );
  if (!link) return null;
  return (
    <div className={hindi ? 'lb-lang lb-lang--three' : 'lb-lang'} role="group" aria-label={t('pub.lang.label')} data-testid="language-switch">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          lang={o.lang}
          className={display === o.value ? 'lb-lang__btn on' : 'lb-lang__btn'}
          aria-pressed={display === o.value}
          onClick={() => link.pick(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
