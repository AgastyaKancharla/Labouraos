import { createContext, useContext, type ComponentProps } from 'react';
import { Platform, Text as NativeText } from 'react-native';

const Inside = createContext(false);

/** A hair wide, and allowed to hang over the end of a line. */
export const HAIR = '\u200A';

/**
 * The Text of the app. On Android a box that is exactly as wide as its words can come out a fraction of a pixel narrower
 * when it is laid out again; the last word then went to a second line that nobody sees ("Your" for "Your staff", phone test
 * of 27 Dec 2026). The hair space at the end is what falls over the edge instead.
 */
export function Text({ children, ...rest }: ComponentProps<typeof NativeText>) {
  const inside = useContext(Inside);
  if (Platform.OS !== 'android' || inside) return <NativeText {...rest}>{children}</NativeText>;
  return (
    <Inside.Provider value>
      <NativeText {...rest}>
        {children}
        {HAIR}
      </NativeText>
    </Inside.Provider>
  );
}
