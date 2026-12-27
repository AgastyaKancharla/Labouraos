/**
 * The building blocks of the remade app (design "Laboura app redesign prototype", 25 Dec 2026).
 * Each block is one class of the design's own style sheet, so a screen is copied block for block:
 * `.card` is <Card>, `.pill p-green` is <Pill tone="green">, `.btn line sm` is <Btn variant="line" size="sm">.
 * Screens use these and never raw colours or font names.
 */
import { Children, isValidElement, useContext, useState, type ReactNode, type ComponentRef, type Ref } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { fonts } from '@/theme';
import { isV2Connected } from './connected';
import { Tight, useKeyboardRoom } from './keyboard';
import { FitScroll, useShowWhen, type Marked } from './fit';
import { t2, tallScript, trText } from './i18n';
import { strongParts } from './i18n/emphasis';
import { ContactDot } from './live/ContactDot';
import { useNav, type V2Params, type V2Route } from './nav';

export type { Marked } from './fit';

const logoMark = require('../../assets/logo-mark.png');

/** The design's colours, one job each (see the top of its style sheet). */
export const C = {
  navy: '#032B73',
  blue: '#0055C0',
  blueDark: '#003593',
  blue100: '#E3EDFB',
  blueLine: '#B9CAE8',
  green: '#15805A',
  greenText: '#146B4B',
  green100: '#E1F5EC',
  greenLine: '#BFE6D3',
  amber100: '#FFF4CC',
  amberLine: '#F0DE95',
  amberText: '#5C4204',
  orange: '#FB6800',
  orange100: '#FFE7D6',
  orangeText: '#9A3F0D',
  red: '#B3202A',
  redText: '#A61D25',
  red100: '#FAE2E1',
  redLine: '#F1C3C5',
  badge: '#E02400',
  grey: '#5A6785',
  greyDark: '#3B4A6B',
  grey100: '#EDF1F8',
  line: '#DCE4F3',
  lineSoft: '#E9EEF8',
  inputLine: '#C9D6EE',
  page: '#EEF3FC',
  soft: '#F4F8FE',
  white: '#FFFFFF',
  gold: '#FCCE00',
  cyan: '#02D0F8',
  onHero: '#D6E6FF',
  onHeader: '#CFE4FF',
  scrim: 'rgba(8,22,58,0.6)',
} as const;

export type Tone = 'blue' | 'green' | 'amber' | 'red' | 'grey' | 'orange' | 'white';

const TONE_BG: Record<Tone, string> = {
  blue: C.blue100,
  green: C.green100,
  amber: C.amber100,
  red: C.red100,
  grey: C.grey100,
  orange: C.orange100,
  white: 'rgba(255,255,255,0.2)',
};
const TONE_FG: Record<Tone, string> = {
  blue: C.blue,
  green: C.greenText,
  amber: C.amberText,
  red: C.redText,
  grey: C.greyDark,
  orange: C.orangeText,
  white: C.white,
};

/**
 * For a button that is drawn but cannot work yet, because it needs Laboura's server, the camera or
 * another app: `onPress={soon}` says so plainly, so no button is ever dead.
 */
export function soon(): void {
  if (isV2Connected()) Alert.alert(t2('Not in the app'), t2('This cannot be done in the app. Nothing was sent. Open Help to talk to Laboura.'));
  else Alert.alert('Not in this sample yet', 'This button will work once the app is connected to Laboura.');
}

// ------------------------------------------------------------------ icons

/** Line-icon paths (24 x 24, stroke) used on many screens. Any other path from the design works in <Icon d="…" />. */
export const ic = {
  back: 'M15 5l-7 7 7 7',
  chev: 'M9 5l7 7-7 7',
  check: 'M5 12l5 5 9-10',
  x: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  pin: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3',
  chat: 'M4 4h16v12H8l-4 4z',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c1-4 4-6 8-6s7 2 8 6',
  users: 'M9 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM2 20c.8-3.3 3.4-5 7-5s6.200 1.700 7 5M16 5.500a3 3 0 0 1 0 6M18.500 15.500c1.900.700 3.100 2.200 3.500 4.500',
  lock: 'M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3',
  cal: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5',
  clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  rupee: 'M7 5h10M7 9h10M7 5c5 0 6 8 0 8l7 7',
  shield: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 12l2 2 4-4',
  warn: 'M12 9v4M12 17h.01M10.3 3.900L2 18a2 2 0 0 0 1.700 3h16.600a2 2 0 0 0 1.700-3L13.700 3.900a2 2 0 0 0-3.400 0z',
  star: 'M12 3l2.700 5.600 6.100.800-4.500 4.300 1.100 6.100L12 16.900 6.600 19.800l1.100-6.100L3.200 9.400l6.100-.800z',
  briefcase: 'M4 8h16v12H4zM9 8V5h6v3',
  doc: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6',
  camera: 'M4 8h3l2-3h6l2 3h3v12H4zM12 17a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v6h14v-6',
  speaker: 'M11 5L6 9H3v6h3l5 4zM15.500 8.500a5 5 0 0 1 0 7',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  pause: 'M9 5v14M15 5v14',
  menu: 'M4 6h16M4 12h16M4 18h16',
} as const;

interface IconProps {
  /** A path from `ic`, or any path copied from the design (24 x 24). */
  d: string;
  size?: number;
  color?: string;
  /** Stroke width; the design uses 2 to 2.6. */
  sw?: number;
  /** Filled shape instead of a line. */
  fill?: boolean;
}

export function Icon({ d, size = 20, color = C.navy, sw = 2.2, fill = false }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      <Path
        d={d}
        stroke={fill ? 'none' : color}
        strokeWidth={sw}
        fill={fill ? color : 'none'}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** The Laboura mark (white rounded square with the logo). */
export function Logo({ size = 40 }: { size?: number }) {
  return (
    <Image
      source={logoMark}
      accessibilityLabel="Laboura"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.3), borderWidth: 2, borderColor: C.white, backgroundColor: C.white }}
    />
  );
}

// ------------------------------------------------------------------ text

export type TxtVariant = 'body' | 'small' | 'tiny' | 'cap' | 'lbl' | 'note' | 'h2' | 'title' | 'big' | 'link' | 'money' | 'sheetT' | 'hs' | 'kicker';

const TXT: Record<TxtVariant, TextStyle> = {
  body: { fontFamily: fonts.body400, fontSize: 15, lineHeight: 21, color: C.navy },
  small: { fontFamily: fonts.body400, fontSize: 15, lineHeight: 21, color: C.navy },
  tiny: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 20, color: C.navy },
  cap: { fontFamily: fonts.body400, fontSize: 12.5, lineHeight: 17, color: C.navy },
  lbl: { fontFamily: fonts.body600, fontSize: 15, lineHeight: 21, color: C.navy },
  note: { fontFamily: fonts.body400, fontSize: 15, lineHeight: 22, color: C.grey },
  h2: { fontFamily: fonts.display700, fontSize: 17, lineHeight: 22, color: C.navy },
  title: { fontFamily: fonts.display700, fontSize: 19, lineHeight: 25, color: C.navy },
  big: { fontFamily: fonts.display800, fontSize: 22, lineHeight: 28, color: C.navy },
  link: { fontFamily: fonts.body700, fontSize: 15, lineHeight: 21, color: C.blue },
  money: { fontFamily: fonts.display800, fontSize: 16, lineHeight: 22, color: C.navy },
  sheetT: { fontFamily: fonts.display800, fontSize: 20, lineHeight: 25, color: C.navy },
  hs: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 21, color: C.onHero },
  kicker: { fontFamily: fonts.body600, fontSize: 15, lineHeight: 20, color: C.onHeader },
};

