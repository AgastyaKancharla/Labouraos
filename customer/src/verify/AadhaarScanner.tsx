import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Linking, Platform, Pressable, StyleSheet, useWindowDimensions, Vibration, View } from 'react-native';
import { CameraView } from 'expo-camera';
import { useI18n } from '@/i18n';
import { t2 } from '@/v2/i18n';
import { Pic, type PicName } from '@/v2/pictures';
import { Btn, C, Card, Col, Grid, Icon, ic, Note, NOTE_FG, Side, Txt } from '@/v2/ui';
import { AadhaarDrawing } from './AadhaarDrawing';
import { useCameraAllowed } from './useCameraAllowed';

/** The zoom is a share of the phone's own maximum (0 to 1). Phones cannot focus close up, so we start a little zoomed. */
const ZOOM_START = 0.2;
const ZOOM_MAX = 0.7;
/** Added to the starting zoom in turn: a little in, a little out, until the code is read. */
const ZOOM_WALK = [0, 0.05, 0.1, 0.05, 0, -0.05, -0.1, -0.05];
const ZOOM_STEP_MS = 1500;
const ZOOM_TAP = 0.06;
/** How long the app leaves the zoom alone after the person has set it. */
const ZOOM_HOLD_MS = 6000;
/** The one line under the camera, by the second it starts. */
const LINES: [number, string][] = [
  [0, 'Looking for the QR code…'],
  [4, 'Hold still. It can take 10 to 15 seconds.'],
  [9, 'Move the phone a little back.'],
  [15, 'Tilt the card so there is no shine.'],
];
const OFFER_OTHER_S = 20;
/** Long enough to see the green tick. */
const GOT_MS = 500;

const TIPS: [PicName, string][] = [['sun', 'Good light'], ['document', 'Card flat'], ['phone', 'Phone a hand away']];

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(0, Math.round(z * 100) / 100));

export interface ScanFrame {
  testID: string;
  children: ReactNode;
  /** The buttons that stay at the bottom of the page. */
  footer: ReactNode;
}

interface Props {
  onText: (text: string) => void;
  onCancel: () => void;
  /** Offered when nothing has been read for a while: the page's own way to another ID. */
  onOtherId?: () => void;
  /** Puts the parts into the caller's page. Without it they stand one under the other. */
  frame?: (parts: ScanFrame) => ReactNode;
}

const plain = ({ testID, children, footer }: ScanFrame) => (
  <View style={styles.gap} testID={testID}>
    {children}
    {footer}
  </View>
);

/**
 * Reads the Secure QR on an Aadhaar card with the phone's camera. Only the QR's text leaves the phone (the server checks
 * UIDAI's signature, 18+, the name and the phone link); no photo is taken. The text is handed over once, then the camera
 * stops reading.
 *
 * A short page first (what to scan, three tips, "Start scanning"), then the camera, which zooms in and out by itself.
 */
export function AadhaarScanner({ onText, onCancel, onOtherId, frame = plain }: Props) {
  const { t } = useI18n();
  const [permission, requestPermission] = useCameraAllowed();
  const [started, setStarted] = useState(false);
  const back = <Btn label={t('camera.back')} variant="line" onPress={onCancel} testID="qr-back" />;

  if (!started) {
    return frame({
      testID: 'qr-intro',
      children: (
        <Col gap={12}>
          <AadhaarDrawing />
          <Txt v="body" center>Find the big QR code on your Aadhaar. The camera zooms by itself.</Txt>
          <Grid cols={3} gap={8}>
            {TIPS.map(([pic, words]) => (
              <View key={pic} style={styles.tip}>
                <Pic name={pic} size={44} />
                <Txt v="tiny" w={600} center>{words}</Txt>
              </View>
            ))}
          </Grid>
          <Txt v="tiny" muted center>{t('qr.noPhoto')}</Txt>
        </Col>
      ),
      footer: (
        <>
          <Btn label="Start scanning" size="lg" onPress={() => setStarted(true)} testID="qr-start" />
          {back}
        </>
      ),
    });
  }

  if (!permission) return frame({ testID: 'qr-waiting', children: <View style={[styles.camera, styles.waiting]} />, footer: back });
  if (!permission.granted) {
    return frame({
      testID: 'qr-ask',
      children: (
        <Card variant="focus" gap={10} testID="qr-permission">
          <Txt v="h2">{t('camera.permissionTitle')}</Txt>
          <Txt v="small" muted>{t('camera.permissionBody')}</Txt>
        </Card>
      ),
      footer: (
        <>
          {permission.canAskAgain ? (
            <Btn label={t('camera.allow')} onPress={() => void requestPermission()} testID="qr-allow" />
          ) : (
            <Btn label={t('camera.openSettings')} onPress={() => void Linking.openSettings()} testID="qr-settings" />
          )}
          {back}
        </>
      ),
    });
  }

  return <Reading onText={onText} onOtherId={onOtherId} frame={frame} back={back} />;
}

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let open = true;
    void Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.()).then((on) => {
      if (open) setReduce(on === true);
    });
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (on: boolean) => setReduce(on));
    return () => {
      open = false;
      sub?.remove?.();
    };
  }, []);
  return reduce;
}

