import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { LANGUAGES, useI18n, type Language } from '@/i18n';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { fonts } from '@/theme';
import { FILM_WORDS, filmLang } from '../data/howItWorks';
import { FitScroll } from '../fit';
import { HowItWorks } from '../HowItWorks';
import { SPOKEN_LANGUAGES, t2, t2In, tallScript, v2Speaks } from '../i18n';
import { rich } from '../i18n/rich';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { Btn, C, Col, Grid, Icon, Logo, NOTE_FG, Note, Row, Swoosh, Tile, Txt, ic } from '../ui';
import { useJobsAndPeople } from './interestParts';
import { Text } from '../words';

/** The three promises of the design's welcome page (the same words as the film "How Laboura works"). */
const PROMISES: readonly { t: string; s: string; bg: string; icon: string }[] = [
  { t: 'Free to join and look around', s: 'You pay only when an interview is ready for you.', bg: C.gold, icon: ic.rupee },
  { t: 'Checked before an interview', s: 'We check the worker\'s ID and the shop before they meet.', bg: C.cyan, icon: ic.shield },
  { t: 'Your number stays private', s: 'We never show it to the other side.', bg: '#FFB27A', icon: ic.lock },
];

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
                    <Col grow>
                      <Text style={[styles.langName, { color: fg }]}>{l.name}</Text>
                      <Text style={[styles.langEn, { color: fg }]}>{l.english}</Text>
                    </Col>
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
              <View style={styles.play}>
                <Icon d="M8 5v14l11-7z" size={22} color={C.blue} fill />
              </View>
              <Text style={styles.videoT}>{t2('How Laboura works · 30 sec')}</Text>
              <Text style={styles.videoS}>{t2('In {language}', { language: FILM_WORDS[filmIn].name })}</Text>
            </Pressable>
            <Col gap={8} style={styles.promises}>
              {PROMISES.map((pr, i) => (
                <Row key={pr.t} gap={12} style={styles.promise}>
                  <Tile size={40} style={{ backgroundColor: pr.bg }}>
                    <Icon d={pr.icon} size={20} color={C.navy} />
                  </Tile>
                  <Col grow gap={4}>
                    <Text style={styles.promiseT}>{t2(i === 0 && !looks ? FREE_TO_JOIN : pr.t)}</Text>
                    <Text style={styles.promiseS}>{t2(pr.s)}</Text>
                  </Col>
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
  bar: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 16, backgroundColor: C.blueDark },

  h1: { fontFamily: fonts.display800, fontSize: 26, lineHeight: 36, color: C.white, marginTop: 24, marginBottom: 4 },
  lead: { fontFamily: fonts.body400, fontSize: 15, lineHeight: 21, color: C.onHero, marginBottom: 16 },
  lang: {
    minHeight: 58,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.3)',
    backgroundColor: 'rgba(255,255,255,0.06)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingVertical: 6,
    paddingLeft: 14,
    paddingRight: 10,
  },
  langOn: { borderColor: C.white, backgroundColor: C.white },
  langName: { fontFamily: fonts.body700, fontSize: 17, lineHeight: 24 },
  langEn: { fontFamily: fonts.body400, fontSize: 12.5, lineHeight: 17, opacity: 0.85 },
  soon: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 20, color: PALE, marginTop: 12 },

  h1Big: { fontFamily: fonts.display800, fontSize: 30, lineHeight: 35, color: C.white, marginTop: 24 },
  h1BigTall: { fontSize: 27, lineHeight: 40 },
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
  videoT: { fontFamily: fonts.body700, fontSize: 15, color: C.white, textAlign: 'center', paddingHorizontal: 12 },
  videoS: { fontFamily: fonts.body400, fontSize: 14, color: C.onHero, textAlign: 'center' },
  promises: { marginTop: 14 },
  promise: { backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12 },
  promiseT: { fontFamily: fonts.body700, fontSize: 15, lineHeight: 22, color: C.white },
  promiseS: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 21, color: C.onHero },
  login: { marginTop: 8, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  loginT: { fontFamily: fonts.body600, fontSize: 16, color: C.white, textAlign: 'center' },
  privacy: { marginTop: 4, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  foot: { fontFamily: fonts.body400, fontSize: 13, lineHeight: 20, color: C.onHeader, textAlign: 'center' },
  help: { marginTop: 6, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  change: { minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  changeT: { fontFamily: fonts.body600, fontSize: 14, color: PALE, textAlign: 'center' },
});
