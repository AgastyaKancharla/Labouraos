import type { ReactNode } from 'react';
import { Pressable, type Insets, type StyleProp, type ViewStyle } from 'react-native';
import { t } from '../i18n';
import { go, type Params, type ScreenName } from '../nav';

export interface Press {
  /** Opens this screen. */
  to?: ScreenName;
  params?: Params;
  /** Or does this. */
  onPress?: () => void;
}

interface TapProps extends Press {
  style?: StyleProp<ViewStyle>;
  /** For a screen reader, in English: needed when there is only an icon inside. */
  label?: string;
  role?: 'button' | 'link' | 'radio' | 'checkbox' | 'switch' | 'tab';
  on?: boolean;
  disabled?: boolean;
  hitSlop?: number | Insets;
  testID?: string;
  children?: ReactNode;
}

/** Anything that can be tapped: it gets a little smaller under the finger. Give it 48 points, or a hitSlop. */
export function Tap({ to, params, onPress, style, label, role = 'button', on, disabled = false, hitSlop, testID, children }: TapProps) {
  const state = on === undefined ? { disabled } : role === 'radio' || role === 'checkbox' || role === 'switch' ? { checked: on, disabled } : { selected: on, disabled };
  return (
    <Pressable
      onPress={() => {
        onPress?.();
        if (to) go(to, params);
      }}
      disabled={disabled}
      accessibilityRole={role}
      accessibilityLabel={label ? t(label) : undefined}
      accessibilityState={state}
      hitSlop={hitSlop}
      testID={testID}
      style={({ pressed }) => [style, pressed ? { opacity: 0.85, transform: [{ scale: 0.97 }] } : null]}
    >
      {children}
    </Pressable>
  );
}
