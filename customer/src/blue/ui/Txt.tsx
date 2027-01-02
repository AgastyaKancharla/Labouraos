import { Fragment, useContext, type ReactNode } from 'react';
import { StyleSheet, Text, type StyleProp, type TextProps, type TextStyle } from 'react-native';
import { fontFor, WORDMARK_FONT, type Script } from '../fonts';
import { t } from '../i18n';
import { TYPE, type TypeName } from '../theme';
import { FontsContext, TextContext } from './context';

const SCRIPTS: readonly [Script, RegExp][] = [
  ['hi', /[\u0900-\u097F]/],
  ['ta', /[\u0B80-\u0BFF]/],
  ['te', /[\u0C00-\u0C7F]/],
  ['kn', /[\u0C80-\u0CFF]/],
  ['ml', /[\u0D00-\u0D7F]/],
];
/** Runs of one Indian script with the spaces and joiners inside them. */
const RUNS = /([\u0900-\u097F][\u0900-\u097F\u200C\u200D ]*|[\u0B80-\u0BFF][\u0B80-\u0BFF\u200C\u200D ]*|[\u0C00-\u0C7F][\u0C00-\u0C7F\u200C\u200D ]*|[\u0C80-\u0CFF][\u0C80-\u0CFF\u200C\u200D ]*|[\u0D00-\u0D7F][\u0D00-\u0D7F\u200C\u200D ]*)/;
const scriptOf = (text: string): Script => SCRIPTS.find(([, test]) => test.test(text))?.[0] ?? 'latin';

/** Indian words are wider and taller than English: big letters come down as in the design's own pages (proto/phone.css). */
export function sizeFor(script: Script, size: number): number {
  if (script === 'latin') return size;
  const long = script === 'ta' || script === 'ml';
  if (size >= 24) return Math.round(size * (long ? 0.76 : 0.86) * 2) / 2;
  if (size >= 18) return Math.round(size * (long ? 0.86 : 0.94) * 2) / 2;
  return long ? Math.max(11, Math.round(size * (size < 13 ? 0.88 : 0.92) * 2) / 2) : size;
}

type Weight = TextStyle['fontWeight'];

/** One piece of a sentence → Text in the right font, with "Laboura" in its own lettering. */
function pieces(text: string, size: number, weight: Weight, key: string): ReactNode {
  return text.split(/(Laboura)/).map((part, i) => {
    if (!part) return null;
    if (part === 'Laboura') {
      return (
        <Text key={`${key}${i}`} style={{ fontFamily: WORDMARK_FONT, fontSize: size * 0.94, letterSpacing: 0 }}>
          Laboura
        </Text>
      );
    }
    const runs = part.split(RUNS);
    if (runs.length === 1) return part;
    return (
      <Fragment key={`${key}${i}`}>
        {runs.map((run, j) => {
          const script = scriptOf(run);
          return script === 'latin' ? (
            run
          ) : (
            <Text key={j} style={{ fontFamily: fontFor(script, weight), letterSpacing: 0 }}>
              {run}
            </Text>
          );
        })}
      </Fragment>
    );
  });
}

export interface TxtProps extends Omit<TextProps, 'style' | 'numberOfLines'> {
  /** The kind of text; a Txt inside a Txt takes the one around it. Default `body`. */
  v?: TypeName;
  style?: StyleProp<TextStyle>;
  /** A name, typed words or the server's own message: never translated. */
  raw?: boolean;
  /** Keep the size and the height in every language (numbers, the names of the languages). */
  exact?: boolean;
  /** Cut after this many lines. */
  lines?: number;
  center?: boolean;
  children?: ReactNode;
}

/**
 * All text of the blue app. It translates plain words, picks the font for each script, gives Indian letters enough height and
 * draws "Laboura" in its own lettering. A part in bold: `<Txt>Read <b>this</b></Txt>` is written `<Txt>{'Read <b>this</b>'}</Txt>`.
 * `lineHeight` under 4 is a multiple of the size, as in the design.
 */
export function Txt({ v, style, raw = false, exact = false, lines, center, children, ...rest }: TxtProps) {
  useContext(FontsContext);
  const around = useContext(TextContext);
  const own = StyleSheet.flatten(style) ?? {};
  const merged: TextStyle = { ...(around && !v ? { color: around.color, fontSize: around.fontSize, fontWeight: around.fontWeight, lineHeight: around.lineHeight, letterSpacing: around.letterSpacing } : TYPE[v ?? 'body']), ...own };
  const say = (text: string) => {
    if (raw) return text;
    const words = text.trim();
    return words ? text.replace(words, () => t(words)) : text;
  };
  const list = (Array.isArray(children) ? (children as ReactNode[]) : [children]).map((child) => (typeof child === 'string' ? say(child) : typeof child === 'number' ? String(child) : child));
  const script = scriptOf(list.filter((x) => typeof x === 'string').join(''));
  const asked = typeof merged.fontSize === 'number' ? merged.fontSize : 16;
  const size = exact ? asked : sizeFor(script, asked);
  const wanted = typeof merged.lineHeight === 'number' ? merged.lineHeight : 1.45;
  const ratio = wanted < 4 ? wanted : wanted / asked;
  const lineHeight = Math.round(size * (script === 'latin' || exact ? ratio : Math.max(ratio, 1.42)) * 10) / 10;
  const { fontWeight, ...look } = merged;
  const weight = fontWeight ?? '500';

  const final: TextStyle = {
    ...look,
    fontFamily: fontFor('latin', weight),
    fontSize: size,
    lineHeight,
    ...(script === 'latin' ? null : { letterSpacing: 0 }),
    ...(center ? { textAlign: 'center' as const } : null),
    ...(around ? null : { flexShrink: look.flexShrink ?? 1 }),
  };
  const drawn = list.map((child, i) => {
    if (typeof child !== 'string') return child === null || child === undefined || typeof child === 'boolean' ? null : <Fragment key={i}>{child}</Fragment>;
    if (!child.includes('<b>')) return <Fragment key={i}>{pieces(child, size, weight, `${i}-`)}</Fragment>;
    return child.split(/(<b>.*?<\/b>)/).map((part, j) => {
      const bold = /^<b>(.*)<\/b>$/.exec(part)?.[1];
      return bold === undefined ? (
        <Fragment key={`${i}-${j}`}>{pieces(part, size, weight, `${i}-${j}-`)}</Fragment>
      ) : (
        <Text key={`${i}-${j}`} style={{ fontFamily: fontFor('latin', 800) }}>
          {pieces(bold, size, 800, `${i}-${j}-`)}
        </Text>
      );
    });
  });
  return (
    <TextContext.Provider value={{ ...merged, fontSize: asked, lineHeight: ratio }}>
      <Text maxFontSizeMultiplier={1.15} {...rest} numberOfLines={lines} style={final}>
        {drawn}
      </Text>
    </TextContext.Provider>
  );
}
