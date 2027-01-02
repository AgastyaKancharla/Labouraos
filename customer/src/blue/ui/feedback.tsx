import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Easing, KeyboardAvoidingView, Modal, Pressable, ScrollView, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { errorText } from '@/api/errorText';
import { useOptionalI18n } from '@/i18n/I18nProvider';
import { box } from '../css';
import { t } from '../i18n';
import type { DotShape } from '../images';
import { C, R } from '../theme';
import { Btn, IconBtn } from './buttons';
import { Row } from './cards';
import { useRoom, useStill } from './context';
import { Dots, Icon, type IconName } from './marks';
import { Txt } from './Txt';

const NOTES = {
  info: { bg: C.sky, ink: '#173067', icon: 'info' },
  good: { bg: C.goodBg, ink: C.goodInk, icon: 'check' },
  warn: { bg: C.warnBg, ink: C.warnInk, icon: 'warn' },
  bad: { bg: C.badBg, ink: C.badInk, icon: 'warn' },
} as const;

/** A line of help in a coloured box: `<Note tone="warn" icon="clock">Answer in 24 hours</Note>`. */
export function Note({ tone = 'info', icon, raw, style, children }: { tone?: keyof typeof NOTES; icon?: IconName | null; raw?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const look = NOTES[tone];
  return (
    <View style={[box('.note'), { backgroundColor: look.bg }, style]}>
      {icon === null ? null : <Icon n={icon ?? look.icon} size={20} color={look.ink} />}
      <Txt raw={raw} style={{ flex: 1, fontSize: 14.5, color: look.ink }}>
        {children}
      </Txt>
    </View>
  );
}

interface SheetProps {
  open: boolean;
  /** The dark part, the phone's Back button and the cross all do this. */
  onClose: () => void;
  title?: string;
  raw?: boolean;
  /** Buttons that stay at the bottom while the rest scrolls. */
  foot?: ReactNode;
  children?: ReactNode;
  testID?: string;
}

/** A page that comes up from the bottom over this one. */
export function Sheet({ open, onClose, title, raw, foot, children, testID }: SheetProps) {
  const room = useRoom();
  const still = useStill();
  const { height } = useWindowDimensions();
  const rise = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    if (!open) return;
    rise.setValue(still ? 1 : 0);
    if (!still) Animated.timing(rise, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [open, rise, still]);
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(7,20,56,.55)' }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Close')} style={{ flex: 1 }} testID="sheet-close" />
        <Animated.View testID={testID} style={{ maxHeight: height * 0.92, backgroundColor: C.white, borderTopLeftRadius: R.sheet, borderTopRightRadius: R.sheet, paddingTop: 12, paddingBottom: Math.max(room.foot - 4, 24), transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [260, 0] }) }] }}>
          <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: '#D0DAEC', alignSelf: 'center', marginBottom: 14 }} />
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }} keyboardShouldPersistTaps="handled" bounces={false} showsVerticalScrollIndicator={false}>
            {title ? (
              <Txt v="h2" raw={raw} accessibilityRole="header">
                {title}
              </Txt>
            ) : null}
            {children}
          </ScrollView>
          {foot ? <View style={{ paddingHorizontal: 20, paddingTop: 14, gap: 10 }}>{foot}</View> : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

let showToast: ((text: string, raw: boolean) => void) | null = null;
/** A short message at the bottom for two seconds: `toast('Saved')`. A server message: `toast(message, true)`. */
export function toast(text: string, raw = false): void {
  showToast?.(text, raw);
}

/** Draws the toasts; the app has it once (state/BlueApp). */
export function ToastHost() {
  const [words, setWords] = useState<{ text: string; raw: boolean } | null>(null);
  const seen = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    showToast = (text, raw) => {
      clearTimeout(timer);
      setWords({ text, raw });
      Animated.timing(seen, { toValue: 1, duration: 200, useNativeDriver: true }).start();
      timer = setTimeout(() => Animated.timing(seen, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => setWords(null)), 2200);
    };
    return () => {
      clearTimeout(timer);
      showToast = null;
    };
  }, [seen]);
  if (!words) return null;
  return (
    <Animated.View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: 'absolute', left: 24, right: 24, bottom: 110, paddingVertical: 13, paddingHorizontal: 16, borderRadius: 14, backgroundColor: C.navy, opacity: seen }}>
      <Txt center raw={words.raw} style={{ fontSize: 15, fontWeight: '600', color: C.white }}>
        {words.text}
      </Txt>
    </Animated.View>
  );
}

