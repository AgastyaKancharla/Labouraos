import { StyleSheet, View, type ViewProps } from 'react-native';
import { colors, radius, type Accent } from '@/theme';
import { Text } from './Text';

interface Props extends ViewProps {
  /** Small upper-case heading (`.lbl`), e.g. "Today", "Alerts". */
  title?: string;
  compact?: boolean;
  /** Kept for the older callers; the app's look has no coloured bar on a card. */
  accent?: Accent;
  /** Kept for the older callers; the app's look has no emoji. */
  emoji?: string;
}

/** One framed thing: white, a navy line, corners 5, no shadow. Its head is a painted label. */
export function Card({ title, compact, accent: _accent, emoji: _emoji, style, children, ...rest }: Props) {
  return (
    <View style={[styles.card, compact && styles.compact, style]} {...rest}>
      {title ? (
        <Text variant="label" style={styles.titleText} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 2, borderColor: colors.navy, padding: 14 },
  compact: { paddingVertical: 12, paddingHorizontal: 12 },
  titleText: { marginBottom: 6 },
});
