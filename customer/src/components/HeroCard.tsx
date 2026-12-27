import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, fonts, radius } from '@/theme';
import { Text } from './Text';

interface Props {
  /** Small line above the title, e.g. "Job seeker · JS-1234". */
  eyebrow?: string;
  title: string;
  /** Kept for the older callers; the app's look has no emoji. */
  emoji?: string;
  children?: ReactNode;
  testID?: string;
}

/**
 * The Command Center `.hero` card: royal → navy gradient, white text and a
 * deep navy shadow. Version 2: 24 px corners, a soft ring and the gold
 * swoosh arc in the corner (decoration). Only white and `navSoft` text is
 * used on it.
 */
export function HeroCard({ eyebrow, title, children, testID }: Props) {
  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.titles}>
        {eyebrow ? (
          <Text style={styles.eyebrow} numberOfLines={2}>
            {eyebrow}
          </Text>
        ) : null}
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
      </View>
      {children ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

export const heroText = StyleSheet.create({
  label: { fontFamily: fonts.display700, fontSize: 15, letterSpacing: 0.9, textTransform: 'uppercase', color: colors.white },
  big: { fontFamily: fonts.display700, fontSize: 28, lineHeight: 32, color: colors.white },
  body: { fontFamily: fonts.body500, fontSize: 16, lineHeight: 22, color: colors.white },
  soft: { fontFamily: fonts.body500, fontSize: 15, lineHeight: 20, color: colors.navSoft },
});

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, backgroundColor: colors.navy, paddingHorizontal: 18, paddingVertical: 16, gap: 12 },
  titles: { gap: 2 },
  eyebrow: { fontFamily: fonts.body600, fontSize: 15, lineHeight: 20, color: colors.navSoft },
  title: { fontFamily: fonts.display800, fontSize: 30, lineHeight: 34, color: colors.white },
  body: { gap: 8 },
});
