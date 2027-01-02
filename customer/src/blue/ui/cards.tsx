import type { ReactNode } from 'react';
import { Image, useWindowDimensions, View, type ImageSourcePropType, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { box } from '../css';
import { money } from '../i18n/format';
import { images, type WorkPhoto } from '../images';
import { C, G, S } from '../theme';
import { workLook } from '../work';
import { Dots, Icon, type IconName } from './marks';
import { Tap, type Press } from './Tap';
import { Txt } from './Txt';

export type Tone = 'sky' | 'good' | 'warn' | 'bad' | 'navy';
const TONES: Record<Tone, { bg: string; ink: string }> = {
  sky: { bg: C.sky, ink: C.royal },
  good: { bg: C.goodBg, ink: C.good },
  warn: { bg: C.warnBg, ink: C.warn },
  bad: { bg: C.badBg, ink: C.bad },
  navy: { bg: C.deep, ink: C.white },
};

interface CardProps extends Press {
  /** `tint` pale blue, `deep` dark blue, `up` with a big shadow (over a Hero), `set` rows of settings, `hot` blue line around. */
  kind?: 'plain' | 'tint' | 'deep' | 'up' | 'set' | 'hot';
  /** Its parts beside each other. */
  row?: boolean;
  center?: boolean;
  gap?: number;
  label?: string;
  /** Picked or not, when the card is a choice. */
  on?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  testID?: string;
}

/** A white card. With `to` or `onPress` the whole card can be tapped. */
export function Card({ kind = 'plain', row = false, center = false, gap, label, on, style, children, testID, ...press }: CardProps) {
  const look: StyleProp<ViewStyle> = [
    box('.card'),
    kind === 'tint' ? box('.card.tint') : kind === 'deep' ? box('.card.deep') : kind === 'up' ? box('.card.up') : kind === 'set' ? { paddingVertical: 4, gap: 0, borderRadius: 22 } : kind === 'hot' ? { borderWidth: 2, borderColor: C.royal } : null,
    row ? { flexDirection: 'row', alignItems: 'center' } : null,
    center ? { alignItems: 'center' } : null,
    gap === undefined ? null : { gap },
    style,
  ];
  return press.to || press.onPress ? (
    <Tap {...press} label={label} on={on} role={on === undefined ? 'button' : 'radio'} style={look} testID={testID}>
      {children}
    </Tap>
  ) : (
    <View style={look} testID={testID}>
      {children}
    </View>
  );
}

/** Things beside each other. `between`: pushed to both ends. */
export function Row({ gap, between = false, wrap = false, style, children }: { gap?: number; between?: boolean; wrap?: boolean; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: gap ?? (between ? 12 : 10) }, between ? { justifyContent: 'space-between' } : null, wrap ? { flexWrap: 'wrap' } : null, style]}>{children}</View>;
}