/** Nothing here yet: a picture, what it means and the next step. Never a dead end. */
export function Empty({ shape = 'paper', title, sub, action }: { shape?: DotShape; title: string; sub?: string; action?: ReactNode }) {
  return (
    <View style={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 28 }}>
      <View style={{ width: 176, height: 176, borderRadius: 88, alignItems: 'center', justifyContent: 'center', backgroundImage: 'radial-gradient(50% 50% at 50% 50%, #0B4FD8 0%, #0A2A7A 100%)' }}>
        <Dots shape={shape} size={130} />
      </View>
      <Txt v="h2" center style={{ marginTop: 8 }}>
        {title}
      </Txt>
      {sub ? (
        <Txt v="sub" center>
          {sub}
        </Txt>
      ) : null}
      {action ? <View style={{ alignSelf: 'stretch', marginTop: 10 }}>{action}</View> : null}
    </View>
  );
}

/** Grey boxes while the server answers: `kind="list"` rows, `card` big boxes. */
export function Loading({ rows = 4, kind = 'list' }: { rows?: number; kind?: 'list' | 'card' }) {
  const glow = useState(() => new Animated.Value(0.55))[0];
  const still = useStill();
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(Animated.sequence([Animated.timing(glow, { toValue: 1, duration: 700, useNativeDriver: true }), Animated.timing(glow, { toValue: 0.55, duration: 700, useNativeDriver: true })]));
    loop.start();
    return () => loop.stop();
  }, [glow, still]);
  const grey = (width: number | `${number}%`, height: number, radius = 8) => <View style={{ width, height, borderRadius: radius, backgroundColor: '#E6EDF9' }} />;
  return (
    <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel={t('Loading')} style={{ gap: 14, opacity: glow }} testID="loading">
      {Array.from({ length: rows }, (_, i) =>
        kind === 'card' ? (
          <View key={i}>{grey('100%', 130, 20)}</View>
        ) : (
          <Row key={i} gap={14}>
            {grey(64, 64, 16)}
            <View style={{ flex: 1, gap: 9 }}>
              {grey('70%', 16)}
              {grey('45%', 13)}
            </View>
          </Row>
        ),
      )}
    </Animated.View>
  );
}

/** What went wrong, in the person's language: our own words for the server's code, never its English message. */
export function useErrorText(): (error: unknown) => string {
  const i18n = useOptionalI18n();
  return (error) => (i18n ? errorText(i18n.t, error) : t('Something went wrong'));
}

/** It did not load: says why and tries again. `error` a caught error, or `words` from a data hook (`say(load.error)`). */
export function ErrorBox({ error, words: given, onRetry, busy }: { error?: unknown; words?: string; onRetry?: () => void; busy?: boolean }) {
  const own = useErrorText();
  const words = given ?? own(error);
  return (
    <View style={{ gap: 12, padding: 16, borderRadius: R.card, backgroundColor: C.badBg }} accessibilityRole="alert" testID="error-box">
      <Row gap={10}>
        <Icon n="warn" size={22} color={C.badInk} />
        <Txt raw style={{ flex: 1, color: C.badInk, fontSize: 15, fontWeight: '600' }}>
          {words}
        </Txt>
      </Row>
      {onRetry ? <Btn kind="white" sm label="Try again" icon="refresh" busy={busy} onPress={onRetry} style={{ alignSelf: 'flex-start' }} /> : null}
    </View>
  );
}

/** The whole page is waiting: a spinner on the app's blue. */
export function Waiting() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.navy }}>
      <ActivityIndicator size="large" color={C.white} accessibilityLabel={t('Loading')} />
    </View>
  );
}

/** A cross in the corner of a sheet or a banner. */
export const CloseBtn = ({ onPress }: { onPress: () => void }) => <IconBtn n="close" label="Close" onPress={onPress} />;
