import { Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { AppHeader, Screen, Text } from '@/components';
import { LANGUAGES, useI18n, type Language } from '@/i18n';
import { routes } from '@/navigation/routes';
import { colors, radius } from '@/theme';

/** "Choose your language" in every language, so anyone can read it before picking. */
const TITLES = ['Choose your language', 'अपनी भाषा चुनें', 'ನಿಮ್ಮ ಭಾಷೆ ಆಯ್ಕೆಮಾಡಿ', 'మీ భాషను ఎంచుకోండి', 'உங்கள் மொழியைத் தேர்ந்தெடுக்கவும்', 'നിങ്ങളുടെ ഭാഷ തിരഞ്ഞെടുക്കുക'];

/**
 * The first screen (Agastya, 1 Dec): the person picks the app's language;
 * every screen then shows in it. Opened again from Settings with ?change=1.
 */
export default function LanguageScreen() {
  const { language, chosen, setLanguage } = useI18n();
  const { change } = useLocalSearchParams<{ change?: string }>();
  const changing = change === '1';

  const pick = async (code: Language) => {
    await setLanguage(code);
    if (changing && router.canGoBack()) router.back();
    else router.replace(routes.start);
  };

  return (
    <View style={styles.flex} testID="language-screen">
      {changing ? <AppHeader title={TITLES[0]} onBack={() => router.back()} /> : null}
      <Screen>
        <View style={styles.titles}>
          {TITLES.map((title, i) => (
            <Text key={title} variant={i === 0 ? 'h1' : 'body'} style={i === 0 ? styles.mainTitle : styles.subTitle}>
              {title}
            </Text>
          ))}
        </View>
        {LANGUAGES.map((l) => {
          const selected = chosen !== false && l.code === language;
          return (
            <Pressable
              key={l.code}
              onPress={() => void pick(l.code)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${l.name} (${l.english})`}
              testID={`language-${l.code}`}
              style={({ pressed }) => [styles.option, selected && styles.selected, pressed && styles.pressed]}
            >
              <Text variant="h2" style={styles.native}>
                {l.name}
              </Text>
              {l.code !== 'en' ? <Text variant="muted">{l.english}</Text> : null}
            </Pressable>
          );
        })}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  titles: { gap: 4, marginTop: 24, marginBottom: 8 },
  mainTitle: { color: colors.navy },
  subTitle: { color: colors.soft },
  option: {
    minHeight: 64,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: 20,
    paddingVertical: 14,
    justifyContent: 'center',
    gap: 2,
  },
  selected: { borderColor: colors.blue },
  pressed: { opacity: 0.85 },
  native: { color: colors.navy },
});