/** The line that moves up and down in the square, so the screen is plainly at work. */
function ScanLine({ height }: { height: number }) {
  const still = useReduceMotion();
  const [at] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) {
      at.setValue(0.5);
      return;
    }
    const step = (toValue: number) => Animated.timing(at, { toValue, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' });
    const loop = Animated.loop(Animated.sequence([step(1), step(0)]));
    loop.start();
    return () => loop.stop();
  }, [still, at]);
  return <Animated.View pointerEvents="none" testID="qr-line" style={[styles.line, { transform: [{ translateY: at.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(0, height - 3)] }) }] }]} />;
}

function Reading({ onText, onOtherId, frame, back }: { onText: (text: string) => void; onOtherId?: () => void; frame: (parts: ScanFrame) => ReactNode; back: ReactNode }) {
  const { t } = useI18n();
  const { width, height } = useWindowDimensions();
  const side = Math.round(Math.min(Math.max(200, width - 36), Math.max(260, height * 0.46)));
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(ZOOM_START);
  const [light, setLight] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [text, setText] = useState<string | null>(null);
  const [square, setSquare] = useState(0);
  const got = text !== null;
  const done = useRef(false);
  const walk = useRef({ base: ZOOM_START, step: 0, heldUntil: 0 });

  // The words change with time; the zoom walks. Both stop as soon as the code is read or the camera closes.
  useEffect(() => {
    if (got || failed) return;
    const later = [...LINES.slice(1).map(([at]) => at), OFFER_OTHER_S].map((at) => setTimeout(() => setSeconds(at), at * 1000));
    const zooming = setInterval(() => {
      const w = walk.current;
      if (done.current || Date.now() < w.heldUntil) return;
      w.step = (w.step + 1) % ZOOM_WALK.length;
      setZoom(clampZoom(w.base + (ZOOM_WALK[w.step] ?? 0)));
    }, ZOOM_STEP_MS);
    return () => {
      later.forEach(clearTimeout);
      clearInterval(zooming);
    };
  }, [got, failed, attempt]);

  // The text is handed over once, after the green tick has shown. Closing the camera first hands over nothing.
  const hand = useRef(onText);
  useEffect(() => {
    hand.current = onText;
  });
  useEffect(() => {
    if (text === null) return;
    const timer = setTimeout(() => hand.current(text), GOT_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const line = got ? 'Got it' : ([...LINES].reverse().find(([at]) => seconds >= at)?.[1] ?? '');
  // Android reads a live region by itself; iOS has to be told.
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility?.(t2(line));
  }, [line]);

  const tap = (by: number) => {
    const base = clampZoom(zoom + by);
    walk.current = { base, step: 0, heldUntil: Date.now() + ZOOM_HOLD_MS };
    setZoom(base);
  };
  const again = () => {
    walk.current = { base: ZOOM_START, step: 0, heldUntil: 0 };
    setZoom(ZOOM_START);
    setSeconds(0);
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  return frame({
    testID: 'qr-scanner',
    footer: back,
    children: (
      <Col gap={10}>
        <View style={[styles.camera, { width: side, height: side }]}>
          <CameraView
            key={attempt}
            style={StyleSheet.absoluteFill}
            facing="back"
            zoom={zoom}
            enableTorch={light}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onMountError={() => setFailed(true)}
            onCameraReady={() => setFailed(false)}
            onBarcodeScanned={(result) => {
              if (done.current || !result.data) return;
              done.current = true;
              Vibration.vibrate(80);
              setText(result.data);
            }}
            testID="qr-camera"
          />
          <View pointerEvents="none" style={[styles.square, got ? { borderColor: C.green } : null]} onLayout={(e) => setSquare(e.nativeEvent.layout.height)}>
            {got || failed ? null : <ScanLine height={square} />}
          </View>
          {got ? (
            <View pointerEvents="none" style={styles.tick} testID="qr-got">
              <View style={styles.tickRound}>
                <Icon d={ic.check} size={46} color={C.white} sw={3} />
              </View>
            </View>
          ) : null}
        </View>
        <View accessibilityLiveRegion="polite" testID="qr-status" style={styles.status}>
          <Txt v="h2" center color={got ? C.greenText : C.navy}>{line}</Txt>
        </View>
        <View style={styles.controls}>
          <Round label="Zoom out" sign="−" onPress={() => tap(-ZOOM_TAP)} testID="qr-zoom-out" />
          <Round label="Zoom in" sign="+" onPress={() => tap(ZOOM_TAP)} testID="qr-zoom-in" />
          <Pressable
            onPress={() => setLight((on) => !on)}
            accessibilityRole="switch"
            accessibilityState={{ checked: light }}
            testID="qr-light"
            style={[styles.round, styles.light, light ? styles.lightOn : null]}
          >
            <Txt v="lbl" color={C.navy}>Light</Txt>
          </Pressable>
        </View>
        {failed ? (
          <Note tone="bad">
            <Col gap={8}>
              <Txt v="note" color={NOTE_FG.bad}>{t('camera.failed')}</Txt>
              <Btn label="Try again" variant="line" size="sm" onPress={again} testID="qr-retry" />
            </Col>
          </Note>
        ) : null}
        {seconds >= OFFER_OTHER_S && !got && !failed ? (
          <Side>
            {onOtherId ? <Btn label="Use another ID" variant="line" onPress={onOtherId} testID="qr-other" /> : null}
            <Btn label="Try again" variant="line" onPress={again} testID="qr-again" />
          </Side>
        ) : null}
        <Txt v="tiny" muted center>{t('qr.noPhoto')}</Txt>
      </Col>
    ),
  });
}

function Round({ label, sign, onPress, testID }: { label: string; sign: string; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t2(label)} testID={testID} style={({ pressed }) => [styles.round, pressed ? { backgroundColor: C.soft } : null]}>
      <Txt v="big" color={C.blue}>{sign}</Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 12 },
  tip: { flex: 1, alignItems: 'center', gap: 6, backgroundColor: C.white, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 4 },
  camera: { alignSelf: 'center', borderRadius: 26, overflow: 'hidden', backgroundColor: C.navy },
  waiting: { width: '100%', aspectRatio: 1 },
  square: { position: 'absolute', left: '12%', right: '12%', top: '12%', bottom: '12%', borderRadius: 14, borderWidth: 3, borderColor: C.white, overflow: 'hidden' },
  line: { position: 'absolute', left: 0, right: 0, top: 0, height: 3, backgroundColor: C.cyan },
  tick: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  tickRound: { width: 80, height: 80, borderRadius: 40, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' },
  status: { minHeight: 46, justifyContent: 'center' },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 12 },
  round: { minWidth: 48, minHeight: 48, borderRadius: 24, borderWidth: 1.5, borderColor: C.blueLine, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  light: { paddingHorizontal: 18 },
  lightOn: { backgroundColor: C.amber100, borderColor: C.gold },
});
