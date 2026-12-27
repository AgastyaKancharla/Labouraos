import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LegalTick } from '@/verify/types';
import { useI18n } from '@/i18n';
import { legalBlocks, type LegalBlock } from '@/verify/legalBlocks';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { fonts } from '@/theme';
import { useShowWhen } from '../fit';
import { asTyped, t2, v2Language } from '../i18n';
import { permissionReading } from '../i18n/reading';
import { shortRows, type ShortKind } from '../i18n/shortRows';
import { Pic } from '../pictures';
import { Between, Btn, C, Col, Icon, Row, Sheet, Side, SideLink, Txt, ic } from '../ui';
import { Text } from '../words';

/** Terms first, then the permissions (PLAN-CONSENT 2): the short rows, the text in its own window, and the ticks. */

/** A scroll that came within this many points of the last line has reached the end. */
const NEAR = 24;

/** The end of the text reached, kept for this text only: another text (another hash) has to be read again. */
export function useReadGate(hash: string | null | undefined, onChanged?: () => void) {
  const [readHash, setReadHash] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (!hash) return;
    if (seen.current !== null && seen.current !== hash) {
      setChanged(true);
      setReadHash(null);
      onChanged?.();
    }
    seen.current = hash;
  }, [hash]); // eslint-disable-line react-hooks/exhaustive-deps
  const read = !!hash && readHash === hash;
  return { read, changed: changed && !read, markRead: (h: string) => setReadHash(h) };
}

function Blocks({ blocks }: { blocks: readonly LegalBlock[] }) {
  return (
    <>
      {blocks.map((block, i) =>
        block.kind === 'li' ? (
          <View key={i} style={styles.li}>
            <Text style={styles.body}>•</Text>
            <Text style={[styles.body, { flex: 1 }]}>{block.text}</Text>
          </View>
        ) : (
          <Text key={i} style={block.kind === 'h' ? styles.head : styles.body}>
            {block.text}
          </Text>
        ),
      )}
    </>
  );
}

interface Spot {
  offset: number;
  view: number;
  content: number;
}

/** A scrolling text that knows when its end is on the screen, and can move one window down. */
function useEndWatch(onEnd: () => void) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const at = useRef<Spot>({ offset: 0, view: 0, content: 0 });
  const look = (next: Partial<Spot>) => {
    at.current = { ...at.current, ...next };
    const { offset, view, content } = at.current;
    if (view > 0 && content > 0 && offset + view >= content - NEAR) onEnd();
  };
  return {
    props: {
      ref,
      scrollEventThrottle: 16,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => look({ offset: e.nativeEvent.contentOffset.y, view: e.nativeEvent.layoutMeasurement.height, content: e.nativeEvent.contentSize.height }),
      onLayout: (e: LayoutChangeEvent) => look({ view: e.nativeEvent.layout.height }),
      onContentSizeChange: (_: number, content: number) => look({ content }),
    },
    down: () => {
      const { offset, view } = at.current;
      ref.current?.scrollTo({ y: offset + view * 0.9, animated: true });
    },
  };
}

function Tip({ onPress, urgent, testID }: { onPress: () => void; urgent?: boolean; testID: string }) {
  return (
    <View style={styles.tipRow} pointerEvents="box-none">
      <Pressable onPress={onPress} accessibilityRole="button" testID={testID} style={[styles.tip, urgent ? { backgroundColor: C.red } : null]}>
        <Txt v="small" w={700} color={C.white}>{`↓ ${t2('Scroll down to read')}`}</Txt>
      </Pressable>
    </View>
  );
}

/** The same text over the whole screen. With a screen reader the last thing on it is the button that says "read". */
export function FullTerms({ visible, blocks, onClose, onEnd, reader = false, testID }: { visible: boolean; blocks: readonly LegalBlock[]; onClose: () => void; onEnd?: () => void; reader?: boolean; testID: string }) {
  const insets = useSafeAreaInsets();
  const [ended, setEnded] = useState(false);
  const end = () => {
    setEnded(true);
    onEnd?.();
  };
  const watch = useEndWatch(() => {
    if (!reader) end();
  });
  if (!visible) return null;
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.page, { paddingTop: insets.top + 8 }]} testID={testID}>
        <View style={{ flex: 1 }}>
          <ScrollView {...watch.props} persistentScrollbar contentContainerStyle={styles.pageBody} testID={`${testID}-scroll`}>
            <Blocks blocks={blocks} />
            {reader && onEnd ? (
              <Btn
                label="End of the text. Tap to go on"
                onPress={() => {
                  end();
                  onClose();
                }}
                testID={`${testID}-end`}
              />
            ) : null}
          </ScrollView>
          {!reader && onEnd && !ended ? <Tip onPress={watch.down} testID={`${testID}-tip`} /> : null}
        </View>
        <View style={[styles.pageFoot, { paddingBottom: 12 + insets.bottom }]}>
          <Btn label="Done" onPress={onClose} testID={`${testID}-done`} />
        </View>
      </View>
    </Modal>
  );
}

