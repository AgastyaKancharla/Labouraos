import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { Side, TabKey } from '../nav';
import { C } from '../theme';
import { FitContext, useFit, useRoom } from './context';
import { TabBar } from './TabBar';

interface ScreenProps {
  /** Stays at the top: `<Top …/>`. A Hero, WizTop or BlueTop scrolls with the page, so it goes inside. */
  top?: ReactNode;
  /** Stays at the bottom, above the keyboard: `<Foot>…</Foot>`. */
  foot?: ReactNode;
  /** The bottom bar: `tabs={['js', 'home']}`. */
  tabs?: readonly [Side, TabKey];
  /** Colour or gradient behind everything. */
  bg?: string;
  /** Behind the page, standing still (a sky, big letters). */
  behind?: ReactNode;
  /** Over the page (a Sheet needs nothing: it opens by itself). */
  over?: ReactNode;
  /** A sign-up page: everything sits closer together, step by step, until it fits the phone without a scroll. */
  fit?: boolean;
  /** False: the page does its own scrolling (a list, a map, a chat). */
  scroll?: boolean;
  /** The phone's own bar on a light page. */
  dark?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  testID?: string;
}

/** One page: `<Screen top={<Top title="Payments" />} foot={<Foot><Btn …/></Foot>}><Body>…</Body></Screen>`. */
export function Screen({ top, foot, tabs, bg = C.white, behind, over, fit = false, scroll = true, dark = false, style, children, testID }: ScreenProps) {
  const open = useIsFocused();
  const phone = useWindowDimensions();
  // Another phone size starts roomy again.
  const size = `${phone.width}x${phone.height}`;
  const [held, setHeld] = useState<{ size: string; step: 0 | 1 | 2 | 3 }>({ size, step: 0 });
  const step = held.size === size ? held.step : 0;
  const room = useRef(0);
  const tall = useRef(0);
  const again = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(again.current), []);
  // Too tall for the phone: one step closer together, and look again when that is drawn.
  const look = (tries = 0) => {
    if (!fit || room.current <= 0 || tall.current <= room.current + 1) return;
    clearTimeout(again.current);
    setHeld((now) => ({ size, step: now.size !== size ? 1 : now.step < 3 ? ((now.step + 1) as 1 | 2 | 3) : 3 }));
    if (tries < 3) again.current = setTimeout(() => look(tries + 1), 80);
  };
  const back: ViewStyle = bg.includes('gradient') ? { backgroundImage: bg } : { backgroundColor: bg };
  return (
    <FitContext.Provider value={fit ? step : 0}>
      <View style={[{ flex: 1, overflow: 'hidden' }, back]} testID={testID}>
        {open ? <StatusBar style={dark ? 'dark' : 'light'} /> : null}
        {behind ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
            {behind}
          </View>
        ) : null}
        {top}
        {scroll ? (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={[{ flexGrow: 1 }, style]}
            bounces={false}
            overScrollMode="never"
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            onLayout={(e) => {
              room.current = e.nativeEvent.layout.height;
              look();
            }}
            onContentSizeChange={(_, height) => {
              tall.current = height;
              look();
            }}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[{ flex: 1 }, style]}>{children}</View>
        )}
        {foot}
        {tabs ? <TabBar side={tabs[0]} on={tabs[1]} /> : null}
        {over}
      </View>
    </FitContext.Provider>
  );
}

/** The white area of a page: 20 at the sides, 16 between its parts. */
export function Body({ gap = 16, center = false, style, children }: { gap?: number; center?: boolean; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return <View style={[{ flexGrow: 1, flexDirection: 'column', gap, paddingTop: 18, paddingHorizontal: 20, paddingBottom: 24 }, center ? { alignItems: 'center' } : null, style]}>{children}</View>;
}

/**
 * The bottom of a page with its button. `clear`: no line and no white (on a blue or pale page); `plain`: white, no line;
 * `wiz`: under a WizTop and its Panel (a little lower).
 */
export function Foot({ clear = false, plain = false, wiz = false, style, children }: { clear?: boolean; plain?: boolean; wiz?: boolean; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const room = useRoom();
  const fit = useFit();
  return (
    <View
      style={[
        { paddingTop: wiz ? (fit ? 10 : 14) : clear ? 20 : 12, paddingHorizontal: 20, paddingBottom: wiz ? Math.max(fit ? 12 : 18, room.foot - 12) : room.foot, gap: wiz ? 8 : 10, backgroundColor: clear || wiz ? 'transparent' : C.white },
        clear || plain || wiz ? null : { borderTopWidth: 1, borderTopColor: C.line },
        style,
      ]}
    >
      {children}
    </View>
  );
}
