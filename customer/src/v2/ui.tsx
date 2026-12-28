/**
 * The building blocks of the remade app (design "Laboura app redesign prototype", 25 Dec 2026).
 * Each block is one class of the design's own style sheet, so a screen is copied block for block:
 * `.card` is <Card>, `.pill p-green` is <Pill tone="green">, `.btn line sm` is <Btn variant="line" size="sm">.
 * Screens use these and never raw colours or font names.
 */
import { Children, createContext, isValidElement, useContext, useId, useRef, useEffect, useState, type ReactNode, type ComponentRef, type Ref } from 'react';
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
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname } from 'expo-router';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';
import { fonts } from '@/theme';
import { isV2Connected } from './connected';
import { Tight, useKeyboardRoom } from './keyboard';
import { FitScroll, MIN_FIT_TABS, useShowWhen, type Marked } from './fit';
import { t2, tallScript, trText } from './i18n';
import { strongParts } from './i18n/emphasis';
import { ContactDot } from './live/ContactDot';
import { useNav, type V2Params, type V2Route } from './nav';
import { PersonFigure, Pic, ShopFront, type PicName } from './pictures';
import { OLD_ANDROID, SHADOW } from './shadows';
import { Text } from './words';

export type { Marked } from './fit';

const logoMark = require('../../assets/logo-mark.png');
/** The LABOURA name in the logo's own lettering, white (owner, 2 Dec and 28 Dec 2026: the name is never typed in the app's font). */
const wordmarkWhite = require('../../assets/wordmark.png');
const WORDMARK_RATIO = 1200 / 183;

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
  /** Soft fills: what is happening, a chosen chip, the quiet button. */
  tint: '#DDE9FC',
  tintGood: '#DDF3E8',
  tintDue: '#FFF0DE',
  tintRed: '#FDE7E4',
  /** The dashed "add" card. */
  add: '#F7FAFF',
  addLine: '#8FB2E8',
  chev: '#7385A8',
  liveDot: '#17A673',
  liveRing: '#D5F3E6',
  /** The words on an ID card. */
  idInk: '#DCE9FF',
  idKind: '#BFD6FF',
  idWarn: '#FFE27A',
  idGood: '#8FF0C6',
  idFoot: 'rgba(0,14,58,0.34)',
  bluePressed: '#004AA8',
  /** Lines between rows. */
  sep: '#EEF2F9',
} as const;

export { SHADOW } from './shadows';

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
  /** A soft fill under the line (the chosen tab). */
  tint?: string;
}

export function Icon({ d, size = 20, color = C.navy, sw = 2.2, fill = false, tint }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      <Path
        d={d}
        stroke={fill ? 'none' : color}
        strokeWidth={sw}
        fill={fill ? color : (tint ?? 'none')}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** The Laboura mark (white rounded square with the logo). */
export function Logo({ size = 40, plain = false }: { size?: number; /** No white border: the small mark on an ID card. */ plain?: boolean }) {
  return (
    <Image
      source={logoMark}
      accessibilityLabel="Laboura"
      style={plain ? { width: size, height: size, borderRadius: Math.round(size * 0.29) } : { width: size, height: size, borderRadius: Math.round(size * 0.3), borderWidth: 2, borderColor: C.white, backgroundColor: C.white }}
    />
  );
}

/** The name beside the logo, on a blue ground. `height` is the height of its capital letters. */
export function Wordmark({ height = 11 }: { height?: number }) {
  return <Image source={wordmarkWhite} accessibilityLabel="Laboura" resizeMode="contain" style={{ width: Math.round(height * WORDMARK_RATIO), height, flexShrink: 1 }} />;
}

// ------------------------------------------------------------------ text

export type TxtVariant = 'body' | 'small' | 'tiny' | 'cap' | 'lbl' | 'note' | 'h2' | 'title' | 'big' | 'link' | 'money' | 'sheetT' | 'hs' | 'kicker' | 'sec' | 'row' | 'rowSub';

const TXT: Record<TxtVariant, TextStyle> = {
  body: { fontFamily: fonts.body400, fontSize: 15, lineHeight: 21, color: C.navy },
  small: { fontFamily: fonts.body400, fontSize: 15, lineHeight: 21, color: C.navy },
  tiny: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 20, color: C.navy },
  cap: { fontFamily: fonts.body400, fontSize: 12.5, lineHeight: 17, color: C.navy },
  lbl: { fontFamily: fonts.body600, fontSize: 15, lineHeight: 21, color: C.navy },
  note: { fontFamily: fonts.body400, fontSize: 14.5, lineHeight: 21, color: C.grey },
  h2: { fontFamily: fonts.display700, fontSize: 17.5, lineHeight: 23, color: C.navy },
  sec: { fontFamily: fonts.display700, fontSize: 18, lineHeight: 24, color: C.navy },
  row: { fontFamily: fonts.body700, fontSize: 15, lineHeight: 21, color: C.navy, letterSpacing: -0.2 },
  rowSub: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 19, color: C.grey, letterSpacing: -0.1 },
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

/** Inside a soft filled card (`Card variant="focus"`): grey words are a darker grey there, and a note is white. */
const Focus = createContext(false);
/** Inside a card: a card or a list in it gets a thin line and no shadow of its own, so it does not float. */
const InCard = createContext(false);

export function Txt({ v = 'body', muted, center, color, w, size, style, numberOfLines, fit, onPress, testID, children }: TxtProps) {
  const inFocus = useContext(Focus);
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
        // Letters of the Indian scripts must not be pushed into each other.
        TXT[v].letterSpacing && tallScript() ? { letterSpacing: 0 } : null,
        muted ? { color: inFocus ? C.greyDark : C.grey } : inFocus && (v === 'note' || v === 'rowSub') ? { color: C.greyDark } : null,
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
export function Grid({ cols = 2, gap = 10, fill = false, style, children }: BoxProps & { cols?: 2 | 3; /** Two columns with an odd number of boxes: the last takes the whole width, so no hole is left. */ fill?: boolean }) {
  const width = cols === 3 ? '33.3333%' : '50%';
  const shown = Children.toArray(children).filter((child) => typeof child !== 'boolean');
  const lone = fill && shown.length % cols === 1 ? shown.length - 1 : -1;
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', margin: -gap / 2 }, style]}>
      {shown.map((child, i) => (
        <View key={isValidElement(child) ? child.key : i} style={{ width: i === lone ? '100%' : width, padding: gap / 2, alignSelf: 'stretch' }}>
          {child}
        </View>
      ))}
    </View>
  );
}

