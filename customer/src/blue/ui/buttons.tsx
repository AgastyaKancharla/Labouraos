import { ActivityIndicator, View, type StyleProp, type ViewStyle } from 'react-native';
import { box } from '../css';
import { C, S } from '../theme';
import { useFit } from './context';
import { Icon, type IconName } from './marks';
import { Tap, type Press } from './Tap';
import { Txt } from './Txt';

const KINDS = {
  primary: { bg: C.royal, ink: C.white },
  navy: { bg: C.deep, ink: C.white },
  ghost: { bg: C.white, ink: C.ink },
  white: { bg: C.white, ink: C.royal },
  red: { bg: C.bad, ink: C.white },
  /** Only a line around it, on blue. */
  line: { bg: 'transparent', ink: C.white },
  /** Pale blue (Home). */
  soft: { bg: C.sky, ink: C.royal },
  /** Something is still missing: pale, but a tap shows what. */
  wait: { bg: '#DCE6F8', ink: '#3C4F7C' },
  off: { bg: '#D5DDED', ink: '#5A6784' },
} as const;

interface BtnProps extends Press {
  label: string;
  /** A label that is not translated (a name, an amount). */
  raw?: boolean;
  kind?: keyof typeof KINDS;
  icon?: IconName;
  /** 44 high, as wide as its words. */
  sm?: boolean;
  /** Waiting for the server: a spinner, and no second tap. */
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The big button: `<Btn label="Continue" to="J03-Work" />`. */
export function Btn({ label, raw, kind = 'primary', icon, sm = false, busy = false, disabled = false, style, testID, ...press }: BtnProps) {
  const fit = useFit();
  const look = KINDS[disabled && !busy ? 'off' : kind];
  return (
    <Tap
      {...press}
      disabled={disabled || busy}
      hitSlop={sm ? 4 : undefined}
      testID={testID}
      style={[
        box('.btn'),
        { height: 'auto', minHeight: sm ? 44 : fit >= 2 ? 50 : 56, paddingVertical: sm ? 4 : 6, paddingHorizontal: sm ? 20 : 14, backgroundColor: look.bg, boxShadow: !sm && look === KINDS.primary ? S.btn : 'none' },
        sm ? { borderRadius: 12, width: 'auto' } : null,
        kind === 'ghost' ? { borderWidth: 1.5, borderColor: C.edge } : null,
        kind === 'line' ? { borderWidth: 1.5, borderColor: 'rgba(255,255,255,.55)' } : null,
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={look.ink} /> : icon ? <Icon n={icon} size={sm ? 18 : 21} color={look.ink} /> : null}
      <Txt raw={raw} center style={{ color: look.ink, fontWeight: '700', fontSize: sm ? 15 : 17, lineHeight: 1.3 }}>
        {label}
      </Txt>
    </Tap>
  );
}

interface TextBtnProps extends Press {
  label: string;
  raw?: boolean;
  icon?: IconName;
  /** `soft` while it cannot be used yet. */
  tone?: 'royal' | 'red' | 'soft' | 'white';
  disabled?: boolean;
  size?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Words that can be tapped: `<TextBtn label="Change number" to="S04-Mobile" />`. */
export function TextBtn({ label, raw, icon, tone = 'royal', disabled = false, size = 16, style, testID, ...press }: TextBtnProps) {
  const fit = useFit();
  const color = { royal: C.royal, red: C.bad, soft: C.soft, white: C.white }[disabled ? 'soft' : tone];
  return (
    <Tap {...press} disabled={disabled} hitSlop={fit >= 2 ? 6 : 3} testID={testID} style={[box('.text-btn'), { minHeight: fit >= 2 ? 36 : 44 }, style]}>
      {icon ? <Icon n={icon} size={19} color={color} /> : null}
      <Txt raw={raw} center style={{ color, fontWeight: '700', fontSize: size, lineHeight: 1.3 }}>
        {label}
      </Txt>
    </Tap>
  );
}

interface IconBtnProps extends Press {
  n: IconName;
  /** What it does, in English, for a screen reader. */
  label: string;
  color?: string;
  size?: number;
  /** A red dot: something new. */
  dot?: boolean;
  /** The glass box of Home. */
  glass?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** An icon alone, 44 points with room around it: `<IconBtn n="bell" label="Notifications" dot glass to="J48-Notifications" />`. */
export function IconBtn({ n, label, color = C.ink, size = 22, dot = false, glass = false, style, testID, ...press }: IconBtnProps) {
  return (
    <Tap {...press} label={label} hitSlop={4} testID={testID} style={[box(glass ? '.glass8' : '.ib'), style]}>
      <Icon n={n} size={size} color={glass ? C.white : color} />
      {dot ? <View style={box('.dot')} /> : null}
    </Tap>
  );
}
