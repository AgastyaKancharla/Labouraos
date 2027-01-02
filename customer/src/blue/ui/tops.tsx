import type { ReactNode } from 'react';
import { Image, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { all, box } from '../css';
import { images, type DotShape } from '../images';
import { back as goBack, type ScreenName } from '../nav';
import { t } from '../i18n';
import { C, G, R } from '../theme';
import { IconBtn } from './buttons';
import { useFit, useRoom } from './context';
import { Dots, type IconName } from './marks';
import type { Press } from './Tap';
import { Txt } from './Txt';

export interface Right extends Press {
  n: IconName;
  label: string;
  dot?: boolean;
}

interface BackProps {
  /** Missing: one page back. A name: where Back goes when nothing is behind. `null`: no Back. A function: its own way back. */
  back?: ScreenName | null | (() => void);
}

/** Back of every top: the page before, or the given screen when the app was opened right here. */
function Back({ back }: BackProps) {
  if (back === null) return <View style={{ width: 44 }} />;
  return <IconBtn n="back" size={24} color={C.white} label="Back" onPress={() => (typeof back === 'function' ? back() : goBack(back))} testID="back" />;
}

interface TopProps extends BackProps {
  title: string;
  raw?: boolean;
  right?: Right;
}

/** The dark blue bar with a title that stays at the top: `<Screen top={<Top title="Payments" />}>`. */
export function Top({ title, raw, back, right }: TopProps) {
  const room = useRoom();
  return (
    <View style={[box('.top'), { height: room.top + 60, paddingTop: room.top }]}>
      <Back back={back} />
      <Txt raw={raw} lines={2} center accessibilityRole="header" style={[all('.top h2'), { fontSize: 18, lineHeight: 1.3, fontWeight: '800', letterSpacing: -0.2 }]}>
        {title}
      </Txt>
      {right ? <IconBtn color={C.white} {...right} /> : <View style={{ width: 44 }} />}
    </View>
  );
}

/** The big blue head with the skyline (profile and settings pages). The page lies over it: `<Lift>…</Lift>` comes next. */
export function Hero({ title, raw, back, right, children }: TopProps & { children?: ReactNode }) {
  const room = useRoom();
  return (
    <View style={[box('.hero'), { height: room.top + 128, paddingTop: room.top, backgroundImage: G.blue }]}>
      <Skyline opacity={0.24} />
      <View style={box('.hero-row')}>
        <Back back={back} />
        <Txt raw={raw} center accessibilityRole="header" style={{ flex: 1, fontSize: 20, lineHeight: 1.2, fontWeight: '800', letterSpacing: -0.4, color: C.white }}>
          {title}
        </Txt>
        {right ? <IconBtn color={C.white} {...right} /> : <View style={{ width: 44 }} />}
      </View>
      {children}
    </View>
  );
}

/** The page after a Hero: its first card lies over the blue. */
export function Lift({ gap = 16, style, children }: { gap?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return <View style={[{ flexGrow: 1, gap, marginTop: -58, paddingHorizontal: 20, paddingBottom: 24 }, style]}>{children}</View>;
}

/** The skyline of India along the bottom of a blue area. */
export function Skyline({ opacity = 0.42, bottom = 0 }: { opacity?: number; bottom?: number }) {
  const { width } = useWindowDimensions();
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, bottom, opacity }}>
      <Image source={images.pics['skyline-night']} style={{ width, height: (width * 660) / 1170 }} />
    </View>
  );
}