function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isScreenReaderEnabled?.()?.then((v) => {
      if (alive) setOn(v === true);
    });
    const sub = AccessibilityInfo.addEventListener?.('screenReaderChanged', (v: boolean) => setOn(v));
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return on;
}

export interface LegalReadProps {
  summaryHtml?: string | null;
  bodyHtml?: string | null;
  version?: string | null;
  /** Which text this is: the server's hash. */
  hash?: string | null;
  /** The end has been reached before (the page was left and opened again). */
  read?: boolean;
  /** Told once for each text. Without it the text is only shown. */
  onReadEnd?: (hash: string) => void;
  /** A locked tick was tapped, or the button: say what is waited for. */
  warn?: boolean;
  changed?: boolean;
  testID: string;
}

/** The full text in its own window, with the tip to scroll, the "end reached" line and the full page. */
export function LegalRead({ summaryHtml, bodyHtml, version, hash, read = false, onReadEnd, warn = false, changed = false, testID }: LegalReadProps) {
  const { t } = useI18n();
  const { height, fontScale } = useWindowDimensions();
  const support = useSupport();
  const reader = useScreenReader();
  const [open, setOpen] = useState(false);
  const key = hash ?? `${version ?? ''}:${(summaryHtml ?? '').length}:${(bodyHtml ?? '').length}`;
  const blocks = useMemo(() => legalBlocks(`${summaryHtml ?? ''}${bodyHtml ?? ''}`), [summaryHtml, bodyHtml]);
  const [readKey, setReadKey] = useState<string | null>(null);
  const done = read || readKey === key;
  const told = useRef<string | null>(null);
  const end = () => {
    if (!onReadEnd || told.current === key) return;
    told.current = key;
    setReadKey(key);
    onReadEnd(key);
  };
  // Nothing to read is read.
  useEffect(() => {
    if (blocks.length === 0) end();
  }, [key, blocks.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const watch = useEndWatch(() => {
    if (!reader) end();
  });
  const spot = useShowWhen(warn && !done);
  const window = fontScale >= 1.3 ? height * 0.5 : Math.min(420, Math.max(260, height * 0.38));
  if (blocks.length === 0) return null;
  const gate = !!onReadEnd;
  return (
    <View ref={spot} collapsable={false} style={{ gap: 8 }}>
      <Between>
        <Txt v="lbl">The full text</Txt>
        {version ? <Txt v="tiny" muted>{t('verify.version', { version })}</Txt> : null}
      </Between>
      {changed ? <Txt v="small" w={700} color={C.redText} testID={`${testID}-changed`}>The terms were updated. Please read again.</Txt> : null}
      {reader ? (
        <Btn label="Read the full text" variant="line" onPress={() => setOpen(true)} testID={`${testID}-toggle`} />
      ) : (
        <>
          <View style={[styles.window, warn && !done ? { borderColor: C.red } : null]}>
            <ScrollView {...watch.props} key={key} nestedScrollEnabled persistentScrollbar style={{ maxHeight: window }} contentContainerStyle={styles.windowBody} testID={`${testID}-full`}>
              <Blocks blocks={blocks} />
            </ScrollView>
            {gate && !done ? (
              <>
                <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0)', '#FFFFFF']} style={styles.fade} />
                <Tip onPress={watch.down} urgent={warn} testID={`${testID}-tip`} />
              </>
            ) : null}
          </View>
          <Txt v="link" size={14} onPress={() => setOpen(true)} testID={`${testID}-toggle`}>Open on full page</Txt>
        </>
      )}
      {gate && done ? <Txt v="small" w={700} color={C.green} testID={`${testID}-read`}>{`✓ ${t2('You reached the end')}`}</Txt> : null}
      {gate && !done && warn ? <Txt v="small" w={700} color={C.redText} testID={`${testID}-wait`}>Read to the end first</Txt> : null}
      {v2Language() !== 'en' ? (
        <Txt v="tiny" muted onPress={support.phone ? () => openUrl(callUrl(support.phone!)) : undefined} testID={`${testID}-help`}>
          The full text is in English. Want it explained? Call us.
        </Txt>
      ) : null}
      <FullTerms visible={open} blocks={blocks} onClose={() => setOpen(false)} onEnd={gate ? end : undefined} reader={reader} testID={`${testID}-page`} />
    </View>
  );
}

/** The short picture rows, two side by side; null when the server's "In short" is not the one they were written for. */
export function ShortRows({ kind, summaryHtml, testID }: { kind: ShortKind; summaryHtml?: string | null; testID?: string }) {
  const rows = shortRows(kind, summaryHtml);
  if (!rows) return null;
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <Side>
        {rows.map((row) => (
          <View key={row.head} style={styles.row}>
            <Pic name={row.pic} size={32} />
            <Txt v="small" w={700}>{t2(row.head, row.values)}</Txt>
            <Txt v="tiny" muted>{t2(row.line, row.values)}</Txt>
          </View>
        ))}
      </Side>
      <Txt v="tiny" muted>This is a short guide. The full text below is what you agree to.</Txt>
    </View>
  );
}

