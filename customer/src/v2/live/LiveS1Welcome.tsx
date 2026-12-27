import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { LANGUAGES, useI18n, type Language } from '@/i18n';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { fonts } from '@/theme';
import { FILM_WORDS, filmLang } from '../data/howItWorks';
import { FitScroll } from '../fit';
import { HowItWorks } from '../HowItWorks';
import { Pic, type PicName } from '../pictures';
import { SPOKEN_LANGUAGES, t2, t2In, tallScript, v2Speaks } from '../i18n';
import { rich } from '../i18n/rich';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { Btn, C, Col, Grid, Icon, Logo, NOTE_FG, Note, Row, SHADOW, Swoosh, Txt, ic } from '../ui';
import { useJobsAndPeople } from './interestParts';
import { Text } from '../words';

/** The three promises of the design's welcome page (the same words as the film "How Laboura works"). */
const PROMISES: readonly { t: string; s: string; pic: PicName }[] = [
  { t: 'Free to join and look around', s: 'You pay only when an interview is ready for you.', pic: 'rupee' },
  { t: 'Checked before an interview', s: 'We check the worker\'s ID and the shop before they meet.', pic: 'shield' },
  { t: 'Your number stays private', s: 'We never show it to the other side.', pic: 'privacy' },
];

/** The first letter of each language in its own script. Decoration only. */
const LETTERS: Readonly<Record<string, string>> = { en: 'A', hi: 'अ', kn: 'ಕ', te: 'తె', ta: 'த', ml: 'മ' };

/** While the lists of jobs and people are switched off there is nothing to look around in, so it is not promised. */
const FREE_TO_JOIN = 'Free to join';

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
 * What is real here: the languages the remade screens speak (`SPOKEN_LANGUAGES`: six,
 * each with every sentence written, never a half English app), and the choice goes to
 * the app's language setter, which saves it on the phone. The help number comes from the server (`GET /config`), and is left out when it has none.
 */
