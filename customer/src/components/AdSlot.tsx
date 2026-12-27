import { StyleSheet, View } from 'react-native';
import { apiMode } from '@/api/config';
import { useI18n } from '@/i18n';
import { colors, fonts, radius } from '@/theme';
import { Text } from './Text';

/**
 * Version 2: where partner ads will go (a 3:1 banner, always marked
 * "Sponsored", never above what the person came to do). There are no ads
 * yet, so the live app shows nothing here; the test app shows the empty
 * space so the layout can be judged.
 */
export function AdSlot({ testID }: { testID?: string }) {
  const { t } = useI18n();
  if (apiMode() !== 'mock') return null;
  return (
    <View style={styles.ad} testID={testID} accessibilityLabel={`${t('ad.sponsored')}. ${t('ad.placeholderTitle')}`}>
      <View style={styles.text}>
        <Text style={styles.title}>{t('ad.placeholderTitle')}</Text>
        <Text style={styles.body}>{t('ad.placeholderBody')}</Text>
      </View>
      <View style={styles.tag}>
        <Text style={styles.tagText}>{t('ad.sponsored')}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ad: { minHeight: 110, borderRadius: radius.card, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.soft, backgroundColor: colors.surface, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 14 },
  text: { gap: 4, paddingRight: 90 },
  title: { fontFamily: fonts.body700, fontSize: 18, lineHeight: 23, color: colors.navy },
  body: { fontFamily: fonts.body500, fontSize: 15, lineHeight: 20, color: colors.soft },
  tag: { position: 'absolute', top: 10, right: 10, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm, backgroundColor: colors.unlit, justifyContent: 'center' },
  tagText: { fontFamily: fonts.body600, fontSize: 14, color: colors.soft },
});
