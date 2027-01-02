/**
 * The look of the blue app, from the design's laboura.css (its `--names` and the values its rules really use).
 * Every rule of the design is also there by its own name: see css.ts.
 */
export const C = {
  /** The main blue: buttons, links, what is picked. */
  royal: '#0B4FD8',
  deep: '#0A2A7A',
  navy: '#071B4D',
  ink: '#0B1B3F',
  soft: '#53617F',
  /** Grey-blue of arrows at the end of a row. */
  arrow: '#8A98B5',
  sky: '#E8F0FF',
  sky2: '#D6E4FF',
  /** The pale page behind sign-up cards. */
  page: '#F5F6F8',
  /** Pale blue boxes inside a white card. */
  box: '#EFF4FD',
  line: '#E2E9F6',
  /** Lines around boxes to type in and chips. */
  edge: '#C9D6EE',
  white: '#FFFFFF',
  /** Small lines on dark blue. */
  onBlue: '#DCE8FF',
  onBlue2: '#D8E5FF',
  good: '#0B7A4B',
  goodBg: '#E3F6EC',
  goodInk: '#075234',
  green: '#10965A',
  warn: '#8A5300',
  warnBg: '#FFF2D9',
  warnInk: '#6A3F00',
  bad: '#C0262D',
  badBg: '#FDE8E8',
  badInk: '#8E171D',
  /** Small accent only (owner's rule). */
  orange: '#FFC05A',
  dot: '#E5333B',
  black: '#030C26',
} as const;

const HERO = 'linear-gradient(180deg, #030C26 0%, #061A56 55%, #0A359C 100%)';
/** Backgrounds: `<View style={{ backgroundImage: G.hero }} />`. One style string on Android, iPhone and the web. */
export const G = {
  hero: HERO,
  /** The hero with its soft light: big blue areas. */
  blue: `radial-gradient(90% 90% at 82% 40%, rgba(28,98,232,.42) 0%, rgba(28,98,232,0) 72%), ${HERO}`,
  cardb: 'linear-gradient(135deg, #05123B 0%, #08246E 58%, #0C40B4 100%)',
  top: 'linear-gradient(180deg, #030C26 0%, #061A56 62%, #08267A 100%)',
  wiz: `radial-gradient(85% 90% at 78% 46%, rgba(28,98,232,.62) 0%, rgba(28,98,232,0) 70%), ${HERO}`,
  wizMid: `radial-gradient(90% 70% at 50% 44%, rgba(28,98,232,.6) 0%, rgba(28,98,232,0) 72%), ${HERO}`,
  home: `radial-gradient(90% 90% at 50% 78%, rgba(40,108,245,.6) 0%, rgba(28,98,232,0) 75%), ${HERO}`,
  lang: `radial-gradient(90% 60% at 50% 30%, rgba(28,98,232,.42) 0%, rgba(28,98,232,0) 72%), ${HERO}`,
  tile: 'linear-gradient(150deg, #1F6BEB, #0A44BD)',
  gold: 'linear-gradient(180deg, #FFF0B8, #F8CB57 46%, #E0A02A)',
} as const;

/** Corner sizes. */
export const R = { chip: 22, tag: 13, input: 14, btn: 16, card: 18, cardUp: 22, panel: 26, hero: 30, sheet: 26 } as const;

/** Shadows (`boxShadow`). */
export const S = {
  btn: '0px 8px 18px -8px rgba(11,79,216,.55)',
  card: '0px 6px 18px -14px rgba(7,27,77,.35)',
  up: '0px 18px 40px -22px rgba(7,27,77,.55), 0px 2px 6px -2px rgba(7,27,77,.08)',
  panel: '0px 26px 44px -26px rgba(10,42,122,.55)',
  line: '0px 14px 26px -22px rgba(7,27,77,.6), 0px 0px 0px 1px #E4EBF7',
} as const;

/** Text styles by name: `<Txt v="h2">`. */
export const TYPE = {
  h1: { fontSize: 26, lineHeight: 1.2, fontWeight: '800', letterSpacing: -0.4, color: C.ink },
  h2: { fontSize: 19, lineHeight: 1.3, fontWeight: '800', letterSpacing: -0.2, color: C.ink },
  h3: { fontSize: 16, lineHeight: 1.35, fontWeight: '700', color: C.ink },
  body: { fontSize: 16, lineHeight: 1.45, fontWeight: '500', color: C.ink },
  b: { fontSize: 16, lineHeight: 1.45, fontWeight: '700', color: C.ink },
  sub: { fontSize: 15, lineHeight: 1.45, fontWeight: '500', color: C.soft },
  small: { fontSize: 13.5, lineHeight: 1.45, fontWeight: '500', color: C.soft },
  pay: { fontSize: 18, lineHeight: 1.45, fontWeight: '800', letterSpacing: -0.2, color: C.deep },
} as const;
export type TypeName = keyof typeof TYPE;
