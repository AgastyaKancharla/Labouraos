import { StyleSheet, View } from 'react-native';
import { fonts, radius, tones, type Tone } from '@/theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

interface Props {
  label: string;
  tone?: Tone;
  /** Shows a small dot before the label (live status). */
  dot?: boolean;
  /** A small drawn icon before the label (e.g. a tick when done). */
  icon?: IconName;
  /** What a screen reader says, when the label alone does not tell the state. */
  accessibilityLabel?: string;
  testID?: string;
}

/** A status word in a flat box, as painted on a sign. Orange: it needs you. Green: done. Red: stopped. */
export function StatusChip({ label, tone = 'neutral', dot = false, icon, accessibilityLabel, testID }: Props) {
  const t = tones[tone];
  return (
    <View
      style={[styles.chip, { backgroundColor: t.bg }]}
      accessibilityRole="text"
      accessible={accessibilityLabel ? true : undefined}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      {dot ? <View style={[styles.dot, { backgroundColor: t.fg }]} /> : null}
      {icon ? <Icon name={icon} size={14} color={t.fg} /> : null}
      <Text style={[styles.text, { color: t.fg }]} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start', maxWidth: '100%' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { fontFamily: fonts.display700, fontSize: 15, lineHeight: 19, textTransform: 'uppercase', letterSpacing: 0.9, flexShrink: 1 },
});
