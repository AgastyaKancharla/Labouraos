import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts } from '@/theme';
import { isV2Connected } from '../connected';
import { FILM_WORDS, filmLang } from '../data/howItWorks';
import { FitScroll } from '../fit';
import { HowItWorks } from '../HowItWorks';
import LiveS1Welcome from '../live/LiveS1Welcome';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { B, Btn, C, Col, Grid, Icon, Logo, Row, Swoosh, Tile, ic } from '../ui';

/** The languages of the first screen: its own name, then the English name. */
const LANGS: readonly { n: string; en: string }[] = [
  { n: 'English', en: 'English' },
  { n: 'हिन्दी', en: 'Hindi' },
  { n: 'ಕನ್ನಡ', en: 'Kannada' },
  { n: 'தமிழ்', en: 'Tamil' },
  { n: 'తెలుగు', en: 'Telugu' },
  { n: 'മലയാളം', en: 'Malayalam' },
  { n: 'বাংলা', en: 'Bengali' },
  { n: 'ଓଡ଼ିଆ', en: 'Odia' },
  { n: 'मराठी', en: 'Marathi' },
  { n: 'ગુજરાતી', en: 'Gujarati' },
  { n: 'ਪੰਜਾਬੀ', en: 'Punjabi' },
  { n: 'অসমীয়া', en: 'Assamese' },
  { n: 'اردو', en: 'Urdu' },
];

const PROMISES: readonly { t: string; s: string; bg: string; icon: string }[] = [
  { t: 'Free to join and look around', s: 'You pay only when an interview is ready for you.', bg: C.gold, icon: ic.rupee },
  { t: 'Checked before an interview', s: 'We check the worker\'s ID and the shop before they meet.', bg: C.cyan, icon: ic.shield },
  { t: 'Your number stays private', s: 'We never show it to the other side.', bg: '#FFB27A', icon: ic.warn },
];

/** The paler blue-white of the small lines on this dark page. */
const PALE = '#C4D8F7';

