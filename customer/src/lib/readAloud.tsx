import { useEffect, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import * as Speech from 'expo-speech';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { useI18n, type Language } from '@/i18n';
import { secureStorage } from '@/lib/storage';
import { colors, fonts, radius, touch } from '@/theme';

/**
 * App v3 (6 Dec 2026): a speaker button that reads a card aloud in the app's
 * language, with the phone's own voice (nothing to pay, nothing sent
 * anywhere). People who read little hear their next step, offer and
 * interview. Me → Settings turns it off.
 */
export const READ_ALOUD_KEY = 'laboura.readAloud';
const VOICE: Record<Language, string> = { en: 'en-IN', hi: 'hi-IN', kn: 'kn-IN', te: 'te-IN', ta: 'ta-IN', ml: 'ml-IN' };

let enabledCache: boolean | null = null;
const listeners = new Set<(on: boolean) => void>();

export function useReadAloudSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(enabledCache ?? true);
  useEffect(() => {
    listeners.add(setOn);
    if (enabledCache === null) {
      void secureStorage.getItem(READ_ALOUD_KEY).then((v) => {
        enabledCache = v !== 'off';
        listeners.forEach((l) => l(enabledCache as boolean));
      });
    }
    return () => {
      listeners.delete(setOn);
    };
  }, []);
  const set = (next: boolean) => {
    enabledCache = next;
    listeners.forEach((l) => l(next));
    void secureStorage.setItem(READ_ALOUD_KEY, next ? 'on' : 'off');
    if (!next) void Speech.stop();
  };
  return [on, set];
}

export function ReadAloudButton({ text, testID }: { text: string; testID?: string }) {
  const { t, language } = useI18n();
  const [on] = useReadAloudSetting();
  if (!on || !text.trim()) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('readAloud.button')}
      onPress={() => {
        void Speech.stop();
        Speech.speak(text, { language: VOICE[language] ?? 'en-IN', rate: 0.9 });
      }}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      hitSlop={6}
      testID={testID}
    >
      <Icon name="speaker" size={20} color={colors.blue} />
      <Text style={styles.label}>{t('readAloud.button')}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: touch.min,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.blue100,
  },
  label: { fontFamily: fonts.body600, fontSize: 14, color: colors.blue },
  pressed: { opacity: 0.7 },
});
