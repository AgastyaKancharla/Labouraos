import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { LANGUAGES, useI18n, type Language } from '@/i18n';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { fonts } from '@/theme';
import { FILM_WORDS, filmLang } from '../data/howItWorks';
import { FitScroll } from '../fit';
import { HowItWorks } from '../HowItWorks';
import { asTyped, SPOKEN_LANGUAGES, t2, t2In, tallScript, v2Speaks } from '../i18n';
import { rich } from '../i18n/rich';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { Btn, C, Col, Icon, Logo, NOTE_FG, Note, Row, Swoosh, Txt, ic } from '../ui';
import { useCompany } from '@/screens/shared/useCompany';

/** What a person can count on, each in a few words. Only what Laboura really does today. */
const PROMISES: readonly { t: string; icon: string }[] = [
  { t: 'Free to join', icon: ic.check },
  { t: 'Your number stays private', icon: ic.lock },
  { t: 'Real people you can call', icon: ic.phone },
];

/** Why the person is out, when it was not their own Log out. */
const SIGNED_OUT_WORDS = {
  expired: 'You were signed out. Log in again with your number and PIN.',
  deleted: 'We have your request to delete your account. Our team does this by hand.',
} as const;

/** The paler blue-white of the small lines on this dark page. */
const PALE = '#C4D8F7';

/**
 * The connected first screen: choose a language, then the welcome page.
 *
 * What is real here: the languages the remade screens speak (English, Hindi and Kannada: `SPOKEN_LANGUAGES`; Telugu,
 * Tamil and Malayalam come back once their lines are written, never as a half English app), and the choice goes to
 * the app's language setter, which saves it on the phone. The help number comes from the server (`GET /config`), and is left out when it has none.
 */
