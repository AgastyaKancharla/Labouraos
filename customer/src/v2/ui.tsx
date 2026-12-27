/**
 * The building blocks of the app in the "Wanted Board" look (owner, 27 Dec 2026; values in the project's
 * "app-new-look-brand-colours-build-values" page): Laboura's own blue, navy, gold and orange, one family of letters in six
 * languages, straight painted lines. No gradients, no shadows, no pills, no pale icon squares.
 * The board, the name plate and the slat are in board.tsx. Screens use these and never raw colours or font names.
 */
import { Children, isValidElement, useContext, useEffect, useState, type ReactNode, type ComponentRef, type Ref } from 'react';
import {
  Alert,
  BackHandler,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { Text } from './words';
import { usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { fonts } from '@/theme';
import { wordsWide } from '@/theme/letterWidths';
import { isV2Connected } from './connected';
import { OnGround, useDark } from './ink';
import { Tight, useKeyboardRoom } from './keyboard';
import { FitScroll, useShowWhen, type Marked } from './fit';
import { t2, tallScript, trText } from './i18n';
import { strongParts } from './i18n/emphasis';
import { ContactDot } from './live/ContactDot';
import { useNav, type V2Params, type V2Route } from './nav';

export type { Marked } from './fit';

const logoMark = require('../../assets/logo-mark.png');

/**
 * The colours, one job each. Blue: a board. Navy: words, lines, name plates, the tab bar. Gold: the ONE main button, the
 * active tab, the painted shadow of a big word. Orange: "this needs you now". Green: done or live. Red: an error or delete.
 */
export const C = {
  navy: '#032267',
  blue: '#035CC4',
  blueDark: '#032267',
  blue100: '#EEF2F8',
  blueLine: '#032267',
  green: '#15805A',
  greenText: '#146B4B',
  green100: '#E6F4EC',
  greenLine: '#15805A',
  /** The lamp of a live board: a light, never words. */
  lamp: '#3DDC84',
  amber100: '#FFF0E0',
  amberLine: '#F56C07',
  amberText: '#032267',
  orange: '#F56C07',
  orange100: '#FFF0E0',
  orangeText: '#9A3F0D',
  red: '#B3202A',
  redText: '#B3202A',
  red100: '#FDF1F1',
  redLine: '#B3202A',
  badge: '#F56C07',
  grey: '#3A4766',
  greyDark: '#3A4766',
  grey100: '#E3E9F2',
  line: '#B8C4DA',
  lineSoft: '#B8C4DA',
  inputLine: '#032267',
  page: '#FFFFFF',
  soft: '#EEF2F8',
  /** A board that is not live, an empty step, a button that cannot be pressed. */
  unlit: '#E3E9F2',
  peg: '#5A6785',
  dots: '#8FA0C2',
  white: '#FFFFFF',
  gold: '#F5C718',
  goldPressed: '#DDB10F',
  cyan: '#0FC2EB',
  /** Second words on a navy plate or a blue board. */
  onHero: '#DCE6F8',
  /** Second words in the page's top, which is white. */
  onHeader: '#3A4766',
  scrim: 'rgba(3,34,103,0.6)',
} as const;

export type Tone = 'blue' | 'green' | 'amber' | 'red' | 'grey' | 'orange' | 'white';

const TONE_BG: Record<Tone, string> = {
  blue: C.blue100,
  green: C.green,
  amber: C.orange,
  red: C.red,
  grey: C.unlit,
  orange: C.orange,
  white: C.white,
};
const TONE_FG: Record<Tone, string> = {
  blue: C.navy,
  green: C.white,
  amber: C.navy,
  red: C.white,
  grey: C.greyDark,
  orange: C.navy,
  white: C.navy,
};
/** The colour of an icon on the page itself (there is no coloured square behind it). */
const TONE_INK: Record<Tone, string> = {
  blue: C.navy,
  green: C.green,
  amber: C.navy,
  red: C.red,
  grey: C.peg,
  orange: C.navy,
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

/** Filled pictures for the tabs and the page's top (24 x 24): <Icon d={solid.home} fill />. */
export const solid = {
  home: 'M12 3 2.5 11h2.7v9.2c0 .4.4.8.8.8h4.2v-6.2h3.6V21H18c.4 0 .8-.4.8-.8V11h2.7z',
  people: 'M5 8a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0zM1.8 21v-1.4c0-3.6 3-6.3 6.8-6.3s6.8 2.7 6.8 6.3V21zM14.5 9.2a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0zM17.2 21v-1.6c0-2-.7-3.8-1.9-5.2.6-.2 1.3-.4 2-.4 2.800 0 5 2.100 5 4.800V21z',
  cal: 'M7 2.5h2v2h6v-2h2v2h2.200c1 0 1.800.8 1.800 1.800V19.200c0 1-.8 1.800-1.800 1.800H4.800C3.800 21 3 20.200 3 19.200V6.300c0-1 .8-1.800 1.800-1.800H7zM5 10v9h14v-9zm3 2.500h3.500V16H8z',
  shop: 'M4.300 3.500h15.400L21.500 9c0 1.500-1 2.700-2.300 3v8.200c0 .4-.4.8-.8.8H14.500v-5.500h-5V21H5.600c-.4 0-.8-.4-.8-.8V12c-1.300-.3-2.300-1.500-2.300-3z',
  me: 'M7.9 7.6a4.1 4.1 0 1 0 8.2 0a4.1 4.1 0 1 0 -8.2 0zM3.800 21v-1.200c0-4 3.600-6.800 8.200-6.800s8.200 2.800 8.200 6.800V21z',
  jobs: 'M8.500 3h7c.6 0 1 .4 1 1v2.500h3.700c1 0 1.800.8 1.800 1.800v10.900c0 1-.8 1.800-1.800 1.800H3.800C2.800 21 2 20.200 2 19.200V8.300c0-1 .8-1.800 1.800-1.800H7.500V4c0-.6.4-1 1-1zm1 2v1.500h5V5z',
  phone: 'M7.200 2.600c.5-.2 1.100 0 1.400.5l1.900 3.500c.3.5.2 1.100-.2 1.500L8.900 9.500c1.200 2.400 3.200 4.400 5.600 5.600l1.400-1.400c.4-.4 1-.5 1.500-.2l3.500 1.900c.5.3.7.9.5 1.400l-.9 2.600c-.3.9-1.200 1.400-2.100 1.300C10.300 19.800 4.200 13.700 3.300 5.600c-.1-.9.4-1.800 1.300-2.100z',
  bell: 'M12 2.500c.7 0 1.200.5 1.200 1.200v.6c2.700.6 4.600 2.900 4.600 5.800v3.600l1.700 2.600c.4.600 0 1.400-.7 1.400H5.200c-.7 0-1.100-.8-.7-1.400l1.700-2.600v-3.600c0-2.900 1.900-5.200 4.600-5.800v-.6c0-.7.5-1.200 1.200-1.200zM9.700 19h4.600c-.2 1.200-1.100 2-2.300 2s-2.100-.8-2.300-2z',
  help: 'M12 2.500a9.500 9.500 0 1 1 0 19 9.500 9.500 0 0 1 0-19zm0 2a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15zm-1.100 9.300c0-1.500.6-2.200 1.500-2.900.7-.5 1-.8 1-1.400 0-.7-.6-1.200-1.400-1.200-.9 0-1.500.5-1.700 1.400l-2-.4c.3-1.800 1.700-2.900 3.700-2.900 2.100 0 3.500 1.200 3.500 3 0 1.300-.6 2-1.500 2.700-.7.5-1 .9-1 1.700zm0 1.200h2.200v2.100h-2.200z',
  back: 'M14.300 4.300 16 6l-6 6 6 6-1.700 1.700L6.600 12z',
  lock: 'M12 2.500c2.600 0 4.700 2.100 4.700 4.700V10h.8c.8 0 1.500.7 1.500 1.500v8c0 .8-.7 1.500-1.500 1.500h-11c-.8 0-1.500-.7-1.500-1.500v-8c0-.8.7-1.500 1.500-1.500h.8V7.200c0-2.600 2.100-4.700 4.700-4.700zm0 2c-1.500 0-2.700 1.200-2.700 2.700V10h5.400V7.200c0-1.500-1.200-2.700-2.700-2.700z',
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

export function Icon({ d, size = 20, color, sw = 2.4, fill = false }: IconProps) {
  const dark = useDark();
  const ink = color ?? (dark ? C.white : C.navy);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      <Path
        d={d}
        stroke={fill ? 'none' : ink}
        strokeWidth={sw}
        fill={fill ? ink : 'none'}
        fillRule={fill ? 'evenodd' : undefined}
        strokeLinecap="butt"
        strokeLinejoin="miter"
      />
    </Svg>
  );
}

/** The Laboura mark. */
export function Logo({ size = 40 }: { size?: number }) {
  return (
    <Image
      source={logoMark}
      accessibilityLabel="Laboura"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.22) }}
    />
  );
}

