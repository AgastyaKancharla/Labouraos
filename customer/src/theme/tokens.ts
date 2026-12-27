/**
 * The colours, corners and letters of the older shared pieces (the ID steps, the link code, the legal box, the camera).
 * Since 27 Dec 2026 the app has its own look, the "Wanted Board" in Laboura's brand colours, and no longer copies the
 * office software's palette: the same values as `C` in v2/ui.tsx, one job each. Flat: no gradient, no shadow, corners of
 * 5 or less. The old names stay so that the older pieces keep working; screens use these names, never raw hex values.
 */
export const colors = {
  /** Words. Navy takes the place of black. */
  ink: '#032267',
  /** Helper words on white. */
  soft: '#3A4766',
  faint: '#3A4766',
  bg: '#FFFFFF',
  surface: '#FFFFFF',
  /** Thin dividers between rows. */
  border: '#B8C4DA',
  /** A board. */
  blue: '#035CC4',
  blueDark: '#032267',
  bluePressed: '#032267',
  blue100: '#EEF2F8',
  /** Words, lines, name plates. */
  navy: '#032267',
  /** Helper words on navy. */
  navSoft: '#DCE6F8',
  navAccent: '#DCE6F8',
  navy100: '#E3E9F2',
  cyanRaw: '#035CC4',
  /** The one main button (navy words on it). */
  gold: '#F5C718',
  goldPressed: '#DDB10F',
  goldRaw: '#F5C718',
  /** "This needs you now", with navy words. */
  orangeRaw: '#F56C07',
  redRaw: '#B3202A',
  green: '#15805A',
  /** Green words on the pale green ground. */
  greenText: '#146B4B',
  green100: '#E6F4EC',
  amber: '#032267',
  amber100: '#FFF0E0',
  amberBorder: '#F56C07',
  cyan: '#032267',
  cyan100: '#EEF2F8',
  tomato: '#B3202A',
  tomato100: '#FDF1F1',
  crit: '#9A3F0D',
  crit100: '#FFF0E0',
  neutral100: '#EEF2F8',
  /** A board that is not live, an empty step, a button that cannot be pressed. */
  unlit: '#E3E9F2',
  white: '#FFFFFF',
  overlay: 'rgba(3,34,103,0.6)',
  /** Progress bar track on a navy plate. */
  heroTrack: 'rgba(255,255,255,0.3)',
} as const;

/** The top of an older page: flat navy (two equal stops, for the pieces that still ask for a gradient). */
export const headerGradient = [colors.navy, colors.navy] as const;

/** A navy plate, flat. Only white (or `navSoft`) text goes on it. */
export const heroGradient = {
  colors: [colors.navy, colors.navy] as const,
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
};

/** The line under an older page's top: one navy line now, no colours running into each other. */
export const swoosh = {
  colors: [colors.navy, colors.navy] as const,
  locations: [0, 1] as const,
};

/**
 * Font family names as registered by `useAppFonts`. Each weight is its own
 * family so Android never fakes bold.
 */
export const fonts = {
  /** Painted on boards and plates: the work, a person's name, a page's name. Narrow and very bold. */
  display800: 'LabouraBoard',
  /** Numbers, pay and short labels. Narrow and bold. */
  display700: 'LabouraSign',
  display600: 'LabouraSign',
  body400: 'LabouraTextMedium',
  body500: 'LabouraTextMedium',
  body600: 'LabouraTextSemiBold',
  body700: 'LabouraTextBold',
} as const;

export const fontSize = {
  tiny: 14,
  label: 15,
  small: 15,
  body: 16.5,
  input: 18, // 16px or more stops iPhone zooming into a focused input
  h2: 18,
  h1: 30,
  stat: 22,
  statLarge: 28,
} as const;

export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

/** Straight painted corners: 5 for a board, a plate or a sheet, 4 for a button or a field, 2 for a tag. Nothing is round. */
export const radius = {
  sm: 2,
  md: 4,
  lg: 4,
  card: 5,
  sheet: 5,
  pill: 2,
} as const;

/** Minimum size of anything tappable (outdoors, one-handed, cheap phones). */
export const touch = {
  min: 52,
} as const;

/** No shadows in the app's look. The names stay for the older pieces that spread them into a style. */
const flat: { boxShadow?: string } = {};
export const shadow = { card: flat, hero: flat, primary: flat, secondary: flat, light: flat, fab: flat, bar: flat } as const;

/** A tag's colours. Orange with navy words: it needs you. Green and red with white words: done, stopped. The rest are plain. */
export const tones = {
  green: { fg: colors.white, bg: colors.green },
  amber: { fg: colors.navy, bg: colors.orangeRaw },
  cyan: { fg: colors.navy, bg: colors.blue100 },
  crit: { fg: colors.navy, bg: colors.orangeRaw },
  blue: { fg: colors.navy, bg: colors.blue100 },
  neutral: { fg: colors.soft, bg: colors.unlit },
  tomato: { fg: colors.white, bg: colors.tomato },
  navy: { fg: colors.white, bg: colors.navy },
} as const;

export type Tone = keyof typeof tones;

/**
 * The families the older pieces name:
 * - `raw`: the strong colour, for a bar or a large shape only;
 * - `fg`: the colour for words of that family on white and on `bg`;
 * - `bg`: its pale ground;
 * - `on`: the colour of a drawing on `raw`;
 * - `border`: the line around a box of that family;
 * - `warn`: the families whose number is coloured.
 */
export const accents = {
  royal: { raw: colors.blue, fg: colors.navy, bg: colors.blue100, on: colors.white, border: colors.navy, warn: false },
  navy: { raw: colors.navy, fg: colors.navy, bg: colors.navy100, on: colors.white, border: colors.navy, warn: false },
  cyan: { raw: colors.blue, fg: colors.navy, bg: colors.cyan100, on: colors.white, border: colors.navy, warn: false },
  good: { raw: colors.green, fg: colors.greenText, bg: colors.green100, on: colors.white, border: colors.green, warn: true },
  gold: { raw: colors.goldRaw, fg: colors.navy, bg: colors.amber100, on: colors.navy, border: colors.navy, warn: true },
  orange: { raw: colors.orangeRaw, fg: colors.crit, bg: colors.crit100, on: colors.navy, border: colors.orangeRaw, warn: true },
  red: { raw: colors.redRaw, fg: colors.tomato, bg: colors.tomato100, on: colors.white, border: colors.tomato, warn: true },
} as const;

export type Accent = keyof typeof accents;