interface LockTickProps {
  on: boolean;
  /** The text above has not been read to its end. */
  locked?: boolean;
  warn?: boolean;
  onToggle: () => void;
  onLocked?: () => void;
  /** Everything the tick says, for a screen reader. */
  label: string;
  testID?: string;
  below?: ReactNode;
  children: ReactNode;
}

/** A consent tick that waits for the text to be read: grey until then, and a tap says why. Never ticked for anyone. */
export function LockTick({ on, locked = false, warn = false, onToggle, onLocked, label, testID, below, children }: LockTickProps) {
  const spot = useShowWhen(warn && !locked);
  const [tapped, setTapped] = useState(false);
  // The reason shows for a moment under the tick that was tapped, not under every tick tried.
  useEffect(() => {
    if (!tapped) return;
    const timer = setTimeout(() => setTapped(false), 2500);
    return () => clearTimeout(timer);
  }, [tapped]);
  return (
    <Col gap={4}>
      <View ref={spot} collapsable={false} style={[styles.tickBox, on ? styles.tickBoxOn : null, warn && !locked ? { borderColor: C.red } : null, locked ? styles.locked : null]}>
        <Pressable
          onPress={() => {
            if (!locked) return onToggle();
            setTapped(true);
            onLocked?.();
          }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: on, disabled: locked }}
          accessibilityLabel={label}
          testID={testID}
          style={styles.tickRow}
        >
          <View style={[styles.tick, on ? { backgroundColor: C.green, borderColor: C.green } : null, locked ? { backgroundColor: C.line } : null]}>{on ? <Icon d={ic.check} size={16} color={C.white} sw={3.2} /> : null}</View>
          <View style={{ flex: 1 }}>{children}</View>
        </Pressable>
        {below}
      </View>
      {locked && tapped ? <Txt v="tiny" w={700} color={C.redText}>Read to the end first</Txt> : null}
      {warn && !locked ? <Txt v="tiny" w={600} color={C.redText}>Please tick this to continue</Txt> : null}
    </Col>
  );
}

/** A description this short is shown whole. */
const SHORT = 110;

/** The first sentence of a long description; null when there is nothing to fold away. */
export function firstSentence(text: string): string | null {
  if (text.length <= SHORT) return null;
  const first = /^[\s\S]*?[.।](?=\s)/.exec(text)?.[0];
  return first && first.length < text.length ? first : null;
}

/**
 * One permission: its name, and what it says. A long one shows its first sentence; the first tap on it opens the whole
 * text and ticks it together, so all of it is on the screen at the moment of the yes.
 */
