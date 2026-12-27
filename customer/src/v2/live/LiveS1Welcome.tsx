import { useState } from 'react';
import { Pressable, StyleSheet,  View } from 'react-native';
import { Text } from '../words';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { LANGUAGES, useI18n, type Language } from '@/i18n';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { fonts } from '@/theme';
import { Board, Label, Word } from '../board';
import { FILM_WORDS, filmLang } from '../data/howItWorks';
import { FitScroll } from '../fit';
import { HowItWorks } from '../HowItWorks';
import { SPOKEN_LANGUAGES, t2, t2In, v2Speaks } from '../i18n';
import { rich } from '../i18n/rich';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { Btn, C, Col, Grid, Icon, Logo, NOTE_FG, Note, Row, Txt, pageName } from '../ui';
import { useJobsAndPeople } from './interestParts';

/** The three promises of the welcome page (the same words as the film "How Laboura works"). */
const PROMISES: readonly { t: string; s: string }[] = [
  { t: 'Free to join and look around', s: 'You pay only when an interview is ready for you.' },
  { t: 'Checked before an interview', s: 'We check the worker\'s ID and the shop before they meet.' },
  { t: 'Your number stays private', s: 'We never show it to the other side.' },
];

/** While the lists of jobs and people are switched off there is nothing to look around in, so it is not promised. */
const FREE_TO_JOIN = 'Free to join';