export default function LiveS1Welcome() {
  // The phone's own bottom bar lies over the page: the last button ends above it.
  const insets = useSafeAreaInsets();
  // Where there is no room for the tick beside the words, it sits on the card's corner.
  const narrow = useWindowDimensions().width < 360;
  const nav = useNav();
  const p = useParams();
  const { set } = useV2();
  const { language, setLanguage } = useI18n();
  const support = useSupport();
  const { signedOutReason } = useAuth();
  const looks = useJobsAndPeople() === 'on';
  const [picked, setPicked] = useState<Language | null>(null);
  const [step, setStep] = useState<'lang' | 'welcome'>(p.step === 'welcome' || signedOutReason === 'expired' ? 'welcome' : 'lang');
  const [film, setFilm] = useState(false);

  // Until a card is tapped, the language the phone already has (English the first time).
  const current = picked ?? (v2Speaks(language) ? language : 'en');
  const name = LANGUAGES.find((l) => l.code === current)?.name ?? 'English';
  /** The film plays in the language of the app. */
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
    <LinearGradient colors={[C.blue, C.blueDark]} style={[styles.app, { paddingBottom: insets.bottom }]} testID="live-s1-welcome">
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
            <Text style={styles.lead}>{t2In(current, 'You can change it later.')}</Text>
            <Grid cols={2} gap={8}>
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
                    <View style={[styles.mark, on ? styles.markOn : null]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
                      <Text style={[styles.markT, { color: fg }]}>{LETTERS[l.code]}</Text>
                    </View>
                    <Col grow>
                      <Text style={[styles.langName, { color: fg }]}>{l.name}</Text>
                      <Text style={[styles.langEn, { color: fg }]}>{l.english}</Text>
                    </Col>
                    {on ? (
                      <View style={[styles.tick, narrow ? styles.tickCorner : null]}>
                        <Icon d={ic.check} size={12} color={C.white} sw={3.4} />
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </Grid>
            <Text style={styles.soon} testID="s1-lang-note">
              {t2In(current, 'Your choice is saved on this phone.')}
            </Text>
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={[styles.h1Big, tallScript() ? styles.h1BigTall : null]}>
              {t2('Verified workers.\nReal jobs nearby.')}
            </Text>
            <Text style={styles.leadBig}>{t2('Laboura brings workers and businesses together, and stays with you till the interview.')}</Text>
            <Pressable onPress={() => setFilm(true)} accessibilityRole="button" testID="s1-video" style={styles.video}>
              <LinearGradient colors={['rgba(255,255,255,0.16)', 'rgba(255,255,255,0.08)']} style={StyleSheet.absoluteFill} />
              <View style={styles.playRing}>
                <View style={styles.play}>
                  <Icon d="M8 5v14l11-7z" size={24} color={C.blue} fill />
                </View>
              </View>
              <Text style={styles.videoT}>{t2('How Laboura works · 30 sec')}</Text>
              <Text style={styles.videoS}>{t2('In {language}', { language: FILM_WORDS[filmIn].name })}</Text>
            </Pressable>
            <Col gap={8} style={styles.promises}>
              {PROMISES.map((pr, i) => (
                <Row key={pr.t} gap={12} style={styles.promise}>
                  <Pic name={pr.pic} size={44} />
                  <Col grow gap={4}>
                    <Text style={styles.promiseT}>{t2(i === 0 && !looks ? FREE_TO_JOIN : pr.t)}</Text>
                    <Text style={styles.promiseS}>{t2(pr.s)}</Text>
                  </Col>
                </Row>
              ))}
            </Col>
            <View style={styles.spacer} />
            <Btn label="Get started" variant="white" size="lg" onPress={() => nav.go('S2Login')} testID="s1-start" style={SHADOW.btn} />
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
          </>
        )}
      </FitScroll>
      {/* Under the scroll, so it stays in sight on a small phone. */}
      {step === 'lang' ? (
        <View style={styles.bar}>
          <Btn label={t2In(current, 'Continue')} variant="white" size="lg" onPress={keep} testID="s1-continue" />
        </View>
      ) : null}
      <HowItWorks visible={film} lang={filmIn} onClose={() => setFilm(false)} />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1 },
  fill: { flex: 1 },
  page: { paddingTop: 20, paddingHorizontal: 22, paddingBottom: 26 },
  brand: { fontFamily: fonts.display800, fontSize: 30, color: C.white },
  stripe: { marginTop: 18, borderRadius: 2, overflow: 'hidden' },
  spacer: { flex: 1, minHeight: 18 },
  bar: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 16 },

  h1: { fontFamily: fonts.display800, fontSize: 26, lineHeight: 36, color: C.white, marginTop: 24, marginBottom: 4 },
  lead: { fontFamily: fonts.body400, fontSize: 15, lineHeight: 21, color: C.onHero, marginBottom: 16 },
  lang: {
    minHeight: 64,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(255,255,255,0.10)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  langOn: { borderColor: C.white, backgroundColor: C.white },
  mark: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  markOn: { backgroundColor: C.tint },
  markT: { fontFamily: fonts.body700, fontSize: 16, lineHeight: 24 },
  tick: { width: 20, height: 20, borderRadius: 10, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' },
  tickCorner: { position: 'absolute', top: -5, right: -3, borderWidth: 1.5, borderColor: C.white },
  langName: { fontFamily: fonts.body700, fontSize: 17, lineHeight: 24 },
  langEn: { fontFamily: fonts.body400, fontSize: 12.5, lineHeight: 17, opacity: 0.85 },
  soon: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 20, color: PALE, marginTop: 12 },

  h1Big: { fontFamily: fonts.display800, fontSize: 30, lineHeight: 35, color: C.white, marginTop: 24 },
  h1BigTall: { fontSize: 27, lineHeight: 40 },
  leadBig: { fontFamily: fonts.body400, fontSize: 16, lineHeight: 24, color: C.onHero, marginTop: 10 },
  video: {
    overflow: 'hidden',
    marginTop: 16,
    minHeight: 104,
    paddingVertical: 10,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  playRing: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' },
  play: { width: 56, height: 56, borderRadius: 28, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  videoT: { fontFamily: fonts.body700, fontSize: 15, color: C.white, textAlign: 'center', paddingHorizontal: 12 },
  videoS: { fontFamily: fonts.body400, fontSize: 14, color: C.onHero, textAlign: 'center' },
  promises: { marginTop: 14 },
  promise: { backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 16, padding: 12 },
  promiseT: { fontFamily: fonts.body700, fontSize: 15, lineHeight: 22, color: C.white },
  promiseS: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 21, color: C.onHero },
  login: { marginTop: 8, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  loginT: { fontFamily: fonts.body600, fontSize: 16, color: C.white, textAlign: 'center' },
  privacy: { marginTop: 4, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  foot: { fontFamily: fonts.body400, fontSize: 13, lineHeight: 20, color: C.onHeader, textAlign: 'center' },
  help: { marginTop: 6, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  change: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  changeT: { fontFamily: fonts.body600, fontSize: 14, color: PALE, textAlign: 'center' },
});
