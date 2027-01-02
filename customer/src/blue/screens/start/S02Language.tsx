import { useEffect, useState } from 'react';
import { Animated, Easing, useWindowDimensions, View } from 'react-native';
import { LANGUAGES, type Language } from '@/i18n';
import { back, go, useParams } from '../../nav';
import { useLanguage } from '../../state/session';
import { C, G } from '../../theme';
import { Btn, Foot, Grid, Icon, Logo, Screen, Stack, Tap, Txt, useFit, useStill } from '../../ui';

/** The order of the design: the three languages of Bengaluru first. */
const ORDER: readonly Language[] = ['kn', 'hi', 'en', 'te', 'ta', 'ml'];
const HELLO: Record<Language, string> = { kn: 'ನಮಸ್ಕಾರ', hi: 'नमस्ते', en: 'Hello', te: 'నమస్కారం', ta: 'வணக்கம்', ml: 'നമസ്കാരം' };

const LETTERS = [
  { text: 'ಕ', left: -18, top: 52, size: 190, wait: 0 },
  { text: 'अ', left: 236, top: 30, size: 170, wait: 1200 },
  { text: 'అ', left: 262, top: 300, size: 150, wait: 2100 },
  { text: 'அ', left: -30, top: 392, size: 160, wait: 600 },
  { text: 'അ', left: 200, top: 620, size: 180, wait: 1700 },
  { text: 'A', left: -6, top: 640, size: 170, wait: 2600 },
] as const;

/** One big pale letter that drifts slowly behind the page. */
function Letter({ text, left, top, size, wait }: (typeof LETTERS)[number]) {
  const still = useStill();
  const { width } = useWindowDimensions();
  const move = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    if (still) return;
    const half = (toValue: number) => Animated.timing(move, { toValue, duration: 3000, easing: Easing.inOut(Easing.ease), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([half(-14), half(0)]));
    const timer = setTimeout(() => loop.start(), wait);
    return () => {
      clearTimeout(timer);
      loop.stop();
    };
  }, [move, still, wait]);
  return (
    <Animated.View style={{ position: 'absolute', left: (left * width) / 390, top, opacity: 0.3, transform: [{ translateY: move }] }}>
      <Txt raw exact maxFontSizeMultiplier={1} style={{ fontSize: size, lineHeight: size, fontWeight: '800', color: '#2A62D6' }}>
        {text}
      </Txt>
    </Animated.View>
  );
}

function Cards({ picked, pick }: { picked: Language; pick: (language: Language) => void }) {
  const fit = useFit();
  const height = [124, 112, 98, 88][fit];
  return (
    <Grid cols={2} style={{ alignSelf: 'stretch' }}>
      {ORDER.map((code) => {
        const on = code === picked;
        const ink = on ? C.white : C.navy;
        return (
          <Tap key={code} role="radio" on={on} onPress={() => pick(code)} testID={`lang-${code}`} style={{ height, borderRadius: 22, borderWidth: 2, borderColor: on ? C.royal : C.white, backgroundColor: on ? C.royal : 'rgba(255,255,255,.94)', alignItems: 'center', justifyContent: 'center', gap: 4, boxShadow: '0px 14px 28px -18px rgba(7,27,77,.55)' }}>
            {on ? (
              <View style={{ position: 'absolute', top: fit === 3 ? -7 : 10, right: fit === 3 ? -5 : 10, width: fit === 3 ? 22 : 26, height: fit === 3 ? 22 : 26, borderRadius: 13, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
                <Icon n="check" size={17} color={C.royal} />
              </View>
            ) : null}
            <Txt raw exact style={{ fontSize: 28, lineHeight: 1.3, fontWeight: '800', color: ink }}>
              {LANGUAGES.find((l) => l.code === code)?.name}
            </Txt>
            <Txt raw exact style={{ fontSize: 15, fontWeight: '600', color: ink, opacity: 0.75 }}>
              {HELLO[code]}
            </Txt>
          </Tap>
        );
      })}
    </Grid>
  );
}

function Head() {
  const fit = useFit();
  return (
    <>
      <Logo width={fit >= 2 ? 54 : 78} />
      <Stack gap={4} center>
        <Txt v="h1" center accessibilityRole="header" style={{ fontSize: 28, color: C.white }}>
          Choose your language
        </Txt>
        <Txt v="sub" center style={{ color: '#C9DBFF' }}>
          You can change it later
        </Txt>
      </Stack>
    </>
  );
}

/** S02: the whole app changes at the tap. Opened from Settings (`?from=settings`), Continue goes back there. */
export default function S02Language() {
  const { language, setLanguage } = useLanguage();
  const { from } = useParams();
  return (
    <Screen
      fit
      bg={G.lang}
      behind={LETTERS.map((letter) => (
        <Letter key={letter.text} {...letter} />
      ))}
      foot={
        <Foot clear>
          <Btn
            kind="white"
            label="Continue"
            testID="s02-continue"
            onPress={() => {
              // Not touched: English stays, and it counts as picked from now on.
              void setLanguage(language);
              if (from) back();
              else go('S04-Mobile');
            }}
          />
        </Foot>
      }
      style={{ alignItems: 'center', justifyContent: 'center', gap: 22, paddingTop: 64, paddingHorizontal: 20, paddingBottom: 24 }}
    >
      <Head />
      <Cards picked={language} pick={(code) => void setLanguage(code)} />
    </Screen>
  );
}