const WEIGHT = { 400: fonts.body400, 500: fonts.body500, 600: fonts.body600, 700: fonts.body700 } as const;

interface TxtProps {
  /** The design's text class: `.small`, `.tiny`, `.h2`, `.title`, `.big`, `.note`, `.lbl`, `.link`, `.money`… */
  v?: TxtVariant;
  /** `.muted`: the grey secondary colour. */
  muted?: boolean;
  /** `.center`. */
  center?: boolean;
  color?: string;
  /** Body-font weight (bold text inside a sentence: use <B>). */
  w?: 400 | 500 | 600 | 700;
  /** Font size, when the design sets one in place. */
  size?: number;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  /** One line, made smaller when it does not fit: an email address must not break in two. */
  fit?: boolean;
  onPress?: () => void;
  testID?: string;
  children?: ReactNode;
}

/** Hindi and Kannada letters are taller than English ones: more room between the lines, so nothing is cut off. */
export function tall(lineHeight: number): TextStyle | null {
  return tallScript() ? { lineHeight: Math.round(lineHeight * 1.18) } : null;
}

/** The words of a <Txt> in the app's language, the few that matter most bold: navy on a page, white on the blue top. */
function weighted(children: ReactNode, muted: boolean | undefined, color: string | undefined): ReactNode {
  const cut = typeof children === 'string' ? strongParts(children, t2(children)) : null;
  if (!cut) return trText(children);
  const ink = color === C.onHeader || color === C.onHero ? C.white : muted ? C.navy : undefined;
  return [cut[0], <Text key="strong" style={[{ fontFamily: fonts.body700 }, ink ? { color: ink } : null]}>{cut[1]}</Text>, cut[2]];
}

export function Txt({ v = 'body', muted, center, color, w, size, style, numberOfLines, fit, onPress, testID, children }: TxtProps) {
  return (
    <Text
      testID={testID}
      numberOfLines={fit ? 1 : numberOfLines}
      adjustsFontSizeToFit={fit}
      minimumFontScale={fit ? 0.75 : undefined}
      onPress={onPress}
      accessibilityRole={onPress ? 'link' : undefined}
      style={[
        TXT[v],
        tall(TXT[v].lineHeight ?? 21),
        muted ? { color: C.grey } : null,
        center ? { textAlign: 'center' } : null,
        w ? { fontFamily: WEIGHT[w] } : null,
        size ? { fontSize: size, lineHeight: Math.round(size * 1.35), ...tall(size * 1.35) } : null,
        color ? { color } : null,
        style,
      ]}
    >
      {weighted(children, muted || v === 'note', v === 'hs' ? C.onHero : color)}
    </Text>
  );
}

/** Bold words inside a sentence (`<b>` in the design). Keeps the colour and size of the text around it. */
export function B({ children, color }: { children?: ReactNode; color?: string }) {
  return <Text style={[{ fontFamily: fonts.body700 }, color ? { color } : null]}>{trText(children)}</Text>;
}

// ------------------------------------------------------------------ layout

