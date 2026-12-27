import { Children, createContext, useContext, type ComponentProps, type ReactNode } from 'react';
import { Platform, Text as NativeText } from 'react-native';

const Inside = createContext(false);

/** A hair wide, and allowed to hang over the end of a line. */
export const HAIR = '\u200A';

/** The name of the company, wherever it stands in a sentence; never inside an address (hello@laboura.com, laboura.in). */
const NAME = /(Laboura|LABOURA)(?![\w@])/;

/** The name in the logo's own lettering, in every sentence, button and heading (owner, 28 Dec 2026). The letters stay text. */
function named(children: ReactNode): ReactNode {
  if (typeof children === 'string') {
    if (!NAME.test(children)) return children;
    return children.split(NAME).map((part, i) => (i % 2 === 1 ? <NativeText key={i} style={NAME_STYLE}>{part}</NativeText> : part));
  }
  if (!Array.isArray(children)) return children;
  return Children.map(children, (child) => (typeof child === 'string' ? named(child) : child));
}

const NAME_STYLE = { fontFamily: 'LabouraName', fontWeight: 'normal' } as const;

/**
 * The Text of the app. On Android a box that is exactly as wide as its words can come out a fraction of a pixel narrower
 * when it is laid out again; the last word then went to a second line that nobody sees ("Your" for "Your staff", phone test
 * of 27 Dec 2026). The hair space at the end is what falls over the edge instead.
 */
export function Text({ children, ...rest }: ComponentProps<typeof NativeText>) {
  const inside = useContext(Inside);
  if (Platform.OS !== 'android' || inside) return <NativeText {...rest}>{named(children)}</NativeText>;
  return (
    <Inside.Provider value>
      <NativeText {...rest}>
        {named(children)}
        {HAIR}
      </NativeText>
    </Inside.Provider>
  );
}