// ------------------------------------------------------------------ text

export type TxtVariant = 'body' | 'small' | 'tiny' | 'cap' | 'lbl' | 'note' | 'h2' | 'title' | 'big' | 'link' | 'money' | 'sheetT' | 'hs' | 'kicker';

const TXT: Record<TxtVariant, TextStyle> = {
  body: { fontFamily: fonts.body500, fontSize: 16.5, lineHeight: 22, color: C.navy },
  small: { fontFamily: fonts.body500, fontSize: 16, lineHeight: 21, color: C.navy },
  tiny: { fontFamily: fonts.body500, fontSize: 15, lineHeight: 20, color: C.navy },
  cap: { fontFamily: fonts.body500, fontSize: 14, lineHeight: 18, color: C.navy },
  lbl: { fontFamily: fonts.body700, fontSize: 16, lineHeight: 21, color: C.navy },
  note: { fontFamily: fonts.body500, fontSize: 15.5, lineHeight: 21, color: C.grey },
  h2: { fontFamily: fonts.body700, fontSize: 18, lineHeight: 23, color: C.navy },
  title: { fontFamily: fonts.body700, fontSize: 21, lineHeight: 26, color: C.navy },
  big: { fontFamily: fonts.display700, fontSize: 28, lineHeight: 32, color: C.navy },
  link: { fontFamily: fonts.body700, fontSize: 16, lineHeight: 21, color: C.navy, textDecorationLine: 'underline' },
  money: { fontFamily: fonts.display700, fontSize: 22, lineHeight: 26, color: C.navy },
  sheetT: { fontFamily: fonts.body700, fontSize: 22, lineHeight: 27, color: C.navy },
  hs: { fontFamily: fonts.body500, fontSize: 15, lineHeight: 20, color: C.onHero },
  kicker: { fontFamily: fonts.body600, fontSize: 16, lineHeight: 21, color: C.navy },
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
  accessibilityRole?: 'header';
  testID?: string;
  children?: ReactNode;
}

