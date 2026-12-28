import { Pressable, StyleSheet, Text, View } from 'react-native';
import { translate } from '@/i18n/translate';
import { colors, space } from '@/theme';
import { t2, v2Language } from '@/v2/i18n';

/**
 * Shown when a screen crashes while being drawn, instead of a blank or closed app. Built from plain parts only, so it
 * needs none of the providers that may have failed. The error itself is not shown or logged here.
 */
export function AppError({ retry, home, help }: { retry: () => void; /** Two ways out of the page that broke. */ home?: () => void; help?: () => void }) {
  return (
    <View style={styles.page} testID="app-error">
      <Text style={styles.text} accessibilityRole="alert">
        {translate(v2Language(), 'common.error')}
      </Text>
      <Pressable style={styles.button} onPress={retry} accessibilityRole="button" testID="app-error-retry">
        <Text style={styles.buttonText}>{t2('Try again')}</Text>
      </Pressable>
      {home ? (
        <Pressable style={styles.link} onPress={home} accessibilityRole="button" testID="app-error-home">
          <Text style={styles.linkText}>{t2('Back to home')}</Text>
        </Pressable>
      ) : null}
      {help ? (
        <Pressable style={styles.link} onPress={help} accessibilityRole="button" testID="app-error-help">
          <Text style={styles.linkText}>{t2('Open Help')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl, backgroundColor: colors.bg },
  text: { fontSize: 18, textAlign: 'center', color: '#10233F' },
  button: { minHeight: 52, minWidth: 180, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#0055C0', paddingHorizontal: space.xl },
  link: { minHeight: 48, justifyContent: 'center' },
  linkText: { fontSize: 17, fontWeight: '700', color: '#0055C0' },
  buttonText: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
});
