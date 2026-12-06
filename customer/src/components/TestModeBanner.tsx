import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { onTestModeBanner } from '@/api/testMode';
import { useOptionalI18n } from '@/i18n';
import { colors, radius } from '@/theme';
import { Text } from './Text';

/**
 * The amber "Test mode code: 123456" strip shown over every screen after a
 * "Send OTP" while the server is in OTP test mode (pretend vendors). Tap ×
 * to close. Never appears on a live system: the server does not send it.
 */
/** How long the test-mode code strip stays before closing itself. */
export const TEST_BANNER_SECONDS = 45;

export function TestModeBanner() {
  const [banner, setBanner] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  // App v3: in the person's language (English when drawn outside the language provider).
  const i18n = useOptionalI18n();
  const note = i18n ? i18n.t('testMode.note') : 'Test mode: nothing is sent, so the code is shown here.';
  const close = i18n ? i18n.t('common.close') : 'Close';
  useEffect(() => onTestModeBanner(setBanner), []);
  // 2 Dec (click-through test): the strip covered the header's language, bell and menu buttons until
  // closed. It now closes itself after TEST_BANNER_SECONDS, long enough to read the code.
  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), TEST_BANNER_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [banner]);
  if (!banner) return null;
  return (
    <View style={[styles.wrap, { top: insets.top + 8 }]} pointerEvents="box-none">
      <View style={styles.box} testID="test-mode-banner" accessibilityRole="alert">
        <View style={styles.text}>
          <Text variant="bodyStrong">{banner}</Text>
          <Text variant="small">{note}</Text>
        </View>
        <Pressable onPress={() => setBanner(null)} accessibilityRole="button" accessibilityLabel={close} hitSlop={12}>
          <Text variant="bodyStrong">×</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 50, alignItems: 'center' },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    maxWidth: 480,
    width: '100%',
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: colors.amber100,
    borderColor: colors.amberBorder,
  },
  text: { flex: 1, gap: 2 },
});