/** Hindi and Kannada letters are taller than English ones: more room between the lines, so nothing is cut off. */
export function tall(lineHeight: number): TextStyle | null {
  return tallScript() ? { lineHeight: Math.round(lineHeight * 1.18) } : null;
}

/** The words of a <Txt> in the app's language, the few that matter most bold: navy on a page, white on a board. */
function weighted(children: ReactNode, muted: boolean | undefined, color: string | undefined, dark: boolean): ReactNode {
  const cut = typeof children === 'string' ? strongParts(children, t2(children)) : null;
  if (!cut) return trText(children);
  const ink = dark || color === C.onHero ? C.white : muted ? C.navy : undefined;
  return [cut[0], <Text key="strong" style={[{ fontFamily: fonts.body700 }, ink ? { color: ink } : null]}>{cut[1]}</Text>, cut[2]];
}

export function Txt({ v = 'body', muted, center, color, w, size, style, numberOfLines, fit, onPress, accessibilityRole, testID, children }: TxtProps) {
  const dark = useDark();
  return (
    <Text
      testID={testID}
      numberOfLines={fit ? 1 : numberOfLines}
      adjustsFontSizeToFit={fit}
      minimumFontScale={fit ? 0.75 : undefined}
      onPress={onPress}
      accessibilityRole={onPress ? 'link' : accessibilityRole}
      style={[
        TXT[v],
        dark ? { color: v === 'note' ? C.onHero : C.white } : null,
        tall(TXT[v].lineHeight ?? 21),
        muted ? { color: dark ? C.onHero : C.grey } : null,
        center ? { textAlign: 'center' } : null,
        w ? { fontFamily: WEIGHT[w] } : null,
        size ? { fontSize: size, lineHeight: Math.round(size * 1.25), ...tall(size * 1.25) } : null,
        color ? { color } : null,
        style,
      ]}
    >
      {weighted(children, muted || v === 'note', v === 'hs' ? C.onHero : color, dark)}
    </Text>
  );
}

/** Bold words inside a sentence (`<b>` in the design). Keeps the colour and size of the text around it. */
export function B({ children, color }: { children?: ReactNode; color?: string }) {
  return <Text style={[{ fontFamily: fonts.body700 }, color ? { color } : null]}>{trText(children)}</Text>;
}

// ------------------------------------------------------------------ layout