interface BoxProps {
  gap?: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

/** `.row`: side by side, centred, gap 10. */
export function Row({ gap = 10, align = 'center', wrap, style, children }: BoxProps & { align?: ViewStyle['alignItems']; wrap?: boolean }) {
  return <View style={[{ flexDirection: 'row', alignItems: align, gap, flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}>{children}</View>;
}

/** `.between`: side by side, pushed to the two ends. */
export function Between({ gap = 10, align = 'center', style, children }: BoxProps & { align?: ViewStyle['alignItems'] }) {
  return <View style={[{ flexDirection: 'row', alignItems: align, justifyContent: 'space-between', gap }, style]}>{children}</View>;
}

/** `.col`: stacked. `grow` = `.grow` (takes the free width in a row). */
export function Col({ gap = 0, grow, style, children }: BoxProps & { grow?: boolean }) {
  return <View style={[{ flexDirection: 'column', gap, minWidth: 0 }, grow ? { flex: 1 } : null, style]}>{children}</View>;
}

/** `.grid2` / `.grid3`: equal columns. */
export function Grid({ cols = 2, gap = 10, style, children }: BoxProps & { cols?: 2 | 3 }) {
  const width = cols === 3 ? '33.3333%' : '50%';
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', margin: -gap / 2 }, style]}>
      {Children.map(children, (child) => (child === null || child === undefined || child === false ? null : <View style={{ width, padding: gap / 2 }}>{child}</View>))}
    </View>
  );
}

/** `.sw`: the thin Laboura stripe under a header. */
export function Swoosh() {
  return (
    <LinearGradient
      colors={[C.blue, C.cyan, C.cyan, C.gold, C.orange, '#FE2901']}
      locations={[0, 0.38, 0.4, 0.4, 0.76, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
      style={{ height: 4 }}
    />
  );
}

interface HeaderProps {
  /** `.hd h1`. */
  title?: string;
  /** `.hsub`: the line under the title. */
  sub?: string;
  /** The small line above the title ("Step 1 of 3"). */
  kicker?: string;
  /** Show the back button. Goes back, or to `backTo` when given. */
  back?: boolean;
  backTo?: V2Route;
  backParams?: V2Params;
  onBack?: () => void;
  /** The page name stays on the logo's line although there are buttons on the right too: for a short name. */
  inline?: boolean;
  /** Buttons on the top row, left of the logo (`.ib` buttons, a "Need help?" link). */
  right?: ReactNode;
  /** Buttons on the top row, next to the back button. */
  left?: ReactNode;
  /** 0 to 100: the progress bar of a sign-up step. */
  progress?: number;
  logo?: boolean;
  /** More inside the blue header (the ID card on Home). */
  children?: ReactNode;
}

/** `.hd` + `.sw`: the blue header with the Laboura mark, and the stripe under it. */
export function Header({ title, sub, kicker, inline = false, back, backTo, backParams, onBack, right, left, progress, logo = true, children }: HeaderProps) {
  const nav = useNav();
  const goBack = onBack ?? (backTo ? () => nav.go(backTo, backParams) : nav.back);
  if (useContext(Tight)) {
    return (
      <LinearGradient colors={[C.blue, C.blueDark]} style={[styles.hd, { paddingTop: 8, paddingBottom: 8 }]}>
        <Row gap={10}>
          {back ? <IconBtn d={ic.back} label="Back" onPress={goBack} /> : null}
          {title ? (
            <Text accessibilityRole="header" numberOfLines={1} style={[styles.h1, { flex: 1, fontSize: 18, lineHeight: 28 }]}>
              {t2(title)}
            </Text>
          ) : null}
        </Row>
      </LinearGradient>
    );
  }
  // The page name stands on the logo's own line, as in the design: no empty blue above it (owner, 26 Dec 2026).
  const beside = title !== undefined && !kicker && !left && (!right || inline);
  const name = title ? (
    <Text accessibilityRole="header" style={[styles.h1, tall(28), beside ? styles.h1Beside : { marginTop: 8 }]}>
      {t2(title)}
    </Text>
  ) : null;
  return (
    <View>
      <LinearGradient colors={[C.blue, C.blueDark]} style={styles.hd}>
        <Row gap={10}>
          {back ? <IconBtn d={ic.back} label="Back" onPress={goBack} /> : null}
          {left ? <Row gap={8}>{left}</Row> : null}
          {beside ? name : kicker ? <Txt v="kicker" style={styles.h1Beside}>{kicker}</Txt> : <View style={styles.h1Beside} />}
          {right}
          {logo ? <Logo /> : null}
        </Row>
        {beside ? null : name}
        {sub ? <Txt v="tiny" color={C.onHeader} style={{ marginTop: 4 }}>{sub}</Txt> : null}
        {typeof progress === 'number' ? <Bar pct={progress} on="header" style={{ marginTop: 10 }} /> : null}
        {children}
      </LinearGradient>
      <Swoosh />
    </View>
  );
}

interface ScreenProps {
  /** Usually <Header … />. */
  header?: ReactNode;
  /** `.cta-bar`: the main button that stays at the bottom. */
  footer?: ReactNode;
  /** <Tabs kind="js" active="home" />. */
  tabs?: ReactNode;
  /** Bottom sheets (<Sheet … />), drawn over the screen. */
  sheet?: ReactNode;
  /** Which step this is, for a page that changes its steps under one title: a new step opens at the top. */
  page?: string | number;
  /** A page that must be seen whole, like the PIN keys: on a short phone its top is one small line. */
  whole?: boolean;
  /** A short page with one question and nothing to type: it stands in the middle (owner, 26 Dec 2026). A longer one scrolls as always. */
  middle?: boolean;
  /** Page colour; the design's light blue unless given. */
  bg?: string;
  testID?: string;
  children?: ReactNode;
}

/** A phone this short has no room for a tall page top and the number keys together. */
export const SHORT_PHONE = 720;

/**
 * `.app` + `.body`: one phone screen. The body scrolls; header, footer and tabs stay. A body that is only a little
 * taller than the phone shrinks to fit instead of scrolling for one last line (see fit.tsx).
 */
export function Screen({ header, footer, tabs, sheet, page = '', whole = false, middle = false, bg = C.page, testID, children }: ScreenProps) {
  const insets = useSafeAreaInsets();
  // A new title is a new step (sign-up, log in), so the page opens at its top.
  const props = isValidElement<{ title?: unknown; children?: ReactNode }>(header) ? header.props : null;
  const title = typeof props?.title === 'string' ? props.title : '';
  // A header with more in it (the ID card on Home) moves away with the page: on a small phone it would fill half the screen.
  const small = useWindowDimensions().height < SHORT_PHONE && whole;
  const moves = Boolean(props?.children) && !small;
  const keyboard = useKeyboardRoom();
  const tight = keyboard === 'tight';
  const pad = tabs || footer ? 24 : 24 + insets.bottom;
  return (
    <View style={{ flex: 1, backgroundColor: bg }} testID={testID}>
      {moves ? null : <Tight.Provider value={tight || small}>{header}</Tight.Provider>}
      <FitScroll
        top={moves ? header : undefined}
        page={`${title}|${page}`}
        style={{ flex: 1 }}
        contentStyle={[styles.body, { paddingBottom: pad }]}
        middle={middle && keyboard === 'closed'}
        testID={testID ? `${testID}-body` : undefined}
      >
        {children}
      </FitScroll>
      {footer && !tight ? <View style={[styles.cta, { paddingBottom: keyboard === 'open' ? 8 : 16 + (tabs ? 0 : insets.bottom) }]}>{footer}</View> : null}
      {keyboard === 'closed' ? tabs : null}
      {sheet}
    </View>
  );
}

/** `.sec`: a section title with an optional link on the right ("Jobs for you" · "See all 14"). */
export function Sec({ title, link, onLink }: { title: string; link?: string; onLink?: () => void }) {
  return (
    <Between style={{ marginTop: 8, minHeight: 28 }}>
      <Txt v="h2">{title}</Txt>
      {link ? (
        <Txt v="link" onPress={onLink} style={{ paddingVertical: 6, paddingLeft: 10 }}>
          {link}
        </Txt>
      ) : null}
    </Between>
  );
}

// ------------------------------------------------------------------ cards

interface CardProps {
  /** `.card` (default), `.card.flat`, `.card.lift`, `.card.focus`, `.card.soft`, `.card.dash`. */
  variant?: 'plain' | 'flat' | 'lift' | 'focus' | 'soft' | 'dash';
  /** With `focus`: `.good` (green edge) or `.due` (orange edge). */
  tone?: 'good' | 'due';
  /** `.rowc`: children side by side. */
  row?: boolean;
  gap?: number;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children?: ReactNode;
}

export function Card({ variant = 'plain', tone, row, gap = 10, onPress, style, testID, children }: CardProps) {
  const edge = tone === 'good' ? C.green : tone === 'due' ? C.orange : C.blue;
  const look: StyleProp<ViewStyle> = [
    styles.card,
    { gap },
    row ? { flexDirection: 'row', alignItems: 'center', gap: 12 } : null,
    variant === 'lift' ? styles.cardLift : null,
    variant === 'focus' ? [styles.cardFocus, { borderColor: edge }] : null,
    variant === 'soft' ? { backgroundColor: C.soft } : null,
    variant === 'dash' ? { borderStyle: 'dashed', borderWidth: 1.5, borderColor: '#9AAAC8', backgroundColor: '#F9FBFF' } : null,
    style,
  ];
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" style={look} testID={testID}>
        {children}
      </Pressable>
    );
  }
  return (
    <View style={look} testID={testID}>
      {children}
    </View>
  );
}

/** `.hero`: the blue (or `.good` green, `.calm` grey) gradient card. Text on it is white: <Txt color="#fff">, <Txt v="hs">. */
export function Hero({ tone, gap = 12, style, children }: { tone?: 'good' | 'calm'; gap?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const colors: readonly [string, string] = tone === 'good' ? [C.green, '#0B4F37'] : tone === 'calm' ? ['#3B4A6B', '#1B2745'] : [C.blue, C.navy];
  return (
    <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, { gap }, style]}>
      {children}
    </LinearGradient>
  );
}

/** `.glass`: a see-through box on a hero, with a small label and a bold value. */
export function Glass({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.glass}>
      <Txt v="tiny" color={C.onHero}>{label}</Txt>
      <Txt v="small" w={700} color={C.white}>{value}</Txt>
    </View>
  );
}

/** `.panel`: a soft inner box. */
export function Panel({ style, children }: { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return <View style={[{ backgroundColor: C.soft, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14 }, style]}>{children}</View>;
}

/** `.stat`: a number over a label. */
export function Stat({ value, label, onPress }: { value: string; label: string; onPress?: () => void }) {
  const inside = (
    <>
      <Txt v="big">{value}</Txt>
      <Txt v="tiny" muted w={600}>{label}</Txt>
    </>
  );
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" style={styles.stat}>
        {inside}
      </Pressable>
    );
  }
  return <View style={styles.stat}>{inside}</View>;
}