/** A `Btn` inside `Side` fills its box, and a long word is made a little smaller instead of being broken. */
const InSide = createContext(false);

/**
 * Small buttons and links side by side instead of one under the other: equal width and height, 2 by 2, the odd one out
 * across the whole width. One under the other only with large letters or on a very narrow phone, where a word would break.
 * A child that can draw nothing is left out by the caller, so no hole is left.
 */
export function Side({ children }: { children?: ReactNode }) {
  const { width, fontScale } = useWindowDimensions();
  const one = width < 340 || fontScale > 1.15;
  const shown = Children.toArray(children);
  if (shown.length === 0) return null;
  return (
    <InSide.Provider value>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', margin: -5 }}>
        {shown.map((child, i) => (
          <View key={isValidElement(child) ? child.key : i} style={{ width: one || (i === shown.length - 1 && shown.length % 2 === 1) ? '100%' : '50%', padding: 5 }}>
            {child}
          </View>
        ))}
      </View>
    </InSide.Provider>
  );
}

/** A small link as a light tile, for `Side`. */
export function SideLink({ label, onPress, color = C.blue, testID }: { label: string; onPress: () => void; color?: string; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="link" testID={testID} style={({ pressed }) => [styles.sideLink, pressed ? { backgroundColor: C.soft } : null]}>
      <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8} style={[{ fontFamily: fonts.body600, fontSize: 14.5, lineHeight: 19, color, textAlign: 'center' }, tall(19)]}>
        {t2(label)}
      </Text>
    </Pressable>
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

/**
 * A page that changes its steps under one address (log in, sign-up, add a vacancy): the phone's own Back goes one step back,
 * as the arrow on the page does. Without this it left the whole form (owner, 28 Dec 2026).
 */
function usePhoneBack(onBack: (() => void) | null) {
  const path = usePathname();
  const [own] = useState(path);
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  });
  const listens = onBack !== null && path === own;
  useEffect(() => {
    if (!listens || !isV2Connected()) return;
    const listening = BackHandler.addEventListener('hardwareBackPress', () => {
      latest.current?.();
      return true;
    });
    return () => listening.remove();
  }, [listens]);
}