export default function LiveS1Welcome() {
  // The phone's own bottom bar lies over the page: the last button ends above it.
  const insets = useSafeAreaInsets();
  const nav = useNav();
  const p = useParams();
  const { set } = useV2();
  const { language, setLanguage } = useI18n();
  const support = useSupport();
  const { signedOutReason } = useAuth();
  const company = useCompany();
  const [picked, setPicked] = useState<Language | null>(null);
  const [step, setStep] = useState<'lang' | 'welcome'>(p.step === 'welcome' || signedOutReason === 'expired' ? 'welcome' : 'lang');
  const [film, setFilm] = useState(false);

  // Until a card is tapped, the language the phone already has (English the first time).
  const current = picked ?? (v2Speaks(language) ? language : 'en');
  const name = LANGUAGES.find((l) => l.code === current)?.name ?? 'English';
  /** The film plays in English, Hindi or Kannada; any other language gets the English one for now. */
  const filmIn = filmLang(name);
  const phone = support.phone;
  const out = signedOutReason === 'expired' || signedOutReason === 'deleted' ? SIGNED_OUT_WORDS[signedOutReason] : null;

  const keep = () => {
    // Saved on the phone by the app's own setter; a phone that cannot save still goes on in that language.
    void setLanguage(current).catch(() => undefined);
    set({ lang: name });
    setStep('welcome');
  };

  return (
    <View style={[styles.app, { paddingBottom: insets.bottom }]} testID="live-s1-welcome">
      <FitScroll style={styles.fill} contentStyle={styles.page} grow testID="s1-body">
        <Row>
          <Logo size={64} />
          <Text style={styles.brand}>Laboura</Text>
        </Row>
        <View style={styles.stripe}>
          <Swoosh />
        </View>
        {out ? (
          <Note tone="info">
            <Txt v="note" color={NOTE_FG.info} testID="s1-signed-out">
              {out}
            </Txt>
          </Note>
        ) : null}

        {step === 'lang' ? (
          <>
            <Text accessibilityRole="header" style={styles.h1}>
              {t2In(current, 'Choose your language')}
            </Text>
            <Text style={styles.lead}>{t2In(current, 'We will talk to you in this language.')}</Text>
            <Col gap={12}>
              {SPOKEN_LANGUAGES.map((l) => {
                const on = current === l.code;
                const fg = on ? C.blue : C.white;
                return (
                  <Pressable
                    key={l.code}
                    onPress={() => setPicked(l.code)}
                    accessibilityRole="button"
                    accessibilityLabel={l.english}
                    accessibilityState={{ selected: on }}
                    testID={`s1-lang-${l.english}`}
                    style={[styles.lang, on ? styles.langOn : null]}
                  >
                    <Col grow>
                      <Text style={[styles.langName, { color: fg }]}>{l.name}</Text>
                      <Text style={[styles.langEn, { color: fg }]}>{l.english}</Text>
                    </Col>
                    {on ? <Icon d={ic.check} size={22} color={C.blue} sw={3} /> : null}
                  </Pressable>
                );
              })}
            </Col>
            <View style={styles.spacer} />
            <Btn label={t2In(current, 'Continue')} variant="white" size="lg" onPress={keep} testID="s1-continue" />
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={[styles.h1Big, tallScript() ? styles.h1BigTall : null]}>
              {t2('Good jobs.\nGood people.')}
            </Text>
            <Text style={styles.leadBig}>{t2('Laboura brings workers and businesses together, and stays with you till the interview.')}</Text>
            <Pressable onPress={() => setFilm(true)} accessibilityRole="button" testID="s1-video" style={styles.video}>
              <View style={styles.play}>
                <Icon d="M8 5v14l11-7z" size={22} color={C.blue} fill />
              </View>
              <Text style={styles.videoT}>{t2('How Laboura works · 30 sec')}</Text>
              <Text style={styles.videoS}>{t2('In {language}', { language: FILM_WORDS[filmIn].name })}</Text>
            </Pressable>
            <Col gap={14} style={styles.promises}>
              {PROMISES.map((pr) => (
                <Row key={pr.t} gap={12}>
                  <View style={styles.promiseIcon}>
                    <Icon d={pr.icon} size={18} color={C.white} sw={2.4} />
                  </View>
                  <Text style={styles.promiseT}>{t2(pr.t)}</Text>
                </Row>
              ))}
            </Col>
            <View style={styles.spacer} />
            <Btn label="Get started" variant="white" size="lg" onPress={() => nav.go('S2Login')} testID="s1-start" />
            <Pressable onPress={() => nav.go('S2Login', { mode: 'Returning user' })} accessibilityRole="button" testID="s1-login" style={styles.login}>
              <Text style={styles.loginT}>{t2('I already have an account · Log in')}</Text>
            </Pressable>
            <Pressable onPress={() => nav.go('X4Privacy')} accessibilityRole="link" testID="s1-privacy" style={styles.privacy}>
              <Text style={styles.foot}>
                {rich('Read our <b>privacy policy</b> before you start.', undefined, C.white)}
              </Text>
            </Pressable>
            {phone ? (
              <Pressable onPress={() => openUrl(callUrl(phone))} accessibilityRole="button" testID="s1-help" style={styles.help}>
                <Text style={styles.foot}>
                  {rich('Need help? Call <b>{phone}</b>', { phone }, C.white)}
                </Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => setStep('lang')} accessibilityRole="button" testID="s1-change-lang" style={styles.change}>
              <Text style={styles.changeT}>{t2('Language: {language} · change', { language: name })}</Text>
            </Pressable>
            <Text style={styles.company} testID="s1-company">
              {[asTyped(company.legalName), company.cin ? `CIN ${company.cin}` : null].filter(Boolean).join('\n')}
            </Text>
          </>
        )}
      </FitScroll>
      <HowItWorks visible={film} lang={filmIn} onClose={() => setFilm(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: C.blueDark },
  fill: { flex: 1 },
  page: { paddingTop: 20, paddingHorizontal: 22, paddingBottom: 26 },
  brand: { fontFamily: fonts.display800, fontSize: 30, color: C.white },
  stripe: { marginTop: 18, borderRadius: 2, overflow: 'hidden' },
  spacer: { flex: 1, minHeight: 18 },

  h1: { fontFamily: fonts.display800, fontSize: 26, lineHeight: 36, color: C.white, marginTop: 24, marginBottom: 4 },
  lead: { fontFamily: fonts.body400, fontSize: 15, lineHeight: 21, color: C.onHero, marginBottom: 16 },
  lang: {
    minHeight: 72,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.3)',
    backgroundColor: 'rgba(255,255,255,0.06)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 18,
  },
  langOn: { borderColor: C.white, backgroundColor: C.white },
  langName: { fontFamily: fonts.body700, fontSize: 20, lineHeight: 28 },
  langEn: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 19, opacity: 0.85 },

  h1Big: { fontFamily: fonts.display800, fontSize: 38, lineHeight: 46, color: C.white, marginTop: 28 },
  h1BigTall: { fontSize: 32, lineHeight: 46 },
  leadBig: { fontFamily: fonts.body400, fontSize: 16, lineHeight: 24, color: C.onHero, marginTop: 10 },
  video: {
    marginTop: 16,
    minHeight: 104,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  play: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  videoT: { fontFamily: fonts.body700, fontSize: 15, color: C.white },
  videoS: { fontFamily: fonts.body400, fontSize: 14, color: C.onHero },
  promises: { marginTop: 22 },
  promiseIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  promiseT: { flex: 1, fontFamily: fonts.body600, fontSize: 17, lineHeight: 25, color: C.white },
  company: { marginTop: 10, fontFamily: fonts.body400, fontSize: 12, lineHeight: 18, color: PALE, textAlign: 'center' },
  login: { marginTop: 8, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  loginT: { fontFamily: fonts.body600, fontSize: 16, color: C.white, textAlign: 'center' },
  privacy: { marginTop: 4, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  foot: { fontFamily: fonts.body400, fontSize: 13, lineHeight: 20, color: C.onHeader, textAlign: 'center' },
  help: { marginTop: 6, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  change: { minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  changeT: { fontFamily: fonts.body600, fontSize: 14, color: PALE, textAlign: 'center' },
});