/** `.fact`: an icon tile with a small label and a value. */
export function Fact({ label, value, d, tone = 'blue' }: { label: string; value: string; d?: string; tone?: Tone }) {
  return (
    <View style={styles.fact}>
      {d ? (
        <Tile tone={tone} size={36}>
          <Icon d={d} size={18} color={TONE_FG[tone]} />
        </Tile>
      ) : null}
      <Col grow>
        <Txt v="tiny" muted>{label}</Txt>
        <Txt v="small" w={700}>{value}</Txt>
      </Col>
    </View>
  );
}

/** The message boxes: `.warn` (amber), `.ok` (green), `.info` (blue), `.bad` (red). Text inside takes the box's colour. */
export function Note({ tone, onPress, style, children }: { tone: 'warn' | 'ok' | 'info' | 'bad'; onPress?: () => void; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const look = {
    warn: { bg: C.amber100, line: C.amberLine, fg: C.amberText },
    ok: { bg: C.green100, line: C.greenLine, fg: C.greenText },
    info: { bg: C.blue100, line: '#CADBF5', fg: '#24345A' },
    bad: { bg: C.red100, line: C.redLine, fg: '#7A1219' },
  }[tone];
  const box: StyleProp<ViewStyle> = [styles.note, { backgroundColor: look.bg, borderColor: look.line }, style];
  const inside = typeof children === 'string' || typeof children === 'number' ? <Txt v="note" color={look.fg}>{children}</Txt> : children;
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" style={box}>
        {inside}
      </Pressable>
    );
  }
  return <View style={box}>{inside}</View>;
}

/** The text colour that goes inside a <Note> of this tone (for sentences built from <Txt> and <B>). */
export const NOTE_FG = { warn: C.amberText, ok: C.greenText, info: '#24345A', bad: '#7A1219' } as const;

// ------------------------------------------------------------------ pills, tiles

/** `.pill p-*`: a status word. */
export function Pill({ tone = 'blue', d, children }: { tone?: Tone; d?: string; children?: ReactNode }) {
  return (
    <View style={[styles.pill, { backgroundColor: TONE_BG[tone] }]}>
      {d ? <Icon d={d} size={14} color={TONE_FG[tone]} sw={3} /> : null}
      <Text numberOfLines={tallScript() ? 2 : 1} style={{ fontFamily: fonts.body700, fontSize: 13.5, color: TONE_FG[tone], flexShrink: 1 }}>
        {trText(children)}
      </Text>
    </View>
  );
}

/** `.tag`: a grey fact chip (never a status). */
export function Tag({ children }: { children?: ReactNode }) {
  return (
    <View style={styles.tag}>
      <Text numberOfLines={1} style={{ fontFamily: fonts.body600, fontSize: 14, color: C.greyDark }}>
        {trText(children)}
      </Text>
    </View>
  );
}

/** `.tile t-*`: a coloured square that holds an icon, a number or a letter. `small` = `.tile.s`. */
export function Tile({ tone = 'blue', small, size, style, children }: { tone?: Tone; small?: boolean; size?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const side = size ?? (small ? 38 : 44);
  const inside = typeof children === 'string' || typeof children === 'number' ? <Text style={{ fontFamily: fonts.body700, fontSize: 18, color: TONE_FG[tone] }}>{children}</Text> : children;
  return <View style={[{ width: side, height: side, borderRadius: Math.round(side * 0.29), backgroundColor: TONE_BG[tone], alignItems: 'center', justifyContent: 'center' }, style]}>{inside}</View>;
}

/** The colour an icon takes inside a <Tile> of this tone. */
export function tileFg(tone: Tone): string {
  return TONE_FG[tone];
}

/** `.num`: the round step number. `quiet` = `.num.q`. */
export function Num({ quiet, children }: { quiet?: boolean; children?: ReactNode }) {
  return (
    <View style={[styles.num, quiet ? { backgroundColor: C.blue100 } : null]}>
      <Text style={{ fontFamily: fonts.display700, fontSize: 14, color: quiet ? C.blue : C.white }}>{children}</Text>
    </View>
  );
}

/** `.bigic`: the big round icon of a result ("Paid", "You're verified"). */
export function BigIcon({ bg, d, color, children }: { bg: string; d?: string; color?: string; children?: ReactNode }) {
  return <View style={[styles.bigic, { backgroundColor: bg }]}>{d ? <Icon d={d} size={50} color={color ?? C.navy} /> : children}</View>;
}

/** The grey head-and-shoulders picture that stands for a person's photo. */
export function Avatar({ w = 56, h = 56, radius = 16, bg = '#CFE4FF', fg = '#7FA6DC', ring, uri, style }: { w?: number; h?: number; radius?: number; bg?: string; fg?: string; ring?: string; /** The person's own photo; the drawn figure stays when there is none or it does not load. */ uri?: string | null; style?: StyleProp<ViewStyle> }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <View style={[{ width: w, height: h, borderRadius: radius, backgroundColor: bg, alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' }, ring ? { borderWidth: 3, borderColor: ring } : null, style]}>
      {uri && broken !== uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setBroken(uri)} accessibilityIgnoresInvertColors testID="own-photo" />
      ) : (
        <Svg width={w * 0.86} height={h * 0.8} viewBox="0 0 24 27" accessibilityElementsHidden importantForAccessibility="no">
          <Circle cx={12} cy={9} r={5} fill={fg} />
          <Path d="M2 27c1-6 5-9 10-9s9 3 10 9z" fill={fg} />
        </Svg>
      )}
    </View>
  );
}

/** `.map`: the grid that stands for a map, with a pin. */
export function MapBox({ height = 110 }: { height?: number }) {
  return (
    <View style={{ height, borderRadius: 14, backgroundColor: C.soft, borderWidth: 1, borderColor: C.blue100, alignItems: 'center', justifyContent: 'center' }}>
      <Icon d={ic.pin} size={34} color={C.orange} />
    </View>
  );
}

// ------------------------------------------------------------------ buttons

export type BtnVariant = 'primary' | 'sec2' | 'line' | 'white' | 'green' | 'danger' | 'lineDanger' | 'ghost' | 'dis';

interface BtnProps {
  label: string;
  onPress?: () => void;
  /** Open this screen (in place of onPress). */
  to?: V2Route;
  params?: V2Params;
  /** `.btn` (blue), `.sec2`, `.line`, `.white`, `.green`, `.danger`, `.line.danger`, `.ghost`, `.dis`. */
  variant?: BtnVariant;
  /** `.lg` (58 high) or `.sm` (46 high, as wide as its words). */
  size?: 'lg' | 'sm';
  /** An icon path before the words. */
  d?: string;
  /** In a row: share the width equally (`flex: 1`). */
  flex?: boolean;
  /** `.sm` buttons are as wide as their words; `block` makes one full width. */
  block?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const BTN: Record<BtnVariant, { bg: string; fg: string; line?: string }> = {
  primary: { bg: C.blue, fg: C.white },
  sec2: { bg: C.blue100, fg: C.blue },
  line: { bg: C.white, fg: C.blue, line: C.blueLine },
  white: { bg: C.white, fg: C.blue },
  green: { bg: C.green, fg: C.white },
  danger: { bg: C.red, fg: C.white },
  lineDanger: { bg: C.white, fg: C.redText, line: '#EDB9BC' },
  ghost: { bg: 'transparent', fg: C.blue },
  dis: { bg: C.line, fg: '#4A5878' },
};

export function Btn({ label, onPress, to, params, variant = 'primary', size, d, flex, block, disabled, style, testID }: BtnProps) {
  const nav = useNav();
  const look = BTN[disabled ? 'dis' : variant];
  const press = disabled ? undefined : (onPress ?? (to ? () => nav.go(to, params) : undefined));
  const small = size === 'sm';
  return (
    <Pressable
      onPress={press}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      testID={testID}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: look.bg, opacity: pressed ? 0.85 : 1 },
        look.line ? { borderWidth: 1.5, borderColor: look.line } : null,
        size === 'lg' ? { minHeight: 58 } : null,
        small ? { minHeight: 46, borderRadius: 12, paddingVertical: 6, paddingHorizontal: 14, alignSelf: block || flex ? 'stretch' : 'flex-start' } : null,
        variant === 'ghost' ? { minHeight: 44 } : null,
        flex ? { flex: 1 } : null,
        style,
      ]}
    >
      {d ? <Icon d={d} size={18} color={look.fg} /> : null}
      <Text style={{ fontFamily: fonts.body700, fontSize: size === 'lg' ? 17 : small ? 15 : 16, color: look.fg, textAlign: 'center', flexShrink: 1 }}>{t2(label)}</Text>
    </Pressable>
  );
}

