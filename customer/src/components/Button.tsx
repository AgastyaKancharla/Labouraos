import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { colors, fonts, touch } from '@/theme';
import { Icon } from './Icon';
import { Text } from './Text';

export type ButtonVariant = 'primary' | 'secondary' | 'navy' | 'success' | 'danger' | 'light';

interface Props extends Omit<PressableProps, 'style' | 'children'> {
  label: string;
  variant?: ButtonVariant;
  loading?: boolean;
  fullWidth?: boolean;
  icon?: React.ReactNode;
  /** Version 2: a round arrow at the right end — for the one main action on a screen. */
  arrow?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * The older pieces' button in the app's look: `primary` (and `success`) is the ONE gold button of a page, with navy
 * words; `secondary` and `light` are white with a navy line; `navy` is a chosen answer (navy, white words); `danger` is
 * white with a red line. 54 high, corners 4, flat. One that cannot be pressed is pale grey.
 */
export function Button({ label, variant = 'primary', loading = false, fullWidth = false, disabled, icon, arrow = false, style, ...rest }: Props) {
  const v = variants[variant];
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!isDisabled, busy: loading }}
      accessibilityLabel={label}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.base,
        v.container,
        fullWidth && styles.full,
        pressed && !isDisabled && v.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'navy' ? colors.white : colors.navy} />
      ) : (
        <View style={[styles.row, arrow && styles.rowArrow]}>
          {icon}
          <Text style={[styles.text, v.text, isDisabled && styles.textDisabled, arrow && styles.textArrow]}>
            {label}
          </Text>
          {arrow ? <Icon name="chevron-right" size={20} color={isDisabled ? colors.soft : v.text.color} /> : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: Math.max(touch.min, 54),
    borderRadius: 4,
    paddingHorizontal: 16,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.navy,
  },
  full: { alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowArrow: { alignSelf: 'stretch', justifyContent: 'space-between' },
  text: { fontFamily: fonts.body700, fontSize: 18, lineHeight: 24, textAlign: 'center', flexShrink: 1 },
  textArrow: { flex: 1, textAlign: 'left' },
  disabled: { backgroundColor: colors.unlit, borderColor: colors.unlit },
  textDisabled: { color: colors.soft },
});

const down = { transform: [{ translateY: 2 }] };
const gold = StyleSheet.create({
  container: { backgroundColor: colors.gold },
  pressed: { backgroundColor: colors.goldPressed, ...down },
  text: { color: colors.navy },
});
const line = StyleSheet.create({
  container: { backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.blue100, ...down },
  text: { color: colors.navy },
});

const variants = {
  primary: gold,
  success: gold,
  secondary: line,
  // A chosen answer among a few: navy with white words.
  navy: StyleSheet.create({
    container: { backgroundColor: colors.navy },
    pressed: { backgroundColor: colors.navy, ...down },
    text: { color: colors.white },
  }),
  light: line,
  danger: StyleSheet.create({
    container: { backgroundColor: colors.surface, borderColor: colors.tomato },
    pressed: { backgroundColor: colors.tomato100, ...down },
    text: { color: colors.tomato },
  }),
};
