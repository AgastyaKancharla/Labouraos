import { StyleSheet, type TextProps, type TextStyle } from 'react-native';
import { Text as RNText } from '@/v2/words';
import { colors, fonts, fontSize } from '@/theme';

export type TextVariant = 'h1' | 'h2' | 'body' | 'bodyStrong' | 'small' | 'muted' | 'label' | 'stat' | 'tiny';

interface Props extends TextProps {
  variant?: TextVariant;
  color?: string;
  align?: TextStyle['textAlign'];
}

/**
 * The text of the older shared pieces, in the app's own letters: a painted page name (`h1`), a section head (`h2`),
 * body, helper words (`muted`, `tiny`, never under 14), a painted label (`label`) and numbers (`stat`).
 */
export function Text({ variant = 'body', color, align, style, ...rest }: Props) {
  return (
    <RNText
      {...rest}
      style={[styles[variant], color ? { color } : null, align ? { textAlign: align } : null, style]}
    />
  );
}

const styles = StyleSheet.create({
  // A page's name is painted: the narrow, very bold letters.
  h1: { fontFamily: fonts.display800, fontSize: fontSize.h1, color: colors.navy, lineHeight: 34 },
  h2: { fontFamily: fonts.body700, fontSize: fontSize.h2, color: colors.navy, lineHeight: 23 },
  body: { fontFamily: fonts.body500, fontSize: fontSize.body, color: colors.ink, lineHeight: 22 },
  bodyStrong: { fontFamily: fonts.body700, fontSize: fontSize.body, color: colors.ink, lineHeight: 22 },
  small: { fontFamily: fonts.body500, fontSize: fontSize.small, color: colors.ink, lineHeight: 20 },
  muted: { fontFamily: fonts.body500, fontSize: fontSize.small, color: colors.soft, lineHeight: 20 },
  label: { fontFamily: fonts.display700, fontSize: fontSize.label, lineHeight: 20, color: colors.navy, textTransform: 'uppercase', letterSpacing: 0.9 },
  stat: { fontFamily: fonts.display700, fontSize: fontSize.stat, color: colors.ink, fontVariant: ['tabular-nums'] },
  tiny: { fontFamily: fonts.body500, fontSize: fontSize.tiny, color: colors.soft, lineHeight: 18 },
});