interface IconBtnProps {
  d: string;
  /** What a screen reader says. */
  label: string;
  onPress?: () => void;
  to?: V2Route;
  params?: V2Params;
  /** `.ib.l`: white with a blue line (on a light page). */
  light?: boolean;
  /** The red dot ("something new"). */
  dot?: boolean;
  /** A number badge. */
  badge?: string;
}

/** `.ib`: the 44 px square icon button of a header. */
export function IconBtn({ d, label, onPress, to, params, light, dot, badge }: IconBtnProps) {
  const nav = useNav();
  const press = onPress ?? (to ? () => nav.go(to, params) : undefined);
  return (
    <Pressable onPress={press} accessibilityRole="button" accessibilityLabel={t2(label)} style={[styles.ib, light ? { backgroundColor: C.white, borderWidth: 1.5, borderColor: C.blueLine } : null]}>
      <Icon d={d} size={20} color={light ? C.blue : C.white} sw={2.4} />
      {dot ? <View style={styles.ibDot} /> : null}
      {badge ? (
        <View style={[styles.badge, { top: -6, right: -6 }]}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** `.x`: the round close button of a sheet. */
export function CloseBtn({ onPress, label = 'Close' }: { onPress: () => void; label?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t2(label)} style={styles.x}>
      <Icon d={ic.x} size={18} color={C.navy} sw={2.4} />
    </Pressable>
  );
}

// ------------------------------------------------------------------ choices and fields

interface ChipProps {
  label: string;
  on?: boolean;
  onPress?: () => void;
  /** `.chip.blk`: full width, text on the left. */
  block?: boolean;
  /** Centre the words (a chip used as a grid tile). */
  center?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

/** `.chip` / `.chip.on`: one choice among a few. */
export function Chip({ label, on, onPress, block, center, style, children }: ChipProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={children ? t2(label) : undefined}
      accessibilityState={{ selected: !!on }}
      style={[styles.chip, on ? { borderColor: C.blue, backgroundColor: C.blue100 } : null, block ? { alignSelf: 'stretch', minHeight: 50, borderRadius: 14 } : null, center ? { justifyContent: 'center' } : null, style]}
    >
      {children ?? <Text style={{ fontFamily: on ? fonts.body700 : fonts.body600, fontSize: 15, color: on ? C.blue : C.navy, flexShrink: 1 }}>{t2(label)}</Text>}
    </Pressable>
  );
}

/** `.pick`: a square picture choice (work, kind of business). */
export function Pick({ label, d, on, onPress }: { label: string; d?: string; on?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!on }} style={[styles.pick, on ? { borderColor: C.blue, backgroundColor: C.blue100 } : null]}>
      {d ? <Icon d={d} size={26} color={on ? C.blue : C.navy} /> : null}
      <Text style={{ fontFamily: fonts.body600, fontSize: 14, color: on ? C.blue : C.navy, textAlign: 'center' }}>{t2(label)}</Text>
    </Pressable>
  );
}

/** `.seg`: two to four choices in one bar. `onDark` = inside a header. Four choices with a long word ("Changes", and Kannada) stand two in a row, so that no word breaks on a small phone. */
export function Seg({ options, value, onChange, onDark }: { options: readonly string[]; value: string; onChange: (next: string) => void; onDark?: boolean }) {
  const twoRows = options.length === 4 && options.some((option) => t2(option).split(' ').some((word) => word.length > 6));
  return (
    <View style={[styles.seg, twoRows ? { flexWrap: 'wrap' } : null, onDark ? { backgroundColor: 'rgba(255,255,255,0.18)' } : null]}>
      {options.map((option) => {
        const on = option === value;
        return (
          <Pressable key={option} onPress={() => onChange(option)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.segBtn, twoRows ? { flexGrow: 1, flexBasis: '46%' } : null, on ? styles.segOn : null]}>
            <Text style={{ fontFamily: on ? fonts.body700 : fonts.body600, fontSize: 14, textAlign: 'center', color: on ? C.blue : onDark ? C.white : C.greyDark }}>{t2(option)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** `.stepper`: − value + (salary, years, how many people). */
export function Stepper({ value, unit, onDown, onUp, downLabel = 'Less', upLabel = 'More' }: { value: string; unit?: string; onDown: () => void; onUp: () => void; downLabel?: string; upLabel?: string }) {
  return (
    <Between>
      <IconBtn d="M5 12h14" label={downLabel} onPress={onDown} light />
      <Col style={{ alignItems: 'center', flex: 1 }}>
        <Text style={{ fontFamily: fonts.display800, fontSize: 28, color: C.navy }}>{t2(value)}</Text>
        {unit ? <Txt v="tiny" muted>{unit}</Txt> : null}
      </Col>
      <IconBtn d={ic.plus} label={upLabel} onPress={onUp} light />
    </Between>
  );
}

/**
 * A question that still needs an answer turns red (owner, 27 Dec 2026: "just make the boxes which need to be filled red").
 * This is the frame for a question answered with chips, pictures or a list; a box to type in turns red by itself (`bad`).
 */
export function Need({ on, gap = 10, children, testID }: { on: Marked; gap?: number; children?: ReactNode; testID?: string }) {
  const spot = useShowWhen(on);
  return (
    <View ref={spot} collapsable={false} style={[{ gap }, on ? styles.need : null]} accessibilityLabel={on ? t2('This still needs an answer') : undefined} testID={on ? testID : undefined}>
      {children}
    </View>
  );
}

interface InputProps {
  /** Still needs an answer: the box is red. */
  bad?: Marked;
  /** Typed, but it cannot be right: a few words under the red box. */
  wrong?: string | null;
  /** The label above the field (`.lbl`). */
  label?: string;
  value: string;
  onChangeText?: (text: string) => void;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  /** Words fixed at the start of the field ("+91"). */
  prefix?: string;
  /** `.inp.ro`: shown, not typed in. */
  readOnly?: boolean;
  multiline?: boolean;
  secure?: boolean;
  maxLength?: number;
  onFocus?: () => void;
  /** The field itself, for a page that moves on to it by itself. */
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
  testID?: string;
}

/** `.inp` with its `.lbl`. */
export function Input({ label, value, onChangeText, placeholder, keyboardType, prefix, readOnly, multiline, secure, maxLength, onFocus, inputRef, bad = false, wrong = null, testID }: InputProps) {
  const red = Boolean(bad) || wrong !== null;
  const spot = useShowWhen(bad);
  return (
    <View ref={spot} collapsable={false} style={{ gap: 6 }}>
      {label ? <Txt v="lbl" color={red ? C.redText : undefined}>{label}</Txt> : null}
      <View testID={red && testID ? `${testID}-red` : undefined} style={[styles.inp, readOnly ? { backgroundColor: C.soft } : null, multiline ? { height: 110, alignItems: 'flex-start', paddingVertical: 10 } : null, red ? styles.inpRed : null]}>
        {prefix ? <Txt v="small" w={600}>{prefix}</Txt> : null}
        <TextInput
          ref={inputRef}
          testID={testID}
          accessibilityLabel={label || placeholder ? t2(label ?? placeholder ?? '') : undefined}
          accessibilityHint={bad ? t2('This still needs an answer') : undefined}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder ? t2(placeholder) : undefined}
          placeholderTextColor="#6B7CA0"
          keyboardType={keyboardType}
          editable={!readOnly}
          multiline={multiline}
          secureTextEntry={secure}
          maxLength={maxLength}
          onFocus={onFocus}
          style={{ flex: 1, fontFamily: fonts.body500, fontSize: 16, color: C.navy, padding: 0, textAlignVertical: multiline ? 'top' : 'center' }}
        />
      </View>
      {wrong ? <Txt v="tiny" color={C.redText} w={600} testID={testID ? `${testID}-wrong` : undefined}>{wrong}</Txt> : null}
    </View>
  );
}

/** A `<select>` of the design: the picked value in a field; a tap shows the choices as chips under it. */
export function Select({ label, options, value, onChange, open, onToggle, bad = false }: { bad?: Marked; label?: string; options: readonly string[]; value: string; onChange: (next: string) => void; open: boolean; onToggle: () => void }) {
  return (
    <Col gap={6}>
      {label ? <Txt v="lbl" color={bad ? C.redText : undefined}>{label}</Txt> : null}
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityLabel={label ? `${t2(label)}: ${t2(value)}` : t2(value)} style={[styles.inp, bad ? styles.inpRed : null]}>
        <Txt v="small" w={500} style={{ flex: 1, fontSize: 16 }}>{value}</Txt>
        <Icon d="M6 9l6 6 6-6" size={18} color={C.grey} />
      </Pressable>
      {open ? (
        <Row wrap gap={8}>
          {options.map((option) => (
            <Chip
              key={option}
              label={option}
              on={option === value}
              onPress={() => {
                onChange(option);
                onToggle();
              }}
            />
          ))}
        </Row>
      ) : null}
    </Col>
  );
}

/** The twelve months, three in a row over the whole page: under the Day, Month and Year boxes, not squeezed into the middle one. */
export function MonthGrid({ months, value, onPick }: { months: readonly string[]; value: string; onPick: (month: string) => void }) {
  return (
    <Grid cols={3} gap={8}>
      {months.map((month) => (
        <Chip key={month} label={month} on={month === value} onPress={() => onPick(month)} center style={{ alignSelf: 'stretch', paddingHorizontal: 4 }} />
      ))}
    </Grid>
  );
}

/** `.tick` in a row: a box to tick with its sentence (a permission). `warn` shows "Please tick this to continue". */
export function Tick({ on, onPress, warn, warnText = 'Please tick this to continue', children }: { on: boolean; onPress: () => void; warn?: boolean; warnText?: string; children?: ReactNode }) {
  const spot = useShowWhen(warn === true);
  return (
    <Col gap={4}>
      <Pressable ref={spot} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={[styles.tickRow, warn ? { borderColor: C.red } : null]}>
        <View style={[styles.tick, on ? { backgroundColor: C.green, borderColor: C.green } : null]}>{on ? <Icon d={ic.check} size={16} color={C.white} sw={3.2} /> : null}</View>
        <View style={{ flex: 1 }}>{typeof children === 'string' ? <Txt v="tiny" w={500}>{children}</Txt> : children}</View>
      </Pressable>
      {warn ? <Txt v="tiny" color={C.redText} w={600}>{warnText}</Txt> : null}
    </Col>
  );
}

/** Beside the send button while a needed tick is missing: a grey button alone looked dead (phone run, 26 Dec 2026). */
export function TickMissing({ show, testID }: { show: boolean; testID?: string }) {
  if (!show) return null;
  return (
    <Note tone="bad">
      <Txt v="note" color={C.redText} testID={testID}>Tick the box marked in red to go on.</Txt>
    </Note>
  );
}

/** `.sw-tog`: an on/off switch. */
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (next: boolean) => void; label: string }) {
  return <Switch value={on} onValueChange={onChange} accessibilityLabel={t2(label)} trackColor={{ false: '#C9D6EE', true: C.green }} thumbColor={C.white} />;
}

// ------------------------------------------------------------------ lists

/** `.list`: a white box of rows. */
export function List({ style, children }: { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return <View style={[styles.list, style]}>{children}</View>;
}

interface LiProps {
  /** Left of the words: usually a <Tile small>. */
  left?: ReactNode;
  title?: string;
  sub?: string;
  /** Right of the words: a <Pill>, an amount, a "Change" link. */
  right?: ReactNode;
  /** Show the grey arrow at the end. */
  chevron?: boolean;
  onPress?: () => void;
  to?: V2Route;
  params?: V2Params;
  /** The last row of a list has no line under it. */
  last?: boolean;
  /** `.li.total`. */
  total?: boolean;
  testID?: string;
  /** In place of title and sub. */
  children?: ReactNode;
}

/** `.li`: one row of a list. */
export function Li({ left, title, sub, right, chevron, onPress, to, params, last, total, testID, children }: LiProps) {
  const nav = useNav();
  const press = onPress ?? (to ? () => nav.go(to, params) : undefined);
  const look: StyleProp<ViewStyle> = [styles.li, last ? { borderBottomWidth: 0 } : null, total ? { backgroundColor: C.soft } : null];
  const inside = (
    <>
      {left}
      <Col grow gap={2}>
        {children ?? (
          <>
            {title ? <Txt v="small" w={700}>{title}</Txt> : null}
            {sub ? <Txt v="tiny" muted>{sub}</Txt> : null}
          </>
        )}
      </Col>
      {right}
      {chevron ? <Icon d={ic.chev} size={18} color="#7385A8" sw={2.4} /> : null}
    </>
  );
  if (press) {
    return (
      <Pressable onPress={press} accessibilityRole="button" style={look} testID={testID}>
        {inside}
      </Pressable>
    );
  }
  return (
    <View style={look} testID={testID}>
      {inside}
    </View>
  );
}

/** `.dl`: a label on the left and its value on the right. */
export function DL({ k, v, last }: { k: string; v: string; last?: boolean }) {
  return (
    <View style={[styles.dl, last ? { borderBottomWidth: 0 } : null]}>
      <Txt v="small" muted>{k}</Txt>
      <Txt v="small" w={600} style={{ textAlign: 'right', flexShrink: 1 }}>{v}</Txt>
    </View>
  );
}

/** `.tl`: one step of a timeline: a dot, a line down to the next step, and the words. */
export function Step({ color = C.blue, last, title, sub, muted, children }: { color?: string; last?: boolean; title?: string; sub?: string; muted?: boolean; children?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ alignItems: 'center' }}>
        <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: color, marginTop: 3 }} />
        {last ? null : <View style={{ width: 2, flex: 1, backgroundColor: C.line, marginTop: 2 }} />}
      </View>
      <Col grow gap={4} style={{ paddingBottom: last ? 0 : 14 }}>
        {title ? <Txt v="small" w={700} muted={muted}>{title}</Txt> : null}
        {sub ? <Txt v="tiny" muted>{sub}</Txt> : null}
        {children}
      </Col>
    </View>
  );
}

/** `.bar`: a progress bar. `on` says where it sits: a light page, a hero card (gold) or a header (white). */
export function Bar({ pct, on = 'page', color, style }: { pct: number; on?: 'page' | 'hero' | 'header'; color?: string; style?: StyleProp<ViewStyle> }) {
  const track = on === 'page' ? '#E2E7F3' : 'rgba(255,255,255,0.24)';
  const fill = color ?? (on === 'hero' ? C.gold : on === 'header' ? C.white : C.blue);
  const width = `${Math.max(0, Math.min(100, pct))}%` as const;
  return (
    <View style={[{ height: 8, borderRadius: 4, backgroundColor: track, overflow: 'hidden' }, style]}>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: fill, width }} />
    </View>
  );
}

