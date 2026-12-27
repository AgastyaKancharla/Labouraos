import { Pressable, StyleSheet, Text, View } from 'react-native';
import { translate } from '@/i18n/translate';
import { colors, space } from '@/theme';
import { t2, v2Language } from '@/v2/i18n';

/**
 * Shown when a screen crashes while being drawn, instead of a blank or closed app. Built from plain parts only, so it
 * needs none of the providers that may have failed. The error itself is not shown or logged here.
 */
export function AppError({ retry }: { retry: () => void }) {
  return (
    <View style={styles.page} testID="app-error">
      <Text style={styles.text} accessibilityRole="alert">
        {translate(v2Language(), 'common.error')}
      </Text>
      <Pressable style={styles.button} onPress={retry} accessibilityRole="button" testID="app-error-retry">
        <Text style={styles.buttonText}>{t2('Try again')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl, backgroundColor: colors.bg },
  text: { fontSize: 18, textAlign: 'center', color: '#032267' },
  button: { minHeight: 52, minWidth: 180, alignItems: 'center', justifyContent: 'center', borderRadius: 4, borderWidth: 2, borderColor: '#032267', backgroundColor: '#F5C718', paddingHorizontal: space.xl },
  buttonText: { fontSize: 18, fontWeight: '700', color: '#032267' },
});