/** Things under each other: 12 apart. */
export function Stack({ gap = 12, center = false, style, children }: { gap?: number; center?: boolean; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return <View style={[{ gap }, center ? { alignItems: 'center' } : null, style]}>{children}</View>;
}

/** The same width for each child: `<Grid cols={3} gap={8}>`. */
export function Grid({ cols, gap = 12, rowGap = gap, style, children }: { cols: number; gap?: number; rowGap?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const list = (Array.isArray(children) ? (children as ReactNode[]).flat() : [children]).filter((x) => x !== null && x !== undefined && typeof x !== 'boolean');
  const rows = Array.from({ length: Math.ceil(list.length / cols) }, (_, i) => list.slice(i * cols, (i + 1) * cols));
  return (
    <View style={[{ gap: rowGap }, style]}>
      {rows.map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', gap, flexGrow: 1 }}>
          {Array.from({ length: cols }, (_, j) => (
            <View key={j} style={{ flex: 1, minWidth: 0 }}>
              {row[j]}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** A thin line between two parts. */
export const Line = () => <View style={{ height: 1, backgroundColor: C.line, alignSelf: 'stretch' }} />;

/** An icon in a coloured box: `shape="round"` (42), `box` (44) or `big` (96, in the middle of a page). */
export function Tile({ n, tone = 'sky', shape = 'box', size, style }: { n: IconName; tone?: Tone; shape?: 'box' | 'round' | 'big'; size?: number; style?: StyleProp<ViewStyle> }) {
  const look = TONES[tone];
  const wide = size ?? { box: 44, round: 42, big: 96 }[shape];
  return (
    <View style={[{ width: wide, height: wide, borderRadius: shape === 'box' ? wide * 0.32 : wide / 2, backgroundColor: look.bg, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }, shape === 'big' ? { alignSelf: 'center' } : null, style]}>
      <Icon n={n} size={Math.round(wide * (shape === 'big' ? 0.46 : 0.5))} color={shape === 'round' && tone === 'sky' ? C.deep : look.ink} />
    </View>
  );
}

interface LiProps extends Press {
  title: string;
  sub?: string;
  /** Title and sub are names or the server's own words. */
  raw?: boolean;
  rawSub?: boolean;
  icon?: IconName;
  tone?: Tone;
  /** Instead of the icon (an Avatar, a picture). */
  left?: ReactNode;
  /** Instead of the arrow (a tag, a switch, an amount). `null`: nothing. */
  right?: ReactNode;
  /** Red words (log out, delete). */
  red?: boolean;
  /** The last row has no line under it. */
  last?: boolean;
  label?: string;
  testID?: string;
}

/** A row of a list: `<Li icon="globe" title="Language" sub="English" to="S02-Language" />`. */
export function Li({ title, sub, raw, rawSub, icon, tone, left, right, red = false, last = false, label, testID, ...press }: LiProps) {
  const tap = Boolean(press.to || press.onPress);
  const look: StyleProp<ViewStyle> = [{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 66, paddingVertical: 10 }, last ? null : { borderBottomWidth: 1, borderBottomColor: C.line }];
  const inside = (
    <>
      {left ?? (icon ? <Tile n={icon} tone={tone ?? (red ? 'bad' : 'sky')} /> : null)}
      <View style={{ flex: 1, gap: 1 }}>
        <Txt v="b" raw={raw} style={red ? { color: C.bad } : null}>
          {title}
        </Txt>
        {sub ? (
          <Txt v="small" raw={rawSub ?? raw}>
            {sub}
          </Txt>
        ) : null}
      </View>
      {right !== undefined ? right : tap ? <Icon n="chev" size={18} color={C.arrow} /> : null}
    </>
  );
  return tap ? (
    <Tap {...press} label={label} style={look} testID={testID}>
      {inside}
    </Tap>
  ) : (
    <View style={look} testID={testID}>
      {inside}
    </View>
  );
}

/** A small label: `<Tag tone="good" icon="check">Paid</Tag>`. */
export function Tag({ tone = 'sky', icon, raw, style, children }: { tone?: Tone; icon?: IconName; raw?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const ink = tone === 'sky' ? C.deep : TONES[tone].ink;
  return (
    <View style={[box('.tag'), { height: 'auto', minHeight: 26, paddingVertical: 2, backgroundColor: TONES[tone].bg, flexShrink: 1 }, style]}>
      {icon ? <Icon n={icon} size={15} color={ink} /> : null}
      <Txt raw={raw} style={{ fontSize: 13, lineHeight: 1.45, fontWeight: '700', color: ink }}>
        {children}
      </Txt>
    </View>
  );
}

/** The golden Verified tag: only for a person or business the server says is verified. Gold is used for nothing else. */
export function Gold() {
  return (
    <View style={box('.gold8')}>
      <Svg width={16} height={16} viewBox="0 0 24 24" aria-hidden>
        <Path d="M12 1.500l2.700 2 3.300-.2 1 3.200 2.800 1.800-1.100 3.100 1.100 3.100-2.800 1.800-1 3.200-3.300-.2-2.700 2-2.700-2-3.300.2-1-3.200L2.200 14.500l1.100-3.100-1.100-3.100L5 6.500l1-3.200 3.300.2z" fill="#4A2F00" />
        <Path d="M7.800 11.600l3 3 5.600-5.800" fill="none" stroke="#FFD978" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
      <Txt style={{ fontSize: 12.5, fontWeight: '800', lineHeight: 1.4, color: '#3E2700' }}>Verified</Txt>
    </View>
  );
}

/** "Not verified yet", on blue: where the golden tag will be. */
export function NotYetVerified() {
  return (
    <View style={[box('.wait8'), { alignItems: 'center', backgroundColor: 'rgba(4,13,48,.55)', borderColor: 'rgba(220,234,255,.75)' }]}>
      <Icon n="clock" size={14} color={C.white} />
      <Txt style={{ fontSize: 12.5, fontWeight: '700', lineHeight: 1.4, color: C.white }}>Not verified yet</Txt>
    </View>
  );
}

/** An amount from the server, in paise: `<Money paise={49900} style={{ fontSize: 30 }} />`. */
export function Money({ paise, per, style }: { paise: number; per?: 'month' | 'day'; style?: StyleProp<TextStyle> }) {
  return (
    <Txt v="pay" raw style={style}>
      {money(paise)}
      {per ? (
        <Txt style={{ fontSize: 13.5, fontWeight: '600', color: C.soft, letterSpacing: 0 }}>{per === 'month' ? '\u00A0/\u00A0month' : '\u00A0/\u00A0day'}</Txt>
      ) : null}
    </Txt>
  );
}

interface FactProps {
  n: IconName;
  text: string;
  raw?: boolean;
}

/** Small facts with an icon, two beside each other (`cols={2}`) or as they fit. */
export function FactGrid({ facts, cols, big = false }: { facts: readonly FactProps[]; cols?: 2; big?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: big ? 8 : 6, width: '100%' }}>
      {facts.map((fact, i) => (
        <View key={i} style={[box(big ? '.facts8.big span' : '.facts8 span'), { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: big ? 10 : 7, paddingRight: big ? 12 : 8, backgroundColor: '#EEF4FF', borderRadius: big ? 12 : 10 }, cols ? { flexGrow: i % 2 ? 1 : 1.3, flexBasis: i % 2 ? '40%' : '52%' } : null]}>
          <Icon n={fact.n} size={16} color={C.royal} />
          <Txt raw={fact.raw} style={{ fontSize: big ? 14 : 12.8, fontWeight: '700', lineHeight: 1.25, color: '#2A3C66' }}>
            {fact.text}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/**
 * A photo of a kind of work (`work="Delivery Boy"`), a design photo (`name="cook"`) or a picture from the server (`uri`).
 * A work without its own photo shows its dot-art picture on blue, never a photo of other work.
 */
export function Photo({ work, name, uri, width = '100%', height, radius = 14, style, children }: { work?: string | null; name?: WorkPhoto; uri?: string | null; width?: number | '100%'; height: number; radius?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const look = workLook(work);
  const key = name ?? look.photo;
  const source: ImageSourcePropType | null = uri ? { uri } : key ? images.work[key] : null;
  return (
    <View style={[{ width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: C.sky, flexShrink: 0 }, source ? null : { alignItems: 'center', justifyContent: 'center', backgroundImage: G.cardb }, style]}>
      {source ? <Image source={source} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Dots shape={look.shape} size={height * 0.8} still />}
      {children}
    </View>
  );
}

export interface JobCardProps extends Press {
  title: string;
  /** "₹15,000 – ₹20,000": from the server's paise, with money(). */
  pay: string;
  /** "Jayanagar, 2 km away" */
  where: string;
  /** The kind of work, for the photo. */
  work?: string;
  photoUri?: string | null;
  /** 0–100, only when the server sends it. */
  match?: number | null;
  facts?: readonly FactProps[];
  action?: { label: string; busy?: boolean; disabled?: boolean } & Press;
  testID?: string;
}

/** A job in a list: photo, pay, place, facts and one button. */
export function JobCard({ title, pay, where, work, photoUri, match, facts, action, testID, ...press }: JobCardProps) {
  // "₹18,000 – ₹22,000" stays on one line on a small phone too.
  const narrow = useWindowDimensions().width < 380;
  return (
    <View style={[box('.job10'), { boxShadow: S.line }]} testID={testID}>
      <Tap {...press} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Photo work={work ?? title} uri={photoUri} width={78} height={78}>
          {typeof match === 'number' ? (
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 2, paddingBottom: 3, backgroundColor: C.green }}>
              <Txt center lines={1} style={{ fontSize: 11.5, lineHeight: 1.3, fontWeight: '800', color: C.white }}>{`${match}% match`}</Txt>
            </View>
          ) : null}
        </Photo>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt lines={2} style={{ fontSize: 16.5, lineHeight: 1.2, fontWeight: '800', letterSpacing: -0.3 }}>
            {title}
          </Txt>
          <Txt raw lines={1} style={{ fontSize: narrow ? 13 : 14.5, fontWeight: '800', letterSpacing: narrow ? -0.5 : -0.3, color: C.royal }}>
            {pay}
          </Txt>
          <Row gap={4}>
            <Icon n="pin" size={15} color={C.soft} />
            <Txt lines={2} style={{ fontSize: 13, lineHeight: 1.3, color: C.soft }}>
              {where}
            </Txt>
          </Row>
        </View>
      </Tap>
      {action ? (
        <Tap to={action.to} params={action.params} onPress={action.onPress} disabled={action.disabled || action.busy} hitSlop={4} style={{ minWidth: 72, minHeight: 44, paddingHorizontal: 8, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: action.disabled ? '#D5DDED' : C.royal }}>
          <Txt center style={{ fontSize: 15, fontWeight: '700', lineHeight: 1.3, color: action.disabled ? '#5A6784' : C.white }}>
            {action.label}
          </Txt>
        </Tap>
      ) : null}
      {facts?.length ? <FactGrid facts={facts} cols={2} /> : null}
    </View>
  );
}

export interface TimeStep {
  title: string;
  sub?: string;
  state: 'done' | 'now' | 'todo';
  rawSub?: boolean;
}

/** Steps under each other with a line: done, now, still to come. */
export function Timeline({ steps }: { steps: readonly TimeStep[] }) {
  return (
    <View>
      {steps.map((step, i) => {
        const last = i === steps.length - 1;
        return (
          <View key={i} style={{ flexDirection: 'row', gap: 14, paddingBottom: last ? 0 : 20 }}>
            {last ? null : <View style={{ position: 'absolute', left: 13, top: 28, bottom: 0, width: 2, backgroundColor: '#D3DEF2' }} />}
            <View style={[{ width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: '#C3D0EA', backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }, step.state === 'done' ? { backgroundColor: C.royal, borderColor: C.royal } : step.state === 'now' ? { borderWidth: 8, borderColor: C.royal } : null]}>
              {step.state === 'done' ? <Icon n="check" size={16} color={C.white} sw={2.6} /> : null}
            </View>
            <View style={{ flex: 1 }}>
              <Txt v="b">{step.title}</Txt>
              {step.sub ? (
                <Txt v="small" raw={step.rawSub}>
                  {step.sub}
                </Txt>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