interface BoxProps {
  testID?: string;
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
export function Col({ gap = 0, grow, style, testID, children }: BoxProps & { grow?: boolean }) {
  return <View style={[{ flexDirection: 'column', gap, minWidth: 0 }, grow ? { flex: 1 } : null, style]} testID={testID}>{children}</View>;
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

interface HeaderProps {
  /** On a navy plate with white words: a page about one person, a match, a result. */
  plate?: boolean;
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

/**
 * The page's top. White, with the page's name painted big; `plate` puts it on navy. A step of a sign-up shows only its
 * small line and the bar. The logo stands on the pages that have no way back: Home and the first pages.
 */
export function Header({ plate = false, title, sub, kicker, inline = false, back, backTo, backParams, onBack, right, left, progress, logo = !back, children }: HeaderProps) {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const goBack = onBack ?? (backTo ? () => nav.go(backTo, backParams) : nav.back);
  const ink = plate ? C.white : C.navy;
  const top = { backgroundColor: plate ? C.navy : C.white, paddingTop: insets.top + 6 };
  const tight = useContext(Tight);
  const words = title ? t2(title) : '';
  const name = title ? (
    <Text accessibilityRole="header" style={[pageName(words, tight), { color: ink }, tight ? { flex: 1 } : null]} numberOfLines={tight ? 1 : undefined}>
      {words}
    </Text>
  ) : null;
  const bar = plate ? <StatusBar style="light" /> : null;
  if (tight) {
    return (
      <OnGround.Provider value={plate ? 'navy' : 'page'}>
        {bar}
        <View style={[styles.hd, top, { paddingBottom: 4 }]}>
          <Row gap={4}>
            {back ? <IconBtn d={ic.back} label="Back" onPress={goBack} /> : null}
            {name}
          </Row>
        </View>
      </OnGround.Provider>
    );
  }
  const beside = title !== undefined && !back && !kicker && !left && (!right || inline);
  const line = Boolean(back || left || right || kicker) || (logo && !beside);
  return (
    <OnGround.Provider value={plate ? 'navy' : 'page'}>
      {bar}
      <View style={[styles.hd, top, plate ? { paddingBottom: 18 } : null]}>
        {line || beside ? (
          <Row gap={10} style={{ minHeight: 48 }}>
            {back ? <IconBtn d={ic.back} label="Back" onPress={goBack} /> : null}
            {left ? <Row gap={8}>{left}</Row> : null}
            <View style={{ flex: 1 }}>{beside ? name : kicker ? <Txt v="kicker" color={ink}>{kicker}</Txt> : null}</View>
            {right}
            {logo ? <Logo /> : null}
          </Row>
        ) : null}
        {typeof progress === 'number' ? <Bar pct={progress} on={plate ? 'hero' : 'page'} style={{ marginTop: 6 }} /> : null}
        {beside ? null : name ? <View style={{ marginTop: line ? 8 : 0 }}>{name}</View> : null}
        {sub ? <Txt v="small" muted style={{ marginTop: 4 }}>{sub}</Txt> : null}
        {children}
      </View>
    </OnGround.Provider>
  );
}

/** A page's name: painted capitals, smaller when it is a whole sentence. Indian letters have no capitals and stand taller. */
export function pageName(words: string, small = false): TextStyle {
  const size = small ? 24 : words.length <= 14 ? 40 : words.length <= 26 ? 34 : 28;
  if (tallScript()) return { fontFamily: fonts.display800, fontSize: Math.round(size * 0.86), lineHeight: Math.round(size * 0.86 * 1.32) };
  return { fontFamily: fonts.display800, fontSize: size, lineHeight: Math.round(size * 1.06), textTransform: 'uppercase', letterSpacing: 0.3 };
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
  /** Page colour; white unless given. */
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
  const { height } = useWindowDimensions();
  const small = height < SHORT_PHONE && whole;
  // So does every page's top on a short phone: with big letters the page's name and its line took a third of the room.
  const moves = !whole && header != null && header !== false && (Boolean(props?.children) || height < SHORT_PHONE);
  const keyboard = useKeyboardRoom();
  const tight = keyboard === 'tight';
  const pad = tabs || footer ? 24 : 24 + insets.bottom;
  return (
    <View style={{ flex: 1, backgroundColor: bg }} testID={testID}>
      {header ? null : <View style={{ height: insets.top }} />}
      {moves ? null : <Tight.Provider value={tight || small}>{header}</Tight.Provider>}
      <FitScroll
        top={moves ? <Tight.Provider value={tight}>{header}</Tight.Provider> : undefined}
        page={`${title}|${page}`}
        style={{ flex: 1 }}
        contentStyle={[styles.body, { paddingBottom: pad }]}
        whole={whole}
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
    <Between style={{ marginTop: 4, minHeight: 32 }}>
      <Txt v="h2" style={{ flexShrink: 1 }}>{title}</Txt>
      {link ? (
        <Txt v="link" onPress={onLink} style={{ paddingVertical: 10, paddingLeft: 10 }}>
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
    variant === 'focus' ? [styles.cardFocus, { borderColor: edge }] : null,
    variant === 'soft' ? { backgroundColor: C.soft, borderColor: C.soft } : null,
    variant === 'dash' ? { borderStyle: 'dashed', borderColor: C.peg } : null,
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

/** A navy plate: the one thing on the page that needs an answer. Words on it are white by themselves. */
export function Hero({ gap = 12, style, testID, children }: { testID?: string; gap?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return (
    <OnGround.Provider value="navy">
      <View style={[styles.hero, { gap }, style]} testID={testID}>{children}</View>
    </OnGround.Provider>
  );
}

/** A number on a plate with the words that explain it under it. */
export function Glass({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.glass}>
      <Txt v="money" color={C.white}>{value}</Txt>
      <Txt v="tiny" color={C.onHero}>{label}</Txt>
    </View>
  );
}

/** `.panel`: a soft inner box. */
export function Panel({ style, children }: { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return <View style={[{ backgroundColor: C.soft, borderRadius: 4, paddingVertical: 12, paddingHorizontal: 12 }, style]}>{children}</View>;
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
        <Icon d={d} size={24} color={TONE_INK[tone]} />
      ) : null}
      <Col grow>
        <Txt v="tiny" muted>{label}</Txt>
        <Txt v="small" w={700}>{value}</Txt>
      </Col>
    </View>
  );
}

interface NoteProps {
  tone: 'warn' | 'ok' | 'info' | 'bad';
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

/** The message boxes: `.warn` (amber), `.ok` (green), `.info` (blue), `.bad` (red). Text inside takes the box's colour. */
export function Note(props: NoteProps) {
  return (
    <OnGround.Provider value="page">
      <NoteBox {...props} />
    </OnGround.Provider>
  );
}

function NoteBox({ tone, onPress, style, children }: NoteProps) {
  const look = {
    warn: { bg: C.amber100, fg: C.navy },
    ok: { bg: C.green100, fg: C.navy },
    info: { bg: C.soft, fg: C.navy },
    bad: { bg: C.red100, fg: C.redText },
  }[tone];
  const box: StyleProp<ViewStyle> = [styles.note, { backgroundColor: look.bg }, style];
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
export const NOTE_FG = { warn: C.navy, ok: C.navy, info: C.navy, bad: C.redText } as const;

// ------------------------------------------------------------------ pills, tiles

/** Short words are painted in capitals, as on a sign; a longer line stays as it is written. */
export function signCase(words: ReactNode): TextStyle | null {
  return !tallScript() && typeof words === 'string' && words.length <= 22 ? { textTransform: 'uppercase', letterSpacing: 0.9 } : null;
}

/** A status word in a flat box. Orange: it needs you now. Green: done. Red: stopped. */
export function Pill({ tone = 'blue', d, children }: { tone?: Tone; d?: string; children?: ReactNode }) {
  const words = trText(children);
  return (
    <View style={[styles.pill, { backgroundColor: TONE_BG[tone] }]}>
      {d ? <Icon d={d} size={14} color={TONE_FG[tone]} sw={3} /> : null}
      <Text numberOfLines={2} style={[{ fontFamily: fonts.display700, fontSize: 15, lineHeight: 19, color: TONE_FG[tone], flexShrink: 1 }, tall(19), signCase(words)]}>
        {words}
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

/** The place of an icon, a number or a letter in front of a line. No coloured square: the drawing stands on the page. */
export function Tile({ tone = 'blue', small, size, style, children }: { tone?: Tone; small?: boolean; size?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const side = size ?? (small ? 28 : 34);
  const inside = typeof children === 'string' || typeof children === 'number' ? <Text style={{ fontFamily: fonts.display700, fontSize: 24, lineHeight: 28, color: TONE_INK[tone] }}>{children}</Text> : children;
  return <View style={[{ minWidth: side, minHeight: side, alignItems: 'center', justifyContent: 'center' }, style]}>{inside}</View>;
}

/** The colour an icon takes inside a <Tile> of this tone. */
export function tileFg(tone: Tone): string {
  return TONE_INK[tone];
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
    <View style={{ height, borderRadius: 4, backgroundColor: C.soft, borderWidth: 2, borderColor: C.navy, alignItems: 'center', justifyContent: 'center' }}>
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

const BTN: Record<BtnVariant, { bg: string; fg: string; line?: string; down: string }> = {
  primary: { bg: C.gold, fg: C.navy, line: C.navy, down: C.goldPressed },
  green: { bg: C.gold, fg: C.navy, line: C.navy, down: C.goldPressed },
  sec2: { bg: C.white, fg: C.navy, line: C.navy, down: C.soft },
  line: { bg: C.white, fg: C.navy, line: C.navy, down: C.soft },
  white: { bg: C.white, fg: C.navy, line: C.navy, down: C.soft },
  danger: { bg: C.red, fg: C.white, line: C.red, down: '#8E1820' },
  lineDanger: { bg: C.white, fg: C.redText, line: C.red, down: C.red100 },
  ghost: { bg: 'transparent', fg: C.navy, down: 'transparent' },
  dis: { bg: C.unlit, fg: C.greyDark, line: C.unlit, down: C.unlit },
};

export function Btn({ label, onPress, to, params, variant = 'primary', size, d, flex, block, disabled, style, testID }: BtnProps) {
  const nav = useNav();
  const dark = useDark();
  const look = BTN[disabled ? 'dis' : variant];
  const fg = dark && variant === 'ghost' ? C.white : look.fg;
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
        { backgroundColor: pressed ? look.down : look.bg, transform: [{ translateY: pressed ? 2 : 0 }] },
        look.line ? { borderWidth: 2, borderColor: dark ? (pressed ? look.down : look.bg) : look.line } : null,
        size === 'lg' ? { minHeight: 58 } : null,
        small ? { minHeight: 48, paddingVertical: 6, paddingHorizontal: 14, alignSelf: block || flex ? 'stretch' : 'flex-start' } : null,
        variant === 'ghost' ? { minHeight: 48 } : null,
        flex ? { flex: 1 } : null,
        style,
      ]}
    >
      {d ? <Icon d={d} size={20} color={fg} /> : null}
      <Text style={[{ fontFamily: fonts.body700, fontSize: small ? 16.5 : 19, lineHeight: small ? 21 : 24, color: fg, textAlign: 'center', flexShrink: 1 }, tall(small ? 21 : 24), variant === 'ghost' ? { textDecorationLine: 'underline' } : null]}>{t2(label)}</Text>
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
  const dark = useDark();
  const press = onPress ?? (to ? () => nav.go(to, params) : undefined);
  const filled = d === ic.bell ? solid.bell : d === ic.help ? solid.help : d === ic.back ? solid.back : null;
  return (
    <Pressable onPress={press} accessibilityRole="button" accessibilityLabel={t2(label)} style={[styles.ib, d === ic.back ? { marginLeft: -12 } : null, light ? { backgroundColor: C.white, borderWidth: 2, borderColor: C.navy } : null]}>
      <Icon d={filled ?? d} fill={filled !== null} size={24} color={light || !dark ? C.navy : C.white} />
      {dot ? <View style={styles.ibDot} /> : null}
      {badge ? (
        <View style={[styles.badge, { top: 2, right: 0 }]}>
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
  testID?: string;
  children?: ReactNode;
}

/** `.chip` / `.chip.on`: one choice among a few. */
export function Chip({ label, on, onPress, block, center, style, testID, children }: ChipProps) {
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={children ? t2(label) : undefined}
      accessibilityState={{ selected: !!on }}
      style={[styles.chip, on ? { backgroundColor: C.navy } : null, block ? { alignSelf: 'stretch', minHeight: 52 } : null, center ? { justifyContent: 'center' } : null, style]}
    >
      <OnGround.Provider value={on ? 'navy' : 'page'}>{children ?? <Text style={[{ fontFamily: on ? fonts.body700 : fonts.body600, fontSize: 16, lineHeight: 20, color: on ? C.white : C.navy, flexShrink: 1 }, tall(20)]}>{t2(label)}</Text>}</OnGround.Provider>
    </Pressable>
  );
}

/** `.pick`: a square picture choice (work, kind of business). */
export function Pick({ label, d, on, onPress }: { label: string; d?: string; on?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!on }} style={[styles.pick, on ? { backgroundColor: C.navy } : null]}>
      {d ? <Icon d={d} size={28} color={on ? C.white : C.navy} /> : null}
      <Text style={[{ fontFamily: fonts.body600, fontSize: 15, lineHeight: 18, color: on ? C.white : C.navy, textAlign: 'center' }, tall(18)]}>{t2(label)}</Text>
    </Pressable>
  );
}

/** The letter size at which the longest word of a narrow place (a tab, a part of a bar) still fits whole. */
function wordFit(words: string, room: number, max: number, least: number): number {
  return Math.max(least, Math.min(max, Math.floor((room / Math.max(...words.split(' ').map((w) => wordsWide(w, 'text')), 0.1)) * 2) / 2));
}

/** `.seg`: two to four choices in one bar. Four choices with a long word ("Changes", and Kannada) stand two in a row, so that no word breaks on a small phone. */
export function Seg({ options, value, onChange }: { options: readonly string[]; value: string; onChange: (next: string) => void; onDark?: boolean }) {
  const { width, fontScale } = useWindowDimensions();
  const cell = (Math.min(width, 480) - 36) / Math.max(1, options.length) - 10;
  const twoRows = options.length === 4 && options.some((option) => t2(option).split(' ').some((word) => word.length > 6));
  return (
    <View style={[styles.seg, twoRows ? { flexWrap: 'wrap' } : null]}>
      {options.map((option, i) => {
        const on = option === value;
        return (
          <Pressable key={option} onPress={() => onChange(option)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.segBtn, i > 0 && !(twoRows && i === 2) ? { borderLeftWidth: 2 } : null, twoRows ? { flexGrow: 1, flexBasis: '46%' } : null, twoRows && i > 1 ? { borderTopWidth: 2 } : null, on ? styles.segOn : null]}>
            <Text style={{ fontFamily: on ? fonts.body700 : fonts.body600, fontSize: wordFit(t2(option), (twoRows ? cell * 2 : cell) / fontScale, 15.5, 11.5), textAlign: 'center', color: on ? C.white : C.navy }}>{t2(option)}</Text>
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
        <Text style={{ fontFamily: fonts.display800, fontSize: 40, color: C.navy }}>{t2(value)}</Text>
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
      <View testID={red && testID ? `${testID}-red` : undefined} style={[styles.inp, readOnly ? { backgroundColor: C.soft } : null, multiline ? { height: 116, alignItems: 'flex-start', paddingVertical: 10 } : null, red ? styles.inpRed : null]}>
        {prefix ? <Txt v="small" w={600}>{prefix}</Txt> : null}
        <TextInput
          ref={inputRef}
          testID={testID}
          accessibilityLabel={label || placeholder ? t2(label ?? placeholder ?? '') : undefined}
          accessibilityHint={bad ? t2('This still needs an answer') : undefined}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder ? t2(placeholder) : undefined}
          placeholderTextColor="#5A6785"
          keyboardType={keyboardType}
          editable={!readOnly}
          multiline={multiline}
          secureTextEntry={secure}
          maxLength={maxLength}
          onFocus={onFocus}
          style={{ flex: 1, fontFamily: fonts.body600, fontSize: 18, color: C.navy, padding: 0, textAlignVertical: multiline ? 'top' : 'center' }}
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
        <Txt v="small" w={600} style={{ flex: 1, fontSize: 18 }}>{value}</Txt>
        <Icon d="M6 9l6 6 6-6" size={22} color={C.navy} />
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
        <View style={[styles.tick, on ? { backgroundColor: C.navy } : null]}>{on ? <Icon d={ic.check} size={18} color={C.white} sw={3.2} /> : null}</View>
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
  return <Switch value={on} onValueChange={onChange} accessibilityLabel={t2(label)} trackColor={{ false: C.line, true: C.green }} thumbColor={C.white} />;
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
  const look: StyleProp<ViewStyle> = [styles.li, last ? { borderBottomWidth: 0 } : null, total ? { borderTopWidth: 2, borderTopColor: C.navy } : null];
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
      {chevron ? <Icon d={ic.chev} size={18} color={C.navy} sw={2.6} /> : null}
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

/** One line of a rate list: the words, a dotted line, the answer painted beside it. */
export function DL({ k, v }: { k: string; v: string; last?: boolean }) {
  const dark = useDark();
  const long = v.length > 22;
  return (
    <View style={[styles.dl, long ? { flexWrap: 'wrap' } : null]}>
      <Txt v="small" muted style={{ flexShrink: 1 }}>{k}</Txt>
      <View style={[styles.dots, dark ? { borderColor: C.onHero } : null]} />
      <Txt v={long ? 'small' : 'money'} w={long ? 700 : undefined} style={{ textAlign: 'right', flexShrink: 1, maxWidth: long ? '100%' : '70%' }}>{v}</Txt>
    </View>
  );
}

/** `.tl`: one step of a timeline: a dot, a line down to the next step, and the words. */
export function Step({ color = C.blue, last, title, sub, muted, children }: { color?: string; last?: boolean; title?: string; sub?: string; muted?: boolean; children?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ alignItems: 'center' }}>
        <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: color, marginTop: 3 }} />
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
  const track = on === 'page' ? C.unlit : 'rgba(255,255,255,0.3)';
  const fill = color ?? (on === 'page' ? C.blue : C.gold);
  const width = `${Math.max(0, Math.min(100, pct))}%` as const;
  return (
    <View style={[{ height: 6, backgroundColor: track, overflow: 'hidden' }, style]}>
      <View style={{ height: 6, backgroundColor: fill, width }} />
    </View>
  );
}

/** `.slots`: "2 of 3 used" as little bars. `light` = on a light page (`.slots.lt`). */
export function Slots({ used, total = 3, light }: { used: number; total?: number; light?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 8, backgroundColor: i < used ? (light ? C.navy : C.gold) : light ? C.unlit : 'rgba(255,255,255,0.24)' }} />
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
const CONTACT_TAB: TabItem = { key: 'contact', label: 'Contact', d: solid.phone, to: 'X2Help', params: { tab: '1' } };

export const JS_TABS: readonly TabItem[] = [
  { key: 'home', label: 'Home', d: solid.home, to: 'J2Home' },
  { key: 'jobs', label: 'Jobs', d: solid.jobs, to: 'J3Jobs' },
  { key: 'interviews', label: 'Interviews', d: solid.cal, to: 'J5Requests', badge: '1' },
  { key: 'me', label: 'Me', d: solid.me, to: 'J8Me' },
  CONTACT_TAB,
];
export const BIZ_TABS: readonly TabItem[] = [
  { key: 'home', label: 'Home', d: solid.home, to: 'B2Home' },
  { key: 'people', label: 'People', d: solid.people, to: 'B3People' },
  { key: 'hiring', label: 'Interviews', d: solid.cal, to: 'B5Hiring', badge: '2' },
  { key: 'account', label: 'Account', d: solid.shop, to: 'B7Account' },
  CONTACT_TAB,
];
export const REF_TABS: readonly TabItem[] = [
  { key: 'home', label: 'Home', d: solid.home, to: 'R2Home' },
  { key: 'payouts', label: 'Payouts', d: solid.jobs, to: 'R4Payouts' },
  { key: 'me', label: 'Me', d: solid.me, to: 'R6Me' },
  CONTACT_TAB,
];

/**
 * The phone's own back button on a tab: from any tab to Home, from Home out of the app. Without this it went back to what was
 * open before the person logged in, the first page with "Log in" (phone test, 27 Dec 2026).
 */
function useTabBack(kind: 'js' | 'biz' | 'ref', active: string) {
  const nav = useNav();
  const path = usePathname();
  const tabs = kind === 'js' ? JS_TABS : kind === 'biz' ? BIZ_TABS : REF_TABS;
  const home = tabs[0]?.to ?? 'J2Home';
  // A page with tabs that is not itself a tab (Your staff) goes back as always, and so does a page opened on top of a tab.
  const mine = path === `/v2/${tabs.find((tab) => tab.key === active)?.to ?? ''}`;
  useEffect(() => {
    if (!mine || !isV2Connected()) return;
    const listening = BackHandler.addEventListener('hardwareBackPress', () => {
      if (active === 'home') BackHandler.exitApp();
      else nav.replace(home);
      return true;
    });
    return () => listening.remove();
  }, [mine, active, home, nav]);
}

/**
 * `.tabbar`: the bottom tabs. `kind`: job seeker, business or referral partner; `active`: the tab's key.
 * `plain`: no number on a tab (the connected screens: the numbers here are sample values).
 */
export function Tabs({ kind, active, plain = false }: { kind: 'js' | 'biz' | 'ref'; active: string; plain?: boolean }) {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  useTabBack(kind, active);
  const tabs = kind === 'js' ? JS_TABS : kind === 'biz' ? BIZ_TABS : REF_TABS;
  return (
    <View style={[styles.tabbar, { paddingBottom: insets.bottom }]} accessibilityRole="tablist">
      {tabs.map((tab) => {
        const on = tab.key === active;
        return (
          <Pressable key={tab.key} onPress={() => nav.replace(tab.to, tab.params)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={t2(tab.label)} style={[styles.tab, on ? { backgroundColor: C.gold } : null]}>
            <View style={styles.tabIcon}>
              <Icon d={tab.d} fill size={24} color={on ? C.navy : C.white} />
              {tab.badge && !plain ? (
                <View style={[styles.badge, { top: -3, right: 2 }]}>
                  <Text style={styles.badgeText}>{tab.badge}</Text>
                </View>
              ) : null}
              {tab.key === 'contact' && plain ? <ContactDot /> : null}
            </View>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.15} style={[{ fontFamily: on ? fonts.body700 : fonts.body600, fontSize: wordFit(t2(tab.label), (width / tabs.length - 6) / Math.min(fontScale, 1.15), 13, 9.5), lineHeight: 17, color: on ? C.navy : C.white }, tall(17)]}>{t2(tab.label)}</Text>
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

/** The person's or the shop's own name board: at the end of a sign-up and on a result. */
export function IdCard({ kind, verified, name, line1, line2, chips = [], foot, onPress }: IdCardProps) {
  const inside = (
    <OnGround.Provider value="blue">
      <View style={styles.idcard}>
        <View pointerEvents="none" style={styles.idLine} />
        <Between>
          <Txt v="cap" w={700}>{kind}</Txt>
          <Txt v="cap" w={700}>{verified ? 'VERIFIED' : 'Not verified yet'}</Txt>
        </Between>
        <Text style={[pageName(name), { color: C.white }]}>{name}</Text>
        {line1 ? <Txt v="small" w={600}>{line1}</Txt> : null}
        {line2 ? <Txt v="small">{line2}</Txt> : null}
        {chips.map((chip) => <Txt key={chip} v="small">{chip}</Txt>)}
        {foot ? <Row wrap gap={10}>{foot.map((word, i) => <Txt key={i} v="cap">{word}</Txt>)}</Row> : null}
      </View>
    </OnGround.Provider>
  );
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${name}. ${kind}`} style={{ marginTop: 8 }}>
      {inside}
    </Pressable>
  ) : (
    <View style={{ marginTop: 8 }}>{inside}</View>
  );
}

const styles = StyleSheet.create({
  hd: { paddingHorizontal: 16, paddingBottom: 10 },
  body: { paddingTop: 10, paddingHorizontal: 16, gap: 14 },
  cta: { backgroundColor: C.white, borderTopWidth: 2, borderTopColor: C.navy, paddingTop: 12, paddingHorizontal: 16, gap: 8 },
  card: { backgroundColor: C.white, borderWidth: 2, borderColor: C.navy, borderRadius: 5, padding: 14 },
  cardFocus: { borderWidth: 3, padding: 13 },
  hero: { backgroundColor: C.navy, borderRadius: 5, paddingVertical: 16, paddingHorizontal: 18 },
  glass: { flexGrow: 1, minWidth: 0 },
  stat: { flex: 1, minWidth: 0, backgroundColor: C.white, borderWidth: 2, borderColor: C.navy, borderRadius: 5, padding: 12, gap: 2 },
  fact: { paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  note: { borderRadius: 4, paddingVertical: 11, paddingHorizontal: 12 },
  pill: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 5, paddingVertical: 3, paddingHorizontal: 9, borderRadius: 2, maxWidth: '100%' },
  tag: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', paddingVertical: 3, paddingHorizontal: 9, borderRadius: 2, backgroundColor: C.soft, maxWidth: '100%' },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center' },
  bigic: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginTop: 8 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'stretch', minHeight: 54, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 4 },
  ib: { width: 48, height: 48, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  ibDot: { position: 'absolute', top: 9, right: 10, width: 11, height: 11, borderRadius: 6, backgroundColor: C.orange, borderWidth: 2, borderColor: C.white },
  badge: { position: 'absolute', minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: C.orange, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: fonts.body700, fontSize: 12.5, lineHeight: 16, color: C.navy },
  x: { width: 48, height: 48, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  chip: { minHeight: 48, paddingVertical: 6, paddingHorizontal: 14, borderRadius: 4, borderWidth: 2, borderColor: C.navy, backgroundColor: C.white, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6 },
  pick: { minHeight: 84, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 4, borderWidth: 2, borderColor: C.navy, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', gap: 6 },
  seg: { flexDirection: 'row', backgroundColor: C.white, borderWidth: 2, borderColor: C.navy, borderRadius: 4, overflow: 'hidden' },
  segBtn: { flex: 1, minWidth: 0, minHeight: 48, paddingVertical: 4, paddingHorizontal: 4, borderColor: C.navy, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: C.navy },
  inp: { height: 54, borderRadius: 4, borderWidth: 2, borderColor: C.navy, backgroundColor: C.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  inpRed: { borderWidth: 2.5, borderColor: C.red, backgroundColor: C.red100 },
  need: { borderWidth: 2.5, borderColor: C.red, backgroundColor: C.red100, borderRadius: 4, padding: 10 },
  tickRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 12, paddingHorizontal: 12, borderRadius: 4, borderWidth: 2, borderColor: C.navy, backgroundColor: C.white },
  tick: { width: 26, height: 26, borderRadius: 3, borderWidth: 2, borderColor: C.navy, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  list: { borderTopWidth: 2, borderColor: C.navy },
  li: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1.5, borderBottomColor: C.line, minHeight: 58 },
  dots: { flex: 1, minWidth: 12, height: 0, borderBottomWidth: 2, borderStyle: 'dotted', borderColor: C.dots },
  dl: { flexDirection: 'row', alignItems: 'center', columnGap: 10, minHeight: 44, paddingVertical: 4 },
  tabbar: { flexDirection: 'row', backgroundColor: C.navy },
  tab: { flex: 1, minWidth: 0, minHeight: 66, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 2 },
  tabIcon: { paddingHorizontal: 10 },
  scrim: { flex: 1, backgroundColor: C.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.white, borderTopLeftRadius: 5, borderTopRightRadius: 5, borderTopWidth: 2, borderColor: C.navy, paddingTop: 10, paddingHorizontal: 16, maxHeight: '88%', gap: 12 },
  grab: { width: 40, height: 4, backgroundColor: C.navy, alignSelf: 'center' },
  sheetAct: { marginHorizontal: -16, paddingTop: 12, paddingHorizontal: 16, backgroundColor: C.white, borderTopWidth: 2, borderTopColor: C.navy, gap: 10 },
  idcard: { backgroundColor: C.blue, borderRadius: 5, padding: 20, gap: 6 },
  idLine: { position: 'absolute', top: 6, left: 6, right: 6, bottom: 6, borderWidth: 2, borderRadius: 2, borderColor: C.white },
});