/** A blue area with round lower corners that holds its own things (search, chips): J14, J31… */
export function BlueTop({ gap = 14, style, children }: { gap?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const room = useRoom();
  return <View style={[box('.bluetop'), { gap, paddingTop: room.top, backgroundImage: G.blue }, style]}>{children}</View>;
}

interface WizTopProps extends BackProps {
  /** 1 to 4. Missing: no step line (a page outside the four steps). */
  step?: number;
  steps?: number;
  /** The small name of the page: "Your work". */
  name?: string;
  /** The question: "What work do you do?" */
  title: string;
  sub?: string;
  shape: DotShape;
  /** Picture in the middle above the words (number and code pages). */
  mid?: boolean;
  /** A smaller picture, for a page with much on it. */
  low?: boolean;
  /** More under the words (mid only). */
  children?: ReactNode;
}

const SPOT = { row: [136, 122, 96, 72], low: [92, 80, 60, 46], mid: [150, 150, 112, 88] } as const;

/** The head of a sign-up page: the step, the question, a dot-art picture and a line that grows. A `<Panel>` comes next. */
export function WizTop({ step, steps = 4, name, title, sub, shape, mid = false, low = false, back, children }: WizTopProps) {
  const room = useRoom();
  const fit = useFit();
  const size = SPOT[mid ? 'mid' : low ? 'low' : 'row'][fit];
  const h1 = mid ? { fontSize: 28, lineHeight: 1.15, letterSpacing: -0.4 } : { fontSize: fit >= 2 ? 23 : 27, lineHeight: 1.16, letterSpacing: -0.7 };
  const words = (
    <>
      <Txt v="h1" center={mid} accessibilityRole="header" style={{ color: C.white, ...h1 }}>
        {title}
      </Txt>
      {sub ? (
        <Txt v="sub" center={mid} style={{ color: C.onBlue, fontSize: mid ? 16 : fit >= 2 ? 14 : 15, lineHeight: 1.35 }}>
          {sub}
        </Txt>
      ) : null}
    </>
  );
  return (
    <View style={{ paddingTop: room.top - (fit >= 2 ? 8 : 4), paddingBottom: fit && mid ? 38 : 40, backgroundImage: mid ? G.wizMid : G.wiz }}>
      <View pointerEvents="none" style={[{ position: 'absolute', top: mid ? 0 : 20, width: mid ? 300 : 250, height: mid ? 300 : 250, borderRadius: 150, backgroundImage: 'radial-gradient(50% 50% at 50% 50%, rgba(96,156,255,.55) 0%, rgba(60,120,255,.16) 48%, rgba(40,90,240,0) 70%)' }, mid ? { left: '50%', marginLeft: -150 } : { right: -36 }]} />
      <View style={{ height: fit >= 2 ? 44 : 48, paddingLeft: 8, paddingRight: 20, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        <Back back={back} />
        <Txt v="b" style={{ flex: 1, color: C.white }}>
          {name ?? ''}
        </Txt>
        {step ? (
          <View style={[box('.of5'), { backgroundColor: 'rgba(255,255,255,.18)', justifyContent: 'center' }]}>
            <Txt raw style={{ color: C.white, fontSize: 14, fontWeight: '800', lineHeight: 1.3 }}>{`${step} / ${steps}`}</Txt>
          </View>
        ) : null}
      </View>
      {mid ? (
        <View style={{ alignItems: 'center', gap: 4, paddingTop: 4, paddingHorizontal: 20 }}>
          <Dots shape={shape} size={size} style={{ marginTop: -4, marginBottom: 4 }} />
          {words}
          {children}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 20, paddingRight: 16 }}>
          <View style={{ flex: 1, gap: 6 }}>{words}</View>
          <Dots shape={shape} size={size} />
        </View>
      )}
      {step ? (
        <View accessible accessibilityRole="progressbar" accessibilityLabel={`${t('Step')} ${step} / ${steps}`} style={[box('.line9'), { marginHorizontal: 20 }]}>
          <View style={{ height: 4, width: `${Math.round((step * 100) / steps)}%`, borderRadius: 2, backgroundImage: 'linear-gradient(90deg, #5E9BFF, #fff)', boxShadow: '0px 0px 12px #7FB6FF' }} />
        </View>
      ) : null}
    </View>
  );
}

/** The white card under a WizTop that holds the questions. `few`: only as tall as what is in it. */
export function Panel({ few = false, gap, style, children }: { few?: boolean; gap?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const fit = useFit();
  return (
    <View
      style={[
        { marginTop: -28, marginHorizontal: 12, backgroundColor: C.white, borderRadius: R.panel, boxShadow: '0px 26px 44px -26px rgba(10,42,122,.55)', justifyContent: 'space-between' },
        few ? null : { flexGrow: 1 },
        fit ? { paddingVertical: [0, 12, 10, 8][fit], paddingHorizontal: 13, gap: gap ?? (few ? [0, 14, 10, 8] : [0, 9, 7, 5])[fit] } : { paddingTop: 16, paddingHorizontal: 15, paddingBottom: 17, gap: gap ?? (few ? 20 : 12) },
        style,
      ]}
    >
      {children}
    </View>
  );
}