/** Why the person is out, when it was not their own Log out. */
const SIGNED_OUT_WORDS = {
  expired: 'You were signed out. Log in again with your number and PIN.',
  deleted: 'We have your request to delete your account. Our team does this by hand.',
} as const;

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

  const first = PROMISES[0]!;
  // "I already have an account · Log in": the first half is the board's small line, the second its painted word.
  const [have, logIn] = t2('I already have an account · Log in').split(' · ');

  return (
    <View style={[styles.app, { paddingTop: insets.top, paddingBottom: insets.bottom }]} testID="live-s1-welcome">
      <FitScroll style={styles.fill} contentStyle={[styles.page, { paddingTop: 8 }]} grow testID="s1-body">
        {step === 'welcome' ? (
          <Pressable onPress={() => setStep('lang')} accessibilityRole="button" testID="s1-change-lang" style={styles.change}>
            <Txt v="link">{t2('Language: {language} · change', { language: name })}</Txt>
          </Pressable>
        ) : (
          <View style={styles.change} />
        )}
        <Row gap={14}>
          <Logo size={64} />
          <Text style={styles.brand}>Laboura</Text>
        </Row>
        {out ? (
          <Note tone="info" style={styles.out}>
            <Txt v="note" color={NOTE_FG.info} testID="s1-signed-out">
              {out}
            </Txt>
          </Note>
        ) : null}

        {step === 'lang' ? (
          <>
            <Text accessibilityRole="header" style={[pageName(t2In(current, 'Choose your language')), styles.h1, current === 'en' ? null : styles.h1Tall]}>
              {t2In(current, 'Choose your language')}
            </Text>
            <Txt muted style={styles.lead}>{t2In(current, 'You can change it later.')}</Txt>
            <Grid cols={2} gap={10}>
              {SPOKEN_LANGUAGES.map((l) => {
                const on = current === l.code;
                const fg = on ? C.white : C.navy;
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
                    <Text style={[styles.langName, { color: fg }]}>{l.name}</Text>
                    <Text style={[styles.langEn, { color: on ? C.onHero : C.grey }]}>{l.english}</Text>
                  </Pressable>
                );
              })}
            </Grid>
            <Text style={styles.saved} testID="s1-lang-note">
              {t2In(current, 'Your choice is saved on this phone.')}
            </Text>
          </>
        ) : (
          <>
            <Txt v="title" style={styles.sentence}>Laboura brings workers and businesses together, and stays with you till the interview.</Txt>
            <Col gap={12}>
              <Board onPress={() => nav.go('S2Login')} testID="s1-start">
                <Label>{looks ? first.t : FREE_TO_JOIN}</Label>
                <Word size={84} style={styles.word}>{t2('Get started')}</Word>
                <Txt w={600}>{first.s}</Txt>
              </Board>
              <Board tone="white" onPress={() => nav.go('S2Login', { mode: 'Returning user' })} testID="s1-login">
                {logIn ? <Label>{have ?? ''}</Label> : null}
                <Word tone="white" size={64} style={styles.word}>{logIn ?? t2('Log in')}</Word>
              </Board>
            </Col>
            <Pressable onPress={() => setFilm(true)} accessibilityRole="button" testID="s1-video" style={styles.video}>
              <Icon d="M8 5v14l11-7z" size={26} fill />
              <Col grow>
                <Txt v="lbl">How Laboura works · 30 sec</Txt>
                <Txt v="tiny" muted>{t2('In {language}', { language: FILM_WORDS[filmIn].name })}</Txt>
              </Col>
            </Pressable>
            <View style={styles.promises}>
              {PROMISES.slice(1).map((pr) => (
                <View key={pr.t} style={styles.promise}>
                  <Txt v="lbl">{pr.t}</Txt>
                  <Txt v="tiny" muted>{pr.s}</Txt>
                </View>
              ))}
            </View>
            <View style={styles.spacer} />
            <Pressable onPress={() => nav.go('X4Privacy')} accessibilityRole="link" testID="s1-privacy" style={styles.foot}>
              <Text style={styles.footT}>{rich('Read our <b>privacy policy</b> before you start.', undefined, C.navy)}</Text>
            </Pressable>
            {phone ? (
              <Pressable onPress={() => openUrl(callUrl(phone))} accessibilityRole="button" testID="s1-help" style={styles.foot}>
                <Text style={styles.footT}>{rich('Need help? Call <b>{phone}</b>', { phone }, C.navy)}</Text>
              </Pressable>
            ) : null}
          </>
        )}
      </FitScroll>
      {/* Always in sight, also on a small phone with big letters. */}
      {step === 'lang' ? (
        <View style={styles.bar}>
          <Btn label={t2In(current, 'Continue')} size="lg" onPress={keep} testID="s1-continue" />
        </View>
      ) : null}
      <HowItWorks visible={film} lang={filmIn} onClose={() => setFilm(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: C.white },
  fill: { flex: 1 },
  bar: { backgroundColor: C.white, borderTopWidth: 2, borderTopColor: C.navy, paddingVertical: 12, paddingHorizontal: 16 },
  page: { paddingHorizontal: 16, paddingBottom: 20 },
  change: { minHeight: 48, alignSelf: 'flex-end', justifyContent: 'center' },
  brand: { fontFamily: fonts.body700, fontSize: 38, lineHeight: 46, color: C.navy },
  out: { marginTop: 14 },
  spacer: { flex: 1, minHeight: 14 },

  h1: { color: C.navy, marginTop: 26 },
  h1Tall: { textTransform: 'none', letterSpacing: 0, fontSize: 32, lineHeight: 44 },
  lead: { marginTop: 2, marginBottom: 16 },
  lang: { minHeight: 68, borderRadius: 4, borderWidth: 2, borderColor: C.navy, backgroundColor: C.white, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 14 },
  langOn: { backgroundColor: C.navy },
  langName: { fontFamily: fonts.body700, fontSize: 19, lineHeight: 28 },
  langEn: { fontFamily: fonts.body500, fontSize: 14, lineHeight: 18 },
  saved: { fontFamily: fonts.body500, fontSize: 15, lineHeight: 22, color: C.grey, marginTop: 14 },

  sentence: { marginTop: 16, marginBottom: 14 },
  word: { marginTop: 4, marginBottom: 2 },
  video: { marginTop: 18, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderTopWidth: 2, borderColor: C.navy },
  promises: { borderTopWidth: 1.5, borderColor: C.line },
  promise: { paddingVertical: 10, gap: 2, borderBottomWidth: 1.5, borderColor: C.line },
  foot: { minHeight: 48, justifyContent: 'center' },
  footT: { fontFamily: fonts.body500, fontSize: 15.5, lineHeight: 22, color: C.grey },
});