/** `.slots`: "2 of 3 used" as little bars. `light` = on a light page (`.slots.lt`). */
export function Slots({ used, total = 3, light }: { used: number; total?: number; light?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: i < used ? (light ? C.red : C.white) : light ? C.green100 : 'rgba(255,255,255,0.24)' }} />
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ tabs, sheets

export interface TabItem {
  key: string;
  label: string;
  d: string;
  to: V2Route;
  params?: V2Params;
  badge?: string;
}

/** The last tab of everyone (owner, 27 Dec 2026): answers, the chat and our number, always one tap away. */
const CONTACT_TAB: TabItem = { key: 'contact', label: 'Contact', d: 'M4 14v-2a8 8 0 0 1 16 0v2M4 13h3v6H5.500A1.500 1.500 0 0 1 4 17.500zM20 13h-3v6h1.500a1.500 1.500 0 0 0 1.500-1.500zM18 19c0 1.700-1.800 2.200-4.500 2.200', to: 'X2Help', params: { tab: '1' } };

export const JS_TABS: readonly TabItem[] = [
  { key: 'home', label: 'Home', d: ic.home, to: 'J2Home' },
  { key: 'jobs', label: 'Jobs', d: ic.search, to: 'J3Jobs' },
  { key: 'interviews', label: 'Interviews', d: ic.chat, to: 'J5Requests', badge: '1' },
  { key: 'me', label: 'Me', d: ic.user, to: 'J8Me' },
  CONTACT_TAB,
];
export const BIZ_TABS: readonly TabItem[] = [
  { key: 'home', label: 'Home', d: ic.home, to: 'B2Home' },
  { key: 'people', label: 'People', d: ic.users, to: 'B3People' },
  { key: 'hiring', label: 'Interviews', d: ic.cal, to: 'B5Hiring', badge: '2' },
  { key: 'account', label: 'Account', d: ic.user, to: 'B7Account' },
  CONTACT_TAB,
];
export const REF_TABS: readonly TabItem[] = [
  { key: 'home', label: 'Home', d: ic.home, to: 'R2Home' },
  { key: 'payouts', label: 'Payouts', d: ic.rupee, to: 'R4Payouts' },
  { key: 'me', label: 'Me', d: ic.user, to: 'R6Me' },
  CONTACT_TAB,
];

