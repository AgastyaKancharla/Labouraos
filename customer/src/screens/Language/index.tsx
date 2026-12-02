import { Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { AppHeader, Icon, Text } from '@/components';
import { LANGUAGES, useI18n, type Language } from '@/i18n';
import { routes } from '@/navigation/routes';
import { accents, colors, fonts, radius, shadow, type Accent } from '@/theme';

const wordmark = require('../../../assets/wordmark.png');
const WORDMARK_RATIO = 1200 / 183;

/** "Choose your language" in every language, so anyone can read it before picking. */
const TITLES = ['Choose your language', 'अपनी भाषा चुनें', 'ನಿಮ್ಮ ಭಾಷೆ ಆಯ್ಕೆಮಾಡಿ', 'మీ భాషను ఎంచుకోండి', 'உங்கள் மொழியைத் தேர்ந்தெடுக்கவும்', 'നിങ്ങളുടെ ഭാഷ തിരഞ്ഞെടുക്കുക'];

/** Each language card gets its own colour from the palette, and the first letter of its script. */
const CARD_LOOK: Record<Language, { accent: Accent; letter: string }> = {
  en: { accent: 'royal', letter: 'A' },
  hi: { accent: 'orange', letter: 'अ' },
  kn: { accent: 'gold', letter: 'ಅ' },
  te: { accent: 'cyan', letter: 'అ' },
  ta: { accent: 'good', letter: 'அ' },
  ml: { accent: 'red', letter: 'അ' },
};

/**
 * The first screen (Agastya, 1 Dec; redesigned 2 Dec): the person picks the app's language from
 * six cards; every screen then shows in it. A navy header with the LABOURA wordmark says "Choose
 * your language" in English and, below it, in each language. Opened again from Settings with
 * ?change=1.
 */
export default function LanguageScreen() {
  const { t, language, chosen, setLanguage } = useI18n();
  const { change } = useLocalSearchParams<{ change?: string }>();
  const changing = change === '1';
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cardWidth = Math.floor((Math.min(width, 520) - 40 - 12) / 2);

  const pick = async (code: Language) => {
    await setLanguage(code);
    if (changing && router.canGoBack()) router.back();
    else router.replace(routes.start);
  };

  return (
    <View style={styles.flex} testID="language-screen">
      {changing ? <AppHeader title={t('settings.language')} onBack={() => router.back()} /> : null}
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
        <View style={[styles.hero, { paddingTop: changing ? 18 : insets.top + 22 }]}>
          <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Svg width="100%" height="100%" viewBox="0 0 390 300" preserveAspectRatio="xMidYMid slice">
              <Circle cx={340} cy={40} r={110} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={1.5} />
              <Circle cx={340} cy={40} r={160} fill="none" stroke="rgba(255,255,255,0.045)" strokeWidth={1.5} />
              <Path d="M-20 300 Q195 230 410 300" fill="none" stroke={colors.goldRaw} strokeWidth={3} opacity={0.9} />
            </Svg>
          </View>
          {changing ? null : <Image source={wordmark} style={styles.wordmark} resizeMode="contain" accessibilityLabel="Laboura" />}
          <View style={styles.globe}>
            <Icon name="globe" size={22} color={colors.navy} />
          </View>
          <Text style={styles.mainTitle} accessibilityRole="header">
            {TITLES[0]}
          </Text>
          <View style={styles.others}>
            {TITLES.slice(1).map((title) => (
              <View key={title} style={styles.otherPill}>
                <Text style={styles.otherText}>{title}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.grid}>
          {LANGUAGES.map((l) => {
            const selected = chosen !== false && l.code === language;
            const look = CARD_LOOK[l.code];
            const a = accents[look.accent];
            return (
              <Pressable
                key={l.code}
                onPress={() => void pick(l.code)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${l.name} (${l.english})`}
                testID={`language-${l.code}`}
                style={({ pressed }) => [styles.card, { width: cardWidth }, selected && { borderColor: a.raw }, pressed && styles.pressed]}
              >
                <View style={[styles.letter, { backgroundColor: a.bg }]}>
                  <Text style={[styles.letterText, { color: a.fg }]}>{look.letter}</Text>
                </View>
                <Text style={styles.native} numberOfLines={1} adjustsFontSizeToFit>
                  {l.name}
                </Text>
                {/* English's own name is already English: no second line (a blank keeps the cards even). */}
                <Text style={styles.english}>{l.code === 'en' ? ' ' : l.english}</Text>
                {selected ? (
                  <View style={[styles.check, { backgroundColor: a.raw }]} testID={`language-${l.code}-selected`}>
                    <Icon name="check" size={14} color={a.on} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  hero: { backgroundColor: colors.navy, paddingHorizontal: 24, paddingBottom: 46, overflow: 'hidden', borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  wordmark: { width: 132, height: 132 / WORDMARK_RATIO, marginBottom: 26 },
  globe: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.goldRaw, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  mainTitle: { fontFamily: fonts.display800, fontSize: 30, lineHeight: 36, color: colors.white },
  others: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  otherPill: { borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 12, paddingVertical: 6 },
  otherText: { fontFamily: fonts.body500, fontSize: 13.5, color: colors.navSoft },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 20, marginTop: -24, justifyContent: 'center' },
  card: {
    minHeight: 148,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 4,
    ...shadow.card,
  },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.92 },
  letter: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  letterText: { fontFamily: fonts.display700, fontSize: 26, lineHeight: 34 },
  native: { fontFamily: fonts.display700, fontSize: 20, lineHeight: 30, color: colors.navy },
  english: { fontFamily: fonts.body500, fontSize: 13.5, color: colors.soft },
  check: { position: 'absolute', top: 12, right: 12, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