/** The first screen: choose a language, then the welcome page. Its own dark-blue full page, no header. */
function SampleS1Welcome() {
  const insets = useSafeAreaInsets();
  const nav = useNav();
  const p = useParams();
  const { set } = useV2();
  const [lang, setLang] = useState('हिन्दी');
  const [step, setStep] = useState<'lang' | 'welcome'>(p.step === 'welcome' ? 'welcome' : 'lang');
  const [film, setFilm] = useState(false);
  /** The film plays in English, Hindi or Kannada; any other language picked gets the English one for now. */
  const filmIn = filmLang(lang);

  return (
    <View style={[styles.app, { paddingBottom: insets.bottom }]} testID="s1-welcome">
      <FitScroll style={styles.fill} contentStyle={styles.page} grow testID="s1-body">
        <Row>
          <Logo size={64} />
          <Text style={styles.brand}>Laboura</Text>
        </Row>
        <View style={styles.stripe}>
          <Swoosh />
        </View>

        {step === 'lang' ? (
          <>
            <Text accessibilityRole="header" style={styles.h1}>
              Choose your language
            </Text>
            <Text style={styles.lead}>Tap the speaker to hear it. You can change it later.</Text>
            <Grid cols={2} gap={8}>
              {LANGS.map((l) => {
                const on = lang === l.n;
                const fg = on ? C.blue : C.white;
                return (
                  <Pressable
                    key={l.en}
                    onPress={() => setLang(l.n)}
                    accessibilityRole="button"
                    accessibilityLabel={l.en}
                    accessibilityState={{ selected: on }}
                    testID={`s1-lang-${l.en}`}
                    style={[styles.lang, on ? styles.langOn : null]}
                  >
                    <Col grow>
                      <Text style={[styles.langName, { color: fg }]}>{l.n}</Text>
                      <Text style={[styles.langEn, { color: fg }]}>{l.en}</Text>
                    </Col>
                    <View style={[styles.spk, on ? { backgroundColor: C.blue100 } : null]}>
                      <Icon d={ic.speaker} size={16} color={fg} />
                    </View>
                  </Pressable>
                );
              })}
            </Grid>
            <Text style={styles.soon}>All other languages coming soon.</Text>
            <View style={styles.spacer} />
            <Btn
              label={`Continue in ${lang}`}
              variant="white"
              size="lg"
              testID="s1-continue"
              onPress={() => {
                set({ lang });
                setStep('welcome');
              }}
            />
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={styles.h1Big}>
              {'Verified workers.\nReal jobs nearby.'}
            </Text>
            <Text style={styles.leadBig}>Laboura brings workers and businesses together, and stays with you till the interview.</Text>
            <Pressable onPress={() => setFilm(true)} accessibilityRole="button" testID="s1-video" style={styles.video}>
              <View style={styles.play}>
                <Icon d="M8 5v14l11-7z" size={22} color={C.blue} fill />
              </View>
              <Text style={styles.videoT}>How Laboura works · 30 sec</Text>
              <Text style={styles.videoS}>{`In ${FILM_WORDS[filmIn].name}`}</Text>
            </Pressable>
            <Col gap={8} style={styles.promises}>
              {PROMISES.map((pr) => (
                <Row key={pr.t} gap={12} style={styles.promise}>
                  <Tile size={40} style={{ backgroundColor: pr.bg }}>
                    <Icon d={pr.icon} size={20} color={C.navy} />
                  </Tile>
                  <Col grow gap={4}>
                    <Text style={styles.promiseT}>{pr.t}</Text>
                    <Text style={styles.promiseS}>{pr.s}</Text>
                  </Col>
                </Row>
              ))}
            </Col>
            <View style={styles.spacer} />
            <Btn label="Get started" variant="white" size="lg" to="S2Login" testID="s1-start" />
            <Pressable onPress={() => nav.open('S2e_Return')} accessibilityRole="button" testID="s1-login" style={styles.login}>
              <Text style={styles.loginT}>I already have an account · Log in</Text>
            </Pressable>
            <Pressable onPress={() => nav.open('X4Privacy')} accessibilityRole="link" testID="s1-privacy" style={styles.privacy}>
              <Text style={styles.foot}>
                {'Read our '}
                <B color={C.white}>privacy policy and terms</B>
                {' before you start.'}
              </Text>
            </Pressable>
            <Text style={[styles.foot, styles.help]}>
              {'Need help? WhatsApp '}
              <B color={C.white}>91803 12719</B>
              {' · Call '}
              <B color={C.white}>080-4831 8000</B>
            </Text>
            <Pressable onPress={() => setStep('lang')} accessibilityRole="button" testID="s1-change-lang" style={styles.change}>
              <Text style={styles.changeT}>{`Language: ${lang} · change`}</Text>
            </Pressable>
          </>
        )}
      </FitScroll>
      <HowItWorks visible={film} lang={filmIn} onClose={() => setFilm(false)} />
    </View>
  );
}

/** The sample screen (made-up data, no server), or the connected one in the connected build. No hooks here. */
export default function S1Welcome() {
  return isV2Connected() ? <LiveS1Welcome /> : <SampleS1Welcome />;
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: C.blueDark },
  fill: { flex: 1 },
  page: { paddingTop: 20, paddingHorizontal: 22, paddingBottom: 26 },
  brand: { fontFamily: fonts.display800, fontSize: 30, color: C.white },
  stripe: { marginTop: 18, borderRadius: 2, overflow: 'hidden' },
  spacer: { flex: 1, minHeight: 18 },

  h1: { fontFamily: fonts.display800, fontSize: 26, lineHeight: 31, color: C.white, marginTop: 26, marginBottom: 4 },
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
  spk: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  soon: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 20, color: PALE, marginTop: 12 },

  h1Big: { fontFamily: fonts.display800, fontSize: 30, lineHeight: 35, color: C.white, marginTop: 24 },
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
  promises: { marginTop: 14 },
  promise: { backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12 },
  promiseT: { fontFamily: fonts.body700, fontSize: 15, lineHeight: 20, color: C.white },
  promiseS: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 19, color: C.onHero },
  login: { marginTop: 8, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  loginT: { fontFamily: fonts.body600, fontSize: 16, color: C.white, textAlign: 'center' },
  privacy: { marginTop: 4, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  foot: { fontFamily: fonts.body400, fontSize: 13, lineHeight: 20, color: C.onHeader, textAlign: 'center' },
  help: { marginTop: 10 },
  change: { minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  changeT: { fontFamily: fonts.body600, fontSize: 14, color: PALE, textAlign: 'center' },
});