export function PermissionTick({ consent, on, locked, warn, onToggle, onLocked, testID, textTestID }: {
  consent: LegalTick;
  on: boolean;
  locked?: boolean;
  warn?: boolean;
  onToggle: () => void;
  onLocked?: () => void;
  testID?: string;
  textTestID?: string;
}) {
  const words = permissionReading(consent) ?? consent;
  const title = `${words.title}${consent.required || consent.title.includes('(optional)') ? '' : ` ${t2('(if you want)')}`}`;
  const short = firstSentence(words.description);
  const [open, setOpen] = useState(false);
  return (
    <LockTick
      on={on}
      locked={locked}
      warn={warn}
      onLocked={onLocked}
      testID={testID}
      label={`${title}: ${words.description}`}
      onToggle={() => {
        if (short && !open && !on) setOpen(true);
        onToggle();
      }}
      below={
        short ? (
          <Txt v="link" size={14} onPress={() => setOpen((x) => !x)} style={styles.more} testID={textTestID ? `${textTestID}-more` : undefined}>
            {open ? 'Less' : 'More'}
          </Txt>
        ) : null
      }
    >
      <Col gap={2}>
        <Txt v="small" w={700}>{asTyped(title)}</Txt>
        <Txt v="tiny" testID={textTestID}>{asTyped(short && !open ? short : words.description)}</Txt>
      </Col>
    </LockTick>
  );
}

/** What is said right above the permissions. */
export function ConsentNotice({ kind }: { kind: 'job_seeker' | 'business' }) {
  return (
    <Col gap={4}>
      <Txt v="small" muted>We use your details only for these things.</Txt>
      <Txt v="small" muted>{kind === 'job_seeker' ? 'You can take a permission back any time: Me, then Privacy, then My permissions.' : 'You can take a permission back at any time: ask us under Contact.'}</Txt>
      <Txt v="small" muted>Not happy? Write to our Grievance Officer under Help. You can also complain to the Data Protection Board.</Txt>
    </Col>
  );
}

/** The two small links under the ticks: the privacy notice, and the permissions in English when another language shows. */
export function ConsentLinks({ consents, onPrivacy, privacyTestID, englishTestID }: { consents: readonly LegalTick[]; onPrivacy: () => void; privacyTestID: string; englishTestID: string }) {
  const [english, setEnglish] = useState(false);
  const translated = consents.some((c) => permissionReading(c));
  return (
    <>
      {translated ? <Txt v="tiny" muted>This is the English text in your language, to help you read it. You agree to the English text.</Txt> : null}
      <Side>
        <SideLink key="privacy" label="Read the privacy notice" onPress={onPrivacy} testID={privacyTestID} />
        {translated ? <SideLink key="english" label="See the English text" onPress={() => setEnglish(true)} testID={englishTestID} /> : null}
      </Side>
      <Sheet visible={english} title="The English text" onClose={() => setEnglish(false)}>
        {consents.map((c) => (
          <Row key={c.purpose} align="flex-start">
            <Text style={[styles.body, { flex: 1 }]}>{`${c.title}: ${c.description}`}</Text>
          </Row>
        ))}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  window: { backgroundColor: C.white, borderWidth: 1.5, borderColor: C.line, borderRadius: 14, overflow: 'hidden' },
  windowBody: { padding: 14, paddingBottom: 44, gap: 8 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 40 },
  tipRow: { position: 'absolute', left: 0, right: 0, bottom: 8, alignItems: 'center' },
  tip: { backgroundColor: C.blue, borderRadius: 999, minHeight: 36, justifyContent: 'center', paddingHorizontal: 16 },
  body: { fontFamily: fonts.body500, fontSize: 14, lineHeight: 21, color: C.navy },
  head: { fontFamily: fonts.body700, fontSize: 15, lineHeight: 22, color: C.navy, marginTop: 6 },
  li: { flexDirection: 'row', gap: 8 },
  page: { flex: 1, backgroundColor: C.white },
  pageBody: { padding: 18, paddingBottom: 56, gap: 10 },
  pageFoot: { paddingHorizontal: 18, paddingTop: 8 },
  row: { flexGrow: 1, gap: 4, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.white },
  tickBox: { borderRadius: 14, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.white },
  tickBoxOn: { backgroundColor: '#F3FBF7', borderColor: C.greenLine },
  locked: { backgroundColor: '#EEF1F7', opacity: 0.6 },
  tickRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 10, paddingHorizontal: 12 },
  tick: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: '#7385A8', backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  more: { paddingLeft: 48, paddingBottom: 8, paddingTop: 2 },
});