/** `.hd` + `.sw`: the blue header with the Laboura mark, and the stripe under it. */
export function Header({ title, sub, kicker, inline = false, back, backTo, backParams, onBack, right, left, progress, logo = true, children }: HeaderProps) {
  const nav = useNav();
  const goBack = onBack ?? (backTo ? () => nav.go(backTo, backParams) : nav.back);
  usePhoneBack(back && onBack ? onBack : null);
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
        least={tabs ? MIN_FIT_TABS : undefined}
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
      <Txt v="sec" style={{ flexShrink: 1 }}>{title}</Txt>
      {link ? (
        <Txt v="link" onPress={onLink} style={styles.secLink}>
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
  const fill = tone === 'good' ? C.tintGood : tone === 'due' ? C.tintDue : C.tint;
  const nested = useContext(InCard);
  const look: StyleProp<ViewStyle> = [
    styles.card,
    { gap },
    row ? { flexDirection: 'row', alignItems: 'center', gap: 12 } : null,
    variant === 'plain' ? (nested ? styles.cardFlat : SHADOW.card) : null,
    variant === 'lift' ? SHADOW.lift : null,
    variant === 'flat' ? styles.cardFlat : null,
    variant === 'focus' ? [styles.cardFocus, { backgroundColor: fill }] : null,
    variant === 'soft' ? styles.cardSoft : null,
    variant === 'dash' ? styles.cardDash : null,
    style,
  ];
  const inside = (
    <InCard.Provider value>
      <Focus.Provider value={variant === 'focus'}>{children}</Focus.Provider>
    </InCard.Provider>
  );
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [look, pressed ? { opacity: 0.92 } : null]} testID={testID}>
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

/** `.hero`: the blue (or `.good` green, `.calm` grey) gradient card. Text on it is white: <Txt color="#fff">, <Txt v="hs">. */
export function Hero({ tone, gap = 12, style, children }: { tone?: 'good' | 'calm'; gap?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const colors: readonly [string, string] = tone === 'good' ? [C.green, '#0B4F37'] : tone === 'calm' ? ['#3B4A6B', '#1B2745'] : [C.blue, C.navy];
  return (
    <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, { gap }, style]}>
      <Focus.Provider value={false}>{children}</Focus.Provider>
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
      <Txt v="big" style={[styles.statValue, tall(28)]}>{value}</Txt>
      <Txt v="tiny" muted w={600} style={[styles.statLabel, tall(18)]}>{label}</Txt>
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

/** `.fact`: a picture or an icon tile with a small label and a value. */
export function Fact({ label, value, d, tone = 'blue', pic }: { label: string; value: string; d?: string; tone?: Tone; pic?: PicName }) {
  return (
    <View style={styles.fact}>
      {d || pic ? <TileIcon d={d} pic={pic} tone={tone} size={36} /> : null}
      <Col grow>
        <Txt v="tiny" muted style={[styles.factLabel, tall(18)]}>{label}</Txt>
        <Txt v="small" w={700} style={tall(20) ?? { lineHeight: 20 }}>{value}</Txt>
      </Col>
    </View>
  );
}

/** The message boxes: `.warn` (amber), `.ok` (green), `.info` (blue), `.bad` (red). Text inside takes the box's colour. */
export function Note({ tone, onPress, style, children }: { tone: 'warn' | 'ok' | 'info' | 'bad'; onPress?: () => void; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const inFocus = useContext(Focus);
  const look = {
    warn: { bg: C.amber100, fg: C.amberText },
    ok: { bg: C.green100, fg: C.greenText },
    info: { bg: C.tint, fg: '#24345A' },
    bad: { bg: C.red100, fg: '#7A1219' },
  }[tone];
  const box: StyleProp<ViewStyle> = [styles.note, { backgroundColor: inFocus ? C.white : look.bg }, style];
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

/** The dot and its ring of a `Pill dot`: this is on right now, and there is nothing to do. */
const DOT: Partial<Record<Tone, readonly [string, string]>> = {
  green: [C.liveDot, C.liveRing],
  grey: ['#8A97B4', '#E6EBF4'],
  blue: [C.blue, '#D6E4FA'],
  amber: ['#E0A800', '#FFF1BF'],
};

/** `.pill p-*`: a status word. With `dot`: no fill, a round dot and the word. */
export function Pill({ tone = 'blue', d, dot = false, children }: { tone?: Tone; d?: string; dot?: boolean; children?: ReactNode }) {
  const [mark, ring] = DOT[tone] ?? [TONE_FG[tone], TONE_BG[tone]];
  return (
    <View style={[styles.pill, dot ? styles.pillDot : { backgroundColor: TONE_BG[tone] }]}>
      {dot ? (
        <View style={[styles.dotRing, { backgroundColor: ring }]}>
          <View style={[styles.dotMark, { backgroundColor: mark }]} />
        </View>
      ) : d ? (
        <Icon d={d} size={14} color={TONE_FG[tone]} sw={3} />
      ) : null}
      <Text numberOfLines={tallScript() ? 2 : 1} style={{ fontFamily: fonts.body700, fontSize: dot ? 13 : 13.5, color: TONE_FG[tone], flexShrink: 1 }}>
        {trText(children)}
      </Text>
    </View>
  );
}

/** `.tag`: a grey fact chip (never a status). */
export function Tag({ children, bg, fg }: { children?: ReactNode; bg?: string; fg?: string }) {
  return (
    <View style={[styles.tag, bg ? { backgroundColor: bg } : null]}>
      <Text numberOfLines={1} style={{ fontFamily: fonts.body600, fontSize: 14, color: fg ?? C.greyDark }}>
        {trText(children)}
      </Text>
    </View>
  );
}

/** The soft fill of a tile; the pictures' own tiles are the same colours. */
const TILE_BG: Record<Tone, string> = {
  blue: C.blue100,
  green: C.tintGood,
  amber: C.amber100,
  orange: C.tintDue,
  red: C.tintRed,
  grey: C.grey100,
  white: TONE_BG.white,
};

/** `.tile t-*`: a coloured square that holds an icon, a number or a letter. `small` = `.tile.s`. */
export function Tile({ tone = 'blue', small, size, style, children }: { tone?: Tone; small?: boolean; size?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const side = size ?? (small ? 38 : 44);
  const inFocus = useContext(Focus);
  const inside = typeof children === 'string' || typeof children === 'number' ? <Text style={{ fontFamily: fonts.body700, fontSize: 18, color: TONE_FG[tone] }}>{children}</Text> : children;
  // on a focus card the soft fill of the tile would be the card's own colour, and the tile would be lost
  return <View style={[{ width: side, height: side, borderRadius: Math.round(side * 0.29), backgroundColor: inFocus ? C.white : TILE_BG[tone], alignItems: 'center', justifyContent: 'center' }, style]}>{inside}</View>;
}

/** The colour an icon takes inside a <Tile> of this tone. */
export function tileFg(tone: Tone): string {
  return TONE_FG[tone];
}

/** A line icon that has a picture. Keyed by the icon's own path, so no page has to change. */
const TILE_PIC = new Map<string, PicName>([
  [ic.cal, 'calendar'], [ic.users, 'team'], [ic.user, 'person'], [ic.briefcase, 'work'], [ic.rupee, 'rupee'],
  [ic.shield, 'shield'], [ic.help, 'help'], [ic.chat, 'chat'], [ic.bell, 'alerts'], [ic.doc, 'document'],
  [ic.lock, 'privacy'], [ic.trash, 'delete'], [ic.pin, 'place'], [ic.search, 'find'], [ic.clock, 'clock'],
  [ic.warn, 'warning'], [ic.share, 'mail'], [ic.phone, 'phone'], [ic.mail, 'mail'], [ic.pause, 'pause'],
  [ic.camera, 'camera'], [ic.star, 'star'], [ic.check, 'done'], [ic.menu, 'all'],
  // drawn in other files with their own paths:
  ['M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M10 20v-5h4v5', 'shop'],
  ['M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1z', 'talk'],
  ['M6 13a6 6 0 1 1 12 0v6H6zM4 19h16', 'kitchen'],
  ['M4 5h10M9 3v2M6 5c1 4 4 7 8 8M12 5c-1 4-4 7-8 8', 'language'],
  ['M12 8v5M12 16h.01M12 3l9 16H3z', 'warning'],
  ['M5 6h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM3 10h18', 'bank'],
  ['M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5', 'payouts'],
  ['M12 3v2M12 19v2M5 12H3M21 12h-2M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'clock'],
  ['M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 0-3 2-3 5s1 4 3 4v9', 'restaurant'],
  ['M3 11l9-7 9 7M5 10v10h14V10', 'home'],
  // the two ID card drawings of the job seeker's steps:
  ['M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7 10h4M7 14h6', 'idcard'],
  ['M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM8.5 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM13 10h5M13 13h4M5 16h7', 'idcard'],
]);

export const tilePic = (d: string): PicName | null => TILE_PIC.get(d) ?? null;

/** The square at the start of a row or card: the picture when the icon has one, else the icon on its tile. */
export function TileIcon({ d, pic, tone = 'blue', size = 44, sw = 2 }: { d?: string; pic?: PicName; tone?: Tone; size?: number; sw?: number }) {
  const name = pic ?? (d ? tilePic(d) : null);
  if (name && size >= 36) return <Pic name={name} size={size} quiet={tone === 'grey'} tile={name === 'find' ? 'B' : undefined} />;
  return (
    <Tile tone={tone} size={size}>
      {d ? <Icon d={d} size={Math.round(size * 0.48)} color={tileFg(tone)} sw={sw} /> : null}
    </Tile>
  );
}

/** `.num`: the round step number. `quiet` = `.num.q`. */
export function Num({ quiet, children }: { quiet?: boolean; children?: ReactNode }) {
  return (
    <View style={[styles.num, quiet ? { backgroundColor: C.blue100 } : null]}>
      <Text style={{ fontFamily: fonts.display700, fontSize: 14, color: quiet ? C.blue : C.white }}>{children}</Text>
    </View>
  );
}

/** `.bigic`: the big round icon of a result ("Paid", "You're verified"): a solid circle in a pale one. */
export function BigIcon({ bg, d, color, children }: { bg: string; d?: string; color?: string; children?: ReactNode }) {
  const gold = bg === C.amber100;
  return (
    <View style={[styles.bigic, { backgroundColor: bg }]}>
      {d ? (
        <View style={[styles.bigicIn, { backgroundColor: gold ? C.gold : (color ?? C.navy) }]}>
          <Icon d={d} size={32} color={gold ? C.navy : C.white} sw={3} />
        </View>
      ) : (
        children
      )}
    </View>
  );
}

/** The drawn head-and-shoulders picture that stands for a person's photo. */
export function Avatar({ w = 56, h = 56, radius = 16, bg = '#CFE4FF', ring, uri, style }: { w?: number; h?: number; radius?: number; bg?: string; fg?: string; ring?: string; /** The person's own photo; the drawn figure stays when there is none or it does not load. */ uri?: string | null; style?: StyleProp<ViewStyle> }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <View style={[{ width: w, height: h, borderRadius: radius, backgroundColor: bg, alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' }, ring ? { borderWidth: 2.5, borderColor: ring } : null, style]}>
      {uri && broken !== uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setBroken(uri)} accessibilityIgnoresInvertColors testID="own-photo" />
      ) : (
        <PersonFigure width={w * 0.86} height={h * 0.8} />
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
  sec2: { bg: C.tint, fg: C.blue },
  line: { bg: C.white, fg: C.blue, line: C.blueLine },
  white: { bg: C.white, fg: C.blue },
  green: { bg: C.green, fg: C.white },
  danger: { bg: C.red, fg: C.white },
  lineDanger: { bg: C.white, fg: C.redText, line: '#EDB9BC' },
  ghost: { bg: 'transparent', fg: C.blue },
  dis: { bg: '#E4EAF5', fg: '#4A5878' },
};

export function Btn({ label, onPress, to, params, variant = 'primary', size, d, flex, block, disabled, style, testID }: BtnProps) {
  const nav = useNav();
  const shape: BtnVariant = disabled ? 'dis' : variant;
  const look = BTN[shape];
  const press = disabled ? undefined : (onPress ?? (to ? () => nav.go(to, params) : undefined));
  const small = size === 'sm';
  const inSide = useContext(InSide);
  return (
    <Pressable
      onPress={press}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      testID={testID}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: look.bg, opacity: pressed && !disabled ? (shape === 'primary' || shape === 'line' ? 1 : shape === 'green' || shape === 'danger' ? 0.88 : 0.85) : 1 },
        shape === 'primary' ? [SHADOW.btn, pressed ? { backgroundColor: C.bluePressed } : null] : null,
        shape === 'green' || shape === 'danger' ? SHADOW.btnDark : null,
        shape === 'line' && pressed ? { backgroundColor: C.soft } : null,
        look.line ? { borderWidth: 1.5, borderColor: look.line } : null,
        size === 'lg' ? { minHeight: 58 } : null,
        small ? { minHeight: 46, borderRadius: 13, paddingVertical: 6, paddingHorizontal: flex ? 8 : 14, alignSelf: block || flex ? 'stretch' : 'flex-start' } : null,
        variant === 'ghost' ? { minHeight: 44 } : null,
        inSide ? { flexGrow: 1, alignSelf: 'stretch', paddingHorizontal: 10 } : null,
        flex ? { flex: 1 } : null,
        style,
      ]}
    >
      {d ? <Icon d={d} size={18} color={look.fg} /> : null}
      <Text
        // Two small buttons side by side: a long word is made a little smaller, never broken in the middle.
        numberOfLines={inSide ? 3 : small && flex ? 2 : undefined}
        adjustsFontSizeToFit={inSide || (small && flex)}
        minimumFontScale={inSide || (small && flex) ? 0.85 : undefined}
        style={{ fontFamily: fonts.body700, fontSize: size === 'lg' ? 17 : small ? 15 : 16, color: look.fg, textAlign: 'center', flexShrink: 1 }}
      >
        {t2(label)}
      </Text>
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
      <Icon d={d} size={21} color={light ? C.blue : C.white} sw={2.2} />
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
  /** A picture before the words. */
  pic?: PicName;
  /** Two chips stand in a row: on a small phone, or with large text, the picture steps aside so no word breaks. */
  half?: boolean;
}

/** `.chip` / `.chip.on`: one choice among a few. */
export function Chip({ label, on, onPress, block, center, style, children, pic, half }: ChipProps) {
  const { width, fontScale } = useWindowDimensions();
  const shown = pic && !(half && (width < 340 || width / fontScale < 300)) ? pic : null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={children ? t2(label) : undefined}
      accessibilityState={{ selected: !!on }}
      style={[styles.chip, on ? { borderColor: C.blue, backgroundColor: C.tint } : null, block ? { alignSelf: 'stretch', minHeight: 52, borderRadius: 14 } : null, center ? { justifyContent: 'center' } : null, shown ? { paddingHorizontal: 10, gap: 8 } : null, style]}
    >
      {shown ? <Pic name={shown} size={half ? 32 : 36} /> : null}
      {children ?? <Text style={{ fontFamily: on ? fonts.body700 : fonts.body600, fontSize: 15, color: on ? C.blue : C.navy, flexShrink: 1 }}>{t2(label)}</Text>}
    </Pressable>
  );
}

/** `.pick`: a square picture choice (work, kind of business). */
export function Pick({ label, d, on, onPress }: { label: string; d?: string; on?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!on }} style={[styles.pick, on ? { borderColor: C.blue, backgroundColor: '#EAF2FF' } : null]}>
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
            <Text style={{ fontFamily: on ? fonts.body700 : fonts.body600, fontSize: 14.5, textAlign: 'center', color: on ? C.blue : onDark ? C.white : C.greyDark }}>{t2(option)}</Text>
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
  const [focused, setFocused] = useState(false);
  return (
    <View ref={spot} collapsable={false} style={{ gap: 6 }}>
      {label ? <Txt v="lbl" color={red ? C.redText : undefined} style={[styles.fieldLabel, tall(20)]}>{label}</Txt> : null}
      <View testID={red && testID ? `${testID}-red` : undefined} style={[styles.inp, focused && !readOnly ? { borderColor: C.blue } : null, readOnly ? { backgroundColor: C.soft } : null, multiline ? { height: 110, alignItems: 'flex-start', paddingVertical: 10 } : null, red ? styles.inpRed : null]}>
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
          onFocus={() => {
            setFocused(true);
            onFocus?.();
          }}
          onBlur={() => setFocused(false)}
          style={{ flex: 1, minWidth: 0, fontFamily: fonts.body500, fontSize: 16, color: readOnly ? C.greyDark : C.navy, padding: 0, textAlignVertical: multiline ? 'top' : 'center' }}
        />
      </View>
      {wrong ? <Txt v="tiny" color={C.redText} w={600} testID={testID ? `${testID}-wrong` : undefined}>{wrong}</Txt> : null}
    </View>
  );
}

/** An open drop-down: its choices as chips three in a row, on a soft card (owner, 28 Dec 2026). */
function ChoiceBox({ children }: { children?: ReactNode }) {
  return (
    <View style={[{ backgroundColor: C.white, borderRadius: 18, padding: 10 }, SHADOW.card]}>
      <Grid cols={3} gap={8}>
        {children}
      </Grid>
    </View>
  );
}

/** A `<select>` of the design: the picked value in a field; a tap shows the choices as chips under it. */
export function Select({ label, options, value, onChange, open, onToggle, bad = false }: { bad?: Marked; label?: string; options: readonly string[]; value: string; onChange: (next: string) => void; open: boolean; onToggle: () => void }) {
  return (
    <Col gap={6}>
      {label ? <Txt v="lbl" color={bad ? C.redText : undefined} style={[styles.fieldLabel, tall(20)]}>{label}</Txt> : null}
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityLabel={label ? `${t2(label)}: ${t2(value)}` : t2(value)} style={[styles.inp, bad ? styles.inpRed : null]}>
        <Txt v="small" w={500} style={{ flex: 1, fontSize: 16 }}>{value}</Txt>
        <Icon d="M6 9l6 6 6-6" size={18} color={C.grey} />
      </Pressable>
      {open ? (
        <ChoiceBox>
          {options.map((option) => (
            <Chip
              key={option}
              label={option}
              on={option === value}
              onPress={() => {
                onChange(option);
                onToggle();
              }}
              center
              style={{ alignSelf: 'stretch', paddingHorizontal: 4 }}
            />
          ))}
        </ChoiceBox>
      ) : null}
    </Col>
  );
}

/** The twelve months, three in a row over the whole page: under the Day, Month and Year boxes, not squeezed into the middle one. */
export function MonthGrid({ months, value, onPick }: { months: readonly string[]; value: string; onPick: (month: string) => void }) {
  return (
    <ChoiceBox>
      {months.map((month) => (
        <Chip key={month} label={month} on={month === value} onPress={() => onPick(month)} center style={{ alignSelf: 'stretch', paddingHorizontal: 4 }} />
      ))}
    </ChoiceBox>
  );
}

/** `.tick` in a row: a box to tick with its sentence (a permission). `warn` shows "Please tick this to continue". */
export function Tick({ on, onPress, warn, warnText = 'Please tick this to continue', children }: { on: boolean; onPress: () => void; warn?: boolean; warnText?: string; children?: ReactNode }) {
  const spot = useShowWhen(warn === true);
  return (
    <Col gap={4}>
      <Pressable ref={spot} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={[styles.tickRow, on ? styles.tickRowOn : null, warn ? { borderColor: C.red } : null]}>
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
export function List({ style, flat = false, children }: { style?: StyleProp<ViewStyle>; /** A list inside a card: a thin line round it, no shadow. */ flat?: boolean; children?: ReactNode }) {
  const nested = useContext(InCard);
  return (
    <View style={[styles.list, flat || nested ? styles.listFlat : OLD_ANDROID ? styles.listFlat : SHADOW.card, style]}>
      <Focus.Provider value={false}>{children}</Focus.Provider>
    </View>
  );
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
            {title ? <Txt v="row">{title}</Txt> : null}
            {sub ? <Txt v="rowSub">{sub}</Txt> : null}
          </>
        )}
      </Col>
      {right}
      {chevron ? <Icon d={ic.chev} size={20} color={C.chev} sw={2.4} /> : null}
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
      <Txt v="small" muted size={14.5}>{k}</Txt>
      <Txt v="small" w={700} style={{ textAlign: 'right', flexShrink: 1 }}>{v}</Txt>
    </View>
  );
}

/** The soft ring round a step's dot; a grey dot has none. */
const STEP_RING: Readonly<Record<string, string>> = { [C.green]: C.liveRing, [C.blue]: '#D6E4FA', [C.orange]: '#FFE3CC' };

/** `.tl`: one step of a timeline: a dot, a line down to the next step, and the words. */
export function Step({ color = C.blue, last, title, sub, muted, children }: { color?: string; last?: boolean; title?: string; sub?: string; muted?: boolean; children?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ alignItems: 'center' }}>
        <View style={[styles.stepRing, { backgroundColor: STEP_RING[color] ?? 'transparent' }]}>
          <View style={[styles.stepDot, { backgroundColor: color }]} />
        </View>
        {last ? null : <View style={{ width: 2, flex: 1, backgroundColor: C.line, marginTop: 3 }} />}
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
  /** The chosen tab's icon has a soft fill: only for a drawing that closes. */
  soft?: boolean;
}

/** The last tab of everyone (owner, 27 Dec 2026): answers, the chat and our number, always one tap away. */
const CONTACT_TAB: TabItem = { key: 'contact', label: 'Contact', d: 'M4 14v-2a8 8 0 0 1 16 0v2M4 13h3v6H5.500A1.500 1.500 0 0 1 4 17.500zM20 13h-3v6h1.500a1.500 1.500 0 0 0 1.500-1.500zM18 19c0 1.700-1.800 2.200-4.500 2.200', to: 'X2Help', params: { tab: '1' } };

export const JS_TABS: readonly TabItem[] = [
  { key: 'home', label: 'Home', d: ic.home, to: 'J2Home', soft: true },
  { key: 'jobs', label: 'Jobs', d: ic.search, to: 'J3Jobs', soft: true },
  { key: 'interviews', label: 'Interviews', d: ic.chat, to: 'J5Requests', badge: '1', soft: true },
  { key: 'me', label: 'Me', d: ic.user, to: 'J8Me', soft: true },
  CONTACT_TAB,
];
export const BIZ_TABS: readonly TabItem[] = [
  { key: 'home', label: 'Home', d: ic.home, to: 'B2Home', soft: true },
  { key: 'people', label: 'People', d: ic.users, to: 'B3People', soft: true },
  { key: 'hiring', label: 'Interviews', d: ic.cal, to: 'B5Hiring', badge: '2', soft: true },
  { key: 'account', label: 'Account', d: ic.user, to: 'B7Account', soft: true },
  CONTACT_TAB,
];
export const REF_TABS: readonly TabItem[] = [
  { key: 'home', label: 'Home', d: ic.home, to: 'R2Home', soft: true },
  { key: 'payouts', label: 'Payouts', d: ic.rupee, to: 'R4Payouts' },
  { key: 'me', label: 'Me', d: ic.user, to: 'R6Me', soft: true },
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
  useTabBack(kind, active);
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const tabs = kind === 'js' ? JS_TABS : kind === 'biz' ? BIZ_TABS : REF_TABS;
  return (
    <View style={[styles.tabbar, { paddingBottom: 8 + insets.bottom }]} accessibilityRole="tablist">
      {tabs.map((tab) => {
        const on = tab.key === active;
        return (
          <Pressable key={tab.key} onPress={() => nav.replace(tab.to, tab.params)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={t2(tab.label)} style={styles.tab}>
            <View style={styles.tabIcon}>
              <Icon d={tab.d} size={26} color={on ? C.blue : C.grey} sw={2} tint={on && tab.soft ? '#CFE0FA' : undefined} />
              {tab.badge && !plain ? (
                <View style={[styles.badge, { top: -3, right: -2 }]}>
                  <Text style={styles.badgeText}>{tab.badge}</Text>
                </View>
              ) : null}
              {tab.key === 'contact' && plain ? <ContactDot /> : null}
            </View>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[{ fontFamily: on ? fonts.body700 : fonts.body600, fontSize: 12.5, lineHeight: 17, color: on ? C.blue : C.grey }, tall(17)]}>{t2(tab.label)}</Text>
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

/** The blue of every Laboura ID card, and the stripe on top of it. */
export const ID_GRADIENT = { colors: ['#021C4D', '#0B4FB4', '#1467D6'], locations: [0, 0.78, 1], start: { x: 0, y: 0.25 }, end: { x: 1, y: 0.75 } } as const;
export const ID_STRIPE = { colors: [C.gold, C.orange, C.cyan], start: { x: 0, y: 0 }, end: { x: 1, y: 0 } } as const;

/** One look for every Laboura ID card (job seeker, business, partner, the end of a sign-up). */
export const idLook = StyleSheet.create({
  wrap: { marginTop: 8, borderRadius: 21.5, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.32)', ...SHADOW.id },
  card: { borderRadius: 20, overflow: 'hidden' },
  stripe: { height: 5 },
  body: { paddingTop: 13, paddingHorizontal: 15, gap: 12 },
  /** A card with no bottom band keeps its space under the words. */
  bodyEnd: { paddingBottom: 14 },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  mark: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  kind: { fontFamily: fonts.body600, fontSize: 11, letterSpacing: 1, color: '#D2E2FF', flexShrink: 1 },
  /** With `kind`, for Hindi, Kannada and the other tall scripts. */
  kindTall: { letterSpacing: 0, fontSize: 12 },
  /** The gold seal and "Verified" beside it. */
  verified: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  verifiedText: { fontFamily: fonts.body700, fontSize: 13, letterSpacing: 0.3, color: '#FFE88F', flexShrink: 1 },
  notYet: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%' },
  notYetDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.gold },
  notYetText: { fontFamily: fonts.body600, fontSize: 12, color: C.idWarn, flexShrink: 1 },
  mid: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  /** The frame round the face or the shop: two thin lines, gold once verified. */
  frame: { borderRadius: 15, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.92)', padding: 1.5, overflow: 'hidden' },
  frameGold: { borderColor: '#F5C518' },
  photo: { borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.92)', overflow: 'hidden', backgroundColor: '#CFE4FF', alignItems: 'center', justifyContent: 'flex-end' },
  photoGold: { borderColor: '#FFE27A' },
  /** The thin line just inside the card's edge. */
  inner: { position: 'absolute', top: 9, left: 5, right: 5, bottom: 5, borderRadius: 15, borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)' },
  hint: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(3,43,115,0.85)', paddingVertical: 3, paddingHorizontal: 2 },
  hintText: { fontFamily: fonts.body700, fontSize: 11, color: C.white, textAlign: 'center' },
  words: { flex: 1, minWidth: 0, gap: 1 },
  name: { fontFamily: fonts.display800, fontSize: 24, lineHeight: 28, color: C.white, marginTop: -2 },
  line1: { fontFamily: fonts.body600, fontSize: 14.5, lineHeight: 20, color: C.white },
  line2: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 20, color: '#E9F1FF' },
  fact: { fontFamily: fonts.body600, fontSize: 13.5, lineHeight: 20, color: '#E9F1FF' },
  factGood: { color: C.idGood },
  foot: { marginTop: 1, marginHorizontal: -15, paddingHorizontal: 15, paddingVertical: 9, minHeight: 38, backgroundColor: C.idFoot, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, rowGap: 2 },
  footText: { fontFamily: fonts.body600, fontSize: 13, color: C.white, flexShrink: 1 },
});

/** The fine engraved lines on a card: a rosette in the corner and a band of waves. Worked out once, drawn in white at 6 %. */
const GUILLOCHE: readonly string[] = (() => {
  const path = (n: number, at: (t: number) => readonly [number, number]) =>
    Array.from({ length: n + 1 }, (_, i) => at(i / n).map((v) => v.toFixed(1)).join(' ')).reduce((d, p, i) => `${d}${i ? 'L' : 'M'}${p}`, '');
  const rosette = [0, 1, 2, 3, 4].map((k) =>
    path(240, (t) => {
      const a = t * Math.PI * 2;
      const r = 78 - k * 9 + 9 * Math.sin(12 * a + k * 1.3);
      return [318 + r * Math.cos(a), 70 + r * Math.sin(a)];
    }),
  );
  const waves = [0, 1, 2, 3, 4, 5].map((k) => path(120, (t) => [t * 360, 190 + k * 5 + 14 * Math.sin(t * Math.PI * 5 + k * 0.55)]));
  return [...rosette, ...waves];
})();

/** The blue surface of an ID card: the stripe, a soft light across it, the fine lines and a thin inner line. */
export function IdFace({ children }: { children: ReactNode }) {
  return (
    <LinearGradient {...ID_GRADIENT} style={idLook.card}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.09)', 'rgba(255,255,255,0)']} locations={[0.22, 0.44, 0.66]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.7 }} style={StyleSheet.absoluteFill} />
        <Svg width="100%" height="100%" viewBox="0 0 360 240" preserveAspectRatio="xMidYMid slice">
          {GUILLOCHE.map((d) => (
            <Path key={d} d={d} stroke="#FFFFFF" strokeOpacity={0.065} strokeWidth={0.8} fill="none" />
          ))}
        </Svg>
        <View style={idLook.inner} />
      </View>
      <LinearGradient {...ID_STRIPE} style={idLook.stripe} />
      {children}
    </LinearGradient>
  );
}

/** A small scalloped gold seal with a navy tick: the mark of a checked ID. Laboura's own, not like any government mark. */
export function Seal({ size = 22 }: { size?: number }) {
  const gold = `seal${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const edge = Array.from({ length: 14 }, (_, i) => {
    const at = (turn: number, r: number) => `${(12 + r * Math.cos(turn)).toFixed(2)} ${(12 + r * Math.sin(turn)).toFixed(2)}`;
    const step = (Math.PI * 2) / 14;
    return `${i ? '' : `M${at(0, 10.4)}`}Q${at((i + 0.5) * step, 13.3)} ${at((i + 1) * step, 10.4)}`;
  }).join('');
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Defs>
        <SvgGradient id={gold} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FFE27A" />
          <Stop offset="0.5" stopColor="#FFCC00" />
          <Stop offset="1" stopColor="#E0A100" />
        </SvgGradient>
      </Defs>
      <Path d={`${edge}Z`} fill={`url(#${gold})`} />
      <Circle cx={12} cy={12} r={8} fill="none" stroke="#FFF4BF" strokeWidth={0.8} />
      <Path d="M7.8 12.3l2.9 2.9 5.5-5.9" stroke={C.navy} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** The top right corner of a card: the seal and "Verified", or a dot and the words for where the check stands. */
export function IdState({ verified, word = 'Not verified yet', testID }: { verified: boolean; /** While not verified. */ word?: string; testID?: string }) {
  return verified ? (
    <View style={idLook.verified} testID={testID} accessible accessibilityLabel={t2('VERIFIED')}>
      <Seal />
      <Text style={idLook.verifiedText}>{t2('Verified')}</Text>
    </View>
  ) : (
    <View style={idLook.notYet} testID={testID}>
      <View style={idLook.notYetDot} />
      <Text style={idLook.notYetText}>{t2(word)}</Text>
    </View>
  );
}

/** The person's picture in its frame. */
export function IdPhoto({ verified, uri }: { verified: boolean; uri?: string | null }) {
  return (
    <View style={[idLook.frame, verified ? idLook.frameGold : null]}>
      <Avatar w={79} h={95} radius={12} uri={uri} style={[idLook.photo, verified ? idLook.photoGold : null]} />
    </View>
  );
}

/** A shop front in the same frame, on a business's card. */
export function IdShop({ verified, uri = null, children }: { verified: boolean; /** The owner's own shop photo; it shows only in his app. */ uri?: string | null; children?: ReactNode }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <View style={[idLook.frame, verified ? idLook.frameGold : null]}>
      <View style={[idLook.photo, { width: 86, height: 86 }, verified ? idLook.photoGold : null]}>
        {uri && uri !== broken ? <Image source={{ uri }} style={{ width: 86, height: 86 }} resizeMode="cover" onError={() => setBroken(uri)} accessibilityIgnoresInvertColors /> : <ShopFront size={84} />}
      </View>
      {children}
    </View>
  );
}

interface IdCardProps {
  /** The small capitals after "Laboura": JOB SEEKER ID, BUSINESS ID, PARTNER ID. */
  kind: string;
  verified: boolean;
  name: string;
  line1?: string;
  line2?: string;
  /** The small facts under the area ("Wants ₹16,000", "Day · Full time"). */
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
    <IdFace>
      <View style={[idLook.body, foot ? null : idLook.bodyEnd]}>
        <View style={idLook.top}>
          <View style={idLook.mark}>
            <Logo size={24} plain />
            <Wordmark />
            <Text style={[idLook.kind, tallScript() ? idLook.kindTall : null]}>{kind}</Text>
          </View>
          <IdState verified={verified} />
        </View>
        <View style={idLook.mid}>
          <View style={{ borderRadius: 15, overflow: 'hidden' }}>
            <IdPhoto verified={verified} />
            {verified ? null : (
              <View style={idLook.hint}>
                <Text style={idLook.hintText}>{t2(photoHint)}</Text>
              </View>
            )}
          </View>
          <View style={idLook.words}>
            <Text style={[idLook.name, tall(28)]} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.75}>{name}</Text>
            {line1 ? <Text style={[idLook.line1, tall(20)]}>{line1}</Text> : null}
            {line2 ? <Text style={[idLook.line2, tall(20)]}>{line2}</Text> : null}
            {chips.map((chip) => (
              <Text key={chip} style={[idLook.fact, tall(20)]}>{chip}</Text>
            ))}
          </View>
        </View>
        {foot ? (
          <View style={idLook.foot}>
            {foot.map((word, i) => (
              <Text key={i} style={idLook.footText}>{word}</Text>
            ))}
          </View>
        ) : null}
      </View>
    </IdFace>
  );
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${name}. ${kind}`} style={idLook.wrap}>
        {card}
      </Pressable>
    );
  }
  return <View style={idLook.wrap}>{card}</View>;
}

const styles = StyleSheet.create({
  sideLink: { flexGrow: 1, minHeight: 48, borderRadius: 14, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 10, ...SHADOW.card },
  hd: { paddingTop: 8, paddingHorizontal: 18, paddingBottom: 16 },
  h1: { fontFamily: fonts.display700, fontSize: 22, lineHeight: 28, color: C.white },
  h1Beside: { flex: 1 },
  body: { paddingTop: 16, paddingHorizontal: 18, gap: 12 },
  cta: { backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12, paddingHorizontal: 18, gap: 8 },
  secLink: { fontSize: 14.5, lineHeight: 20, paddingVertical: 12, paddingLeft: 12, marginVertical: -8 },
  card: { backgroundColor: C.white, borderRadius: 18, padding: 16 },
  cardFlat: { borderWidth: 1, borderColor: C.line },
  cardFocus: { borderRadius: 16, padding: 14 },
  cardSoft: { backgroundColor: C.soft, borderWidth: 1, borderColor: '#E3EBF8' },
  cardDash: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.addLine, backgroundColor: C.add },
  hero: { borderRadius: 20, padding: 18, ...SHADOW.id },
  glass: { flex: 1, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 12, padding: 10, gap: 4, minWidth: 0 },
  stat: { flex: 1, minWidth: 0, backgroundColor: C.white, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, gap: 2, ...SHADOW.card },
  statValue: { fontSize: 24, lineHeight: 28 },
  statLabel: { fontSize: 13.5, lineHeight: 18 },
  fact: { flexGrow: 1, minHeight: 60, backgroundColor: C.white, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10, ...SHADOW.card },
  factLabel: { fontSize: 13.5, lineHeight: 18 },
  note: { borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14 },
  pill: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 5, minHeight: 26, paddingVertical: 2, paddingHorizontal: 10, borderRadius: 13, maxWidth: '100%' },
  pillDot: { gap: 6, paddingHorizontal: 0 },
  dotRing: { width: 15, height: 15, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  dotMark: { width: 9, height: 9, borderRadius: 5 },
  tag: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', minHeight: 28, paddingVertical: 3, paddingHorizontal: 10, borderRadius: 14, backgroundColor: '#F1F5FC', maxWidth: '100%' },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' },
  bigic: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginTop: 8 },
  bigicIn: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'stretch', minHeight: 54, paddingVertical: 8, paddingHorizontal: 18, borderRadius: 15 },
  ib: { width: 44, height: 44, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  ibDot: { position: 'absolute', top: 9, right: 10, width: 9, height: 9, borderRadius: 5, backgroundColor: C.orange, borderWidth: 2, borderColor: '#1057B8' },
  badge: { position: 'absolute', minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, backgroundColor: C.badge, borderWidth: 2, borderColor: C.white, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: fonts.body700, fontSize: 12, lineHeight: 14, color: C.white },
  x: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.grey100, alignItems: 'center', justifyContent: 'center' },
  chip: { minHeight: 44, paddingVertical: 6, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, borderColor: C.inputLine, backgroundColor: C.white, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6 },
  pick: { minHeight: 96, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 16, borderWidth: 2, borderColor: '#E3E9F5', backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', gap: 5 },
  seg: { flexDirection: 'row', backgroundColor: '#E2E7F3', borderRadius: 14, padding: 4, gap: 4 },
  segBtn: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 4, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: C.white, ...SHADOW.card },
  fieldLabel: { fontSize: 14.5, lineHeight: 20 },
  inp: { height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: C.inputLine, backgroundColor: C.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  inpRed: { borderWidth: 2, borderColor: C.red, backgroundColor: '#FFF4F3' },
  need: { borderWidth: 2, borderColor: C.red, backgroundColor: '#FFF4F3', borderRadius: 16, padding: 10 },
  tickRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.white },
  tickRowOn: { backgroundColor: '#F3FBF7', borderColor: C.greenLine },
  tick: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: '#7385A8', backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  list: { backgroundColor: C.white, borderRadius: 18, overflow: 'hidden' },
  listFlat: { borderWidth: 1, borderColor: C.line },
  li: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.sep, minHeight: 60 },
  dl: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: C.sep },
  stepRing: { width: 18, height: 18, borderRadius: 9, marginTop: 1, alignItems: 'center', justifyContent: 'center' },
  stepDot: { width: 12, height: 12, borderRadius: 6 },
  tabbar: { flexDirection: 'row', backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 7, paddingHorizontal: 4 },
  tab: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 2 },
  tabIcon: { paddingHorizontal: 8 },
  scrim: { flex: 1, backgroundColor: C.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingHorizontal: 18, maxHeight: '88%', gap: 14 },
  grab: { width: 36, height: 4, borderRadius: 2, backgroundColor: C.inputLine, alignSelf: 'center' },
  sheetAct: { marginHorizontal: -18, paddingTop: 12, paddingHorizontal: 18, backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.sep, gap: 10 },
});