/**
 * `.tabbar`: the bottom tabs. `kind`: job seeker, business or referral partner; `active`: the tab's key.
 * `plain`: no number on a tab (the connected screens: the numbers here are sample values).
 */
export function Tabs({ kind, active, plain = false }: { kind: 'js' | 'biz' | 'ref'; active: string; plain?: boolean }) {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const tabs = kind === 'js' ? JS_TABS : kind === 'biz' ? BIZ_TABS : REF_TABS;
  return (
    <View style={[styles.tabbar, { paddingBottom: 10 + insets.bottom }]} accessibilityRole="tablist">
      {tabs.map((tab) => {
        const on = tab.key === active;
        return (
          <Pressable key={tab.key} onPress={() => nav.replace(tab.to, tab.params)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={t2(tab.label)} style={styles.tab}>
            <View style={[styles.tabIcon, on ? { backgroundColor: C.blue100 } : null]}>
              <Icon d={tab.d} size={22} color={on ? C.blue : C.grey} sw={2} />
              {tab.badge && !plain ? (
                <View style={[styles.badge, { top: -3, right: 2 }]}>
                  <Text style={styles.badgeText}>{tab.badge}</Text>
                </View>
              ) : null}
              {tab.key === 'contact' && plain ? <ContactDot /> : null}
            </View>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ fontFamily: on ? fonts.body700 : fonts.body600, fontSize: 12.5, color: on ? C.blue : C.grey }}>{t2(tab.label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

interface SheetProps {
  visible: boolean;
  /** `.sheet-t`. */
  title: string;
  onClose: () => void;
  /** `.sheet-act`: the buttons that stay at the bottom of the sheet. */
  actions?: ReactNode;
  children?: ReactNode;
}

/** `.scrim` + `.sheet`: a bottom sheet over a dark screen, with a title and a close button. */
export function Sheet({ visible, title, onClose, actions, children }: SheetProps) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.scrim}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel={t2('Close')} />
        <View style={[styles.sheet, { paddingBottom: actions ? 0 : 24 + insets.bottom }]}>
          <View style={styles.grab} />
          <Between gap={12}>
            <Txt v="sheetT" style={{ flex: 1 }}>{title}</Txt>
            <CloseBtn onPress={onClose} />
          </Between>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 14, paddingBottom: 4 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {actions ? <View style={[styles.sheetAct, { paddingBottom: 24 + insets.bottom }]}>{actions}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

// ------------------------------------------------------------------ the Laboura ID card

interface IdCardProps {
  /** The small capitals after "Laboura": JOB SEEKER ID, BUSINESS ID, PARTNER ID. */
  kind: string;
  verified: boolean;
  name: string;
  line1?: string;
  line2?: string;
  /** The little see-through chips ("Wants ₹16,000", "Day · Full time"). */
  chips?: readonly string[];
  /** The three words on the bottom line. */
  foot?: readonly [string, string, string];
  /** The words on the picture while not verified ("Add photo", "Add shop photo"). */
  photoHint?: string;
  onPress?: () => void;
}

/** The dark blue ID card on Home, at the end of a sign-up and on a result. VERIFIED turns gold. */
export function IdCard({ kind, verified, name, line1, line2, chips = [], foot, photoHint = 'Add photo', onPress }: IdCardProps) {
  const card = (
    <LinearGradient colors={['#021C4D', C.blue, '#1A8CFF']} locations={[0, 0.65, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.idcard}>
      <LinearGradient colors={[C.gold, C.orange, C.cyan]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 6 }} />
      <View style={{ padding: 12, paddingHorizontal: 14, gap: 10 }}>
        <Between style={{ flexWrap: 'wrap' }}>
          <Row gap={8} style={{ flexShrink: 1 }}>
            <Logo size={28} />
            <Text style={{ fontFamily: fonts.display700, fontSize: 15, color: C.white }}>Laboura</Text>
            <Text style={{ fontFamily: fonts.body500, fontSize: 10.5, letterSpacing: 1.5, color: C.white, opacity: 0.85 }}>{kind}</Text>
          </Row>
          {verified ? (
            <View style={styles.idVer}>
              <Icon d={ic.check} size={13} color={C.navy} sw={3.5} />
              <Text style={{ fontFamily: fonts.body700, fontSize: 12, color: C.navy }}>{t2('VERIFIED')}</Text>
            </View>
          ) : (
            <View style={styles.idUnver}>
              <Text style={{ fontFamily: fonts.body600, fontSize: 12, color: C.white }}>{t2('Not verified yet')}</Text>
            </View>
          )}
        </Between>
        <Row gap={12}>
          <View>
            <Avatar w={84} h={100} radius={14} ring={verified ? C.gold : 'rgba(255,255,255,0.6)'} />
            {verified ? null : (
              <View style={styles.idHint}>
                <Text style={{ fontFamily: fonts.body700, fontSize: 11, color: C.white, textAlign: 'center' }}>{t2(photoHint)}</Text>
              </View>
            )}
          </View>
          <Col grow gap={4}>
            <Text style={{ fontFamily: fonts.display700, fontSize: 20, lineHeight: 24, color: C.white }}>{name}</Text>
            {line1 ? <Text style={{ fontFamily: fonts.body600, fontSize: 15, color: C.white }}>{line1}</Text> : null}
            {line2 ? <Text style={{ fontFamily: fonts.body400, fontSize: 13, color: C.white, opacity: 0.9 }}>{line2}</Text> : null}
            {chips.length ? (
              <Row wrap gap={6} style={{ marginTop: 2 }}>
                {chips.map((chip) => (
                  <View key={chip} style={styles.idChip}>
                    <Text style={{ fontFamily: fonts.body600, fontSize: 12.5, color: C.white }}>{chip}</Text>
                  </View>
                ))}
              </Row>
            ) : null}
          </Col>
        </Row>
        {foot ? (
          <Between style={{ borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.22)', paddingTop: 8, flexWrap: 'wrap' }}>
            {foot.map((word, i) => (
              <Text key={i} style={{ fontFamily: fonts.body500, fontSize: 12, color: C.white }}>
                {word}
              </Text>
            ))}
          </Between>
        ) : null}
      </View>
    </LinearGradient>
  );
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${name}. ${kind}`} style={styles.idWrap}>
        {card}
      </Pressable>
    );
  }
  return <View style={styles.idWrap}>{card}</View>;
}

const styles = StyleSheet.create({
  hd: { paddingTop: 8, paddingHorizontal: 20, paddingBottom: 14 },
  h1: { fontFamily: fonts.display700, fontSize: 22, lineHeight: 28, color: C.white },
  h1Beside: { flex: 1 },
  body: { paddingTop: 16, paddingHorizontal: 20, gap: 14 },
  cta: { backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12, paddingHorizontal: 20, gap: 8 },
  card: { backgroundColor: C.white, borderWidth: 1, borderColor: C.white, borderRadius: 18, padding: 16, shadowColor: C.navy, shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  cardLift: { borderColor: '#E2E7F3', shadowColor: C.navy, shadowOpacity: 0.09, shadowRadius: 9, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  cardFocus: { borderWidth: 2, padding: 15, shadowColor: C.blue, shadowOpacity: 0.16, shadowRadius: 11, shadowOffset: { width: 0, height: 8 }, elevation: 4 },
  hero: { borderRadius: 22, padding: 18 },
  glass: { flex: 1, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 12, padding: 10, gap: 4, minWidth: 0 },
  stat: { flex: 1, minWidth: 0, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 12, gap: 2 },
  fact: { backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  note: { borderWidth: 1, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14 },
  pill: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 5, minHeight: 26, paddingVertical: 2, paddingHorizontal: 10, borderRadius: 13, maxWidth: '100%' },
  tag: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', minHeight: 28, paddingVertical: 3, paddingHorizontal: 10, borderRadius: 14, backgroundColor: '#F1F5FC', maxWidth: '100%' },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' },
  bigic: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginTop: 8 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'stretch', minHeight: 54, paddingVertical: 8, paddingHorizontal: 18, borderRadius: 14 },
  ib: { width: 44, height: 44, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  ibDot: { position: 'absolute', top: 7, right: 7, width: 10, height: 10, borderRadius: 5, backgroundColor: C.badge, borderWidth: 2, borderColor: '#0A4DB0' },
  badge: { position: 'absolute', minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, backgroundColor: C.badge, borderWidth: 2, borderColor: C.white, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: fonts.body700, fontSize: 12, lineHeight: 14, color: C.white },
  x: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.grey100, alignItems: 'center', justifyContent: 'center' },
  chip: { minHeight: 42, paddingVertical: 6, paddingHorizontal: 14, borderRadius: 21, borderWidth: 1.5, borderColor: C.inputLine, backgroundColor: C.white, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6 },
  pick: { minHeight: 84, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 16, borderWidth: 2, borderColor: C.line, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', gap: 6 },
  seg: { flexDirection: 'row', backgroundColor: '#E2E7F3', borderRadius: 14, padding: 4, gap: 4 },
  segBtn: { flex: 1, minWidth: 0, minHeight: 42, paddingVertical: 4, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: C.white, shadowColor: C.navy, shadowOpacity: 0.16, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  inp: { height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: C.inputLine, backgroundColor: C.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  inpRed: { borderWidth: 2, borderColor: C.red, backgroundColor: '#FFF4F3' },
  need: { borderWidth: 2, borderColor: C.red, backgroundColor: '#FFF4F3', borderRadius: 16, padding: 10 },
  tickRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.white },
  tick: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: '#7385A8', backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  list: { backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: 18, overflow: 'hidden' },
  li: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.lineSoft, minHeight: 58 },
  dl: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: C.page },
  tabbar: { flexDirection: 'row', backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 6, paddingHorizontal: 4 },
  tab: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 2 },
  tabIcon: { paddingVertical: 4, paddingHorizontal: 14, borderRadius: 16 },
  scrim: { flex: 1, backgroundColor: C.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingHorizontal: 20, maxHeight: '88%', gap: 14 },
  grab: { width: 40, height: 5, borderRadius: 3, backgroundColor: C.inputLine, alignSelf: 'center' },
  sheetAct: { marginHorizontal: -20, paddingTop: 12, paddingHorizontal: 20, backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.lineSoft, gap: 10 },
  idWrap: { marginTop: 8, borderRadius: 24, borderWidth: 2, borderColor: 'rgba(255,255,255,0.55)' },
  idcard: { borderRadius: 22, overflow: 'hidden' },
  idVer: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.gold, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10 },
  idUnver: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.7)', borderRadius: 999, paddingVertical: 3, paddingHorizontal: 10 },
  idHint: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(3,43,115,0.85)', paddingVertical: 3, borderBottomLeftRadius: 14, borderBottomRightRadius: 14 },
  idChip: { backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, paddingVertical: 3, paddingHorizontal: 9 },
});
