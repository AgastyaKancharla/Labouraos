import { forwardRef, useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';
import { colors, fonts, fontSize, radius, touch } from '@/theme';
import { Text } from './Text';

interface Props extends TextInputProps {
  label: string;
  error?: string | null;
  hint?: string;
  /** Shows the red * like the other form fields (5 Dec: required names had none). */
  required?: boolean;
}

/** A bold label above a box with a navy line. In use: a blue line. Wrong or missing: red. */
export const TextField = forwardRef<TextInputInstance, Props>(function TextField({ label, error, hint, required, style, onFocus, onBlur, ...rest }, ref) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text variant="small" style={styles.label} nativeID={rest.nativeID ? `${rest.nativeID}-label` : undefined}>
        {label}
        {required ? <Text style={styles.req}> *</Text> : null}
      </Text>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor={colors.faint}
        style={[styles.input, focused && styles.inputFocus, error ? styles.inputError : null, style]}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        {...rest}
      />
      {error ? (
        <Text variant="small" color={colors.tomato} accessibilityRole="alert">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="muted">{hint}</Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontFamily: fonts.body700, color: colors.navy, fontSize: 16, lineHeight: 21 },
  req: { color: colors.tomato },
  input: {
    minHeight: Math.max(touch.min, 54),
    borderWidth: 2,
    borderColor: colors.navy,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontFamily: fonts.body600,
    fontSize: fontSize.input,
  },
  inputFocus: { borderColor: colors.blue, borderWidth: 3, paddingHorizontal: 13 },
  inputError: { borderColor: colors.tomato, borderWidth: 2.5, backgroundColor: colors.tomato100 },
});
