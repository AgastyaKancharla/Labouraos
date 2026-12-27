/**
 * Laboura's own sign (owner, 27 Dec 2026): a painted shop board in Laboura's blue with a white inner line, hung on two
 * hooks. A vacancy, a job, a fixed interview and the shop's own name are boards; a person who needs an answer is a navy
 * plate under it; everyone and everything else is a slat. Not live: the board is pale, off its hooks, its lamp out.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { fonts } from '@/theme';
import { t2, tallScript } from './i18n';
import { OnGround } from './ink';
import { C, Icon, Txt, ic, signCase, tall } from './ui';

export type BoardTone = 'blue' | 'white' | 'navy' | 'unlit';

const BOARD: Record<BoardTone, { bg: string; line: string; edge: string; word: string; shadow: string | null }> = {
  blue: { bg: C.blue, line: C.white, edge: C.blue, word: C.white, shadow: C.gold },
  navy: { bg: C.navy, line: C.white, edge: C.navy, word: C.white, shadow: C.gold },
  white: { bg: C.white, line: C.blue, edge: C.navy, word: C.blue, shadow: C.gold },
  unlit: { bg: C.unlit, line: C.navy, edge: C.unlit, word: C.navy, shadow: null },
};

const NATIVE = process.env.EXPO_OS !== 'web';

/** The board drops onto its hooks and swings once. Only when `drop` is asked for, and never when the phone asks for less movement. */
function useDrop(drop: boolean) {
  const [fall] = useState(() => new Animated.Value(drop ? 0 : 1));
  const [swing] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!drop) return;
    let on = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((still) => {
      if (!on) return;
      if (still) return fall.setValue(1);
      Animated.sequence([
        Animated.timing(fall, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }),
        Animated.timing(swing, { toValue: -1, duration: 170, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }),
        Animated.timing(swing, { toValue: 0.6, duration: 190, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
        Animated.timing(swing, { toValue: 0, duration: 160, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
      ]).start();
    });
    return () => {
      on = false;
    };
  }, [drop, fall, swing]);
  return {
    transformOrigin: 'top',
    transform: [{ translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] }) }, { rotate: swing.interpolate({ inputRange: [-1, 1], outputRange: ['-2deg', '2deg'] }) }],
  } as const;
}

interface BoardProps {
  /** Blue: yours, or the first one. White and navy: other shops' boards in a row. Unlit: not live. */
  tone?: BoardTone;
  /** The hooks it hangs on; an unlit board shows two empty pegs instead. */
  hooks?: boolean;
  /** Drops onto its hooks once: a vacancy that has just gone live. */
  drop?: boolean;
  /** A board in a row of boards: less room inside. */
  small?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children?: ReactNode;
}

export function Board({ tone = 'blue', hooks = true, drop = false, small = false, onPress, accessibilityLabel, style, testID, children }: BoardProps) {
  const look = BOARD[tone];
  const moving = useDrop(drop);
  const off = tone === 'unlit';
  const inside = (
    <>
      <View pointerEvents="none" style={[st.inner, { borderColor: look.line }, off ? st.innerOff : null]} />
      {children}
    </>
  );
  const box: StyleProp<ViewStyle> = [st.board, small ? st.boardSmall : null, { backgroundColor: look.bg, borderColor: look.edge }];
  return (
    <OnGround.Provider value={tone === 'blue' ? 'blue' : tone === 'navy' ? 'navy' : 'page'}>
      <Animated.View style={[hooks ? { paddingTop: off ? 26 : 12 } : null, moving, style]}>
        {onPress ? (
          <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={box} testID={testID}>
            {inside}
          </Pressable>
        ) : (
          <View style={box} testID={testID}>
            {inside}
          </View>
        )}
        {hooks ? (off ? <Pegs /> : <Hooks />) : null}
      </Animated.View>
    </OnGround.Provider>
  );
}

function Hooks() {
  return (
    <View pointerEvents="none" style={st.hooks}>
      {[0, 1].map((i) => (
        <View key={i} style={st.hook}>
          <View style={st.hookBar} />
          <View style={st.hookDot} />
        </View>
      ))}
    </View>
  );
}

function Pegs() {
  return (
    <View pointerEvents="none" style={[st.hooks, { top: 6 }]}>
      <View style={st.peg} />
      <View style={st.peg} />
    </View>
  );
}

/** The top line of a board: what it is on the left, how it stands on the right. */
export function BoardTop({ label, right, live }: { label?: string; right?: ReactNode; live?: boolean }) {
  return (
    <View style={st.top}>
      {label ? <Label style={{ flexShrink: 1 }}>{label}</Label> : <View />}
      {live === undefined ? right : <Lamp on={live} />}
    </View>
  );
}

/** Short painted words: WANTED, LIVE, YOUR SHOP. */
export function Label({ color, style, children }: { color?: string; style?: StyleProp<TextStyle>; children: string }) {
  const words = t2(children);
  return (
    <OnGround.Consumer>
      {(ground) => <Text style={[{ fontFamily: fonts.display700, fontSize: 15.5, lineHeight: 20, color: color ?? (ground === 'page' ? C.navy : C.white) }, tall(20), signCase(words), style]}>{words}</Text>}
    </OnGround.Consumer>
  );
}

/** The lamp of a vacancy: green while people can see it. */
export function Lamp({ on }: { on: boolean }) {
  return (
    <View style={st.lampRow}>
      {on ? (
        <View style={st.lampRing}>
          <View style={st.lamp} />
        </View>
      ) : (
        <View style={st.lampOff} />
      )}
      <Label color={on ? undefined : C.grey}>{on ? 'Live' : 'Not live yet'}</Label>
    </View>
  );
}

/** Marks that stand on or under a letter take no room of their own. */
const MARKS = /\p{M}/gu;

/**
 * How big the words can be painted in this much room: the longest word must fit whole, and a few short words stay on one
 * line when they can. A trade is never cut off with dots.
 */
export function wordSize(words: string, room: number, max: number, script: 'latin' | 'indian'): number {
  const wide = script === 'latin' ? 0.47 : 0.66;
  const long = (text: string) => Math.max(1, text.replace(MARKS, '').length);
  const oneLine = room / (long(words) * wide);
  if (oneLine >= max * 0.6) return Math.floor(Math.min(max, oneLine));
  const longest = Math.max(...words.split(/\s+/).map(long));
  return Math.floor(Math.max(24, Math.min(max * 0.6, room / (longest * wide))));
}

interface WordProps {
  children: string;
  /** The biggest it may be painted. */
  size?: number;
  /** The width it has, when that is not the whole board. */
  room?: number;
  tone?: BoardTone;
  /** No painted shadow: a name on a plate or a slat. */
  plain?: boolean;
  color?: string;
  header?: boolean;
  style?: StyleProp<TextStyle>;
  testID?: string;
}

/** The big painted word. English in capitals; the Indian letters have none and stand taller. Give it words already in the app's language. */
export function Word({ children, size = 98, room, tone = 'blue', plain = false, color, header, style, testID }: WordProps) {
  const { width, fontScale } = useWindowDimensions();
  // The letters decide, not the language: a name typed in English stays English on a Kannada page.
  const indian = /[\u0900-\u0d7f]/.test(children);
  const grow = Math.min(fontScale, 1.15);
  const px = wordSize(children, (room ?? Math.min(width, 480) - 76) / grow, indian ? size * 0.78 : size, indian ? 'indian' : 'latin');
  const look = BOARD[tone];
  const off = px > 60 ? 3 : 2;
  return (
    <Text
      maxFontSizeMultiplier={1.15}
      accessibilityRole={header ? 'header' : undefined}
      testID={testID}
      style={[
        { fontFamily: fonts.display800, fontSize: px, color: color ?? look.word, lineHeight: Math.round(px * (indian ? 1.36 : 1.02)), letterSpacing: indian ? 0 : px * 0.02 },
        indian ? null : { textTransform: 'uppercase' },
        plain || !look.shadow ? null : { textShadowColor: look.shadow, textShadowOffset: { width: off, height: off }, textShadowRadius: 0.1 },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

/** A person's name, painted without a shadow. White on a plate, navy on the page. */
export function Name({ children, size = 54, room, header, style }: { children: string; size?: number; room?: number; header?: boolean; style?: StyleProp<TextStyle> }) {
  return (
    <OnGround.Consumer>
      {(ground) => (
        <Word plain size={size} room={room} header={header} color={ground === 'page' ? C.navy : C.white} style={style}>
          {children}
        </Word>
      )}
    </OnGround.Consumer>
  );
}

/** Big numbers side by side, each with its words under it: "6 years / of work". They wrap with large letters. */
export function Numbers({ items, style }: { items: readonly { n: string; unit?: string; under?: string }[]; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[st.numbers, style]}>
      {items.map((item) => (
        <View key={`${item.n}${item.unit ?? ''}${item.under ?? ''}`}>
          <Txt v="big">
            {item.n}
            {item.unit ? <Text style={{ fontSize: 17 }}>{` ${t2(item.unit)}`}</Text> : null}
          </Txt>
          {item.under ? <Txt v="tiny" muted>{item.under}</Txt> : null}
        </View>
      ))}
    </View>
  );
}

/** One plain thing in a frame: a person who suits, a door to a page. Two stand side by side; with large letters they stack. */
export function Slat({ title, line, right, dot, onPress, testID, children }: { title: string; line?: string | null; right?: ReactNode; dot?: 'green'; onPress?: () => void; testID?: string; children?: ReactNode }) {
  const inside = (
    <>
      <View style={st.slatTop}>
        <Name size={30} room={118} style={{ flexShrink: 1 }}>{title}</Name>
        {right}
      </View>
      {line ? (
        <View style={st.slatLine}>
          {dot ? <View style={st.dot} /> : null}
          <Txt v="tiny" style={{ flexShrink: 1 }}>{line}</Txt>
        </View>
      ) : null}
      {children}
    </>
  );
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" style={st.slat} testID={testID}>{inside}</Pressable>
  ) : (
    <View style={st.slat} testID={testID}>{inside}</View>
  );
}

/** Slats next to each other. */
export function Rack({ children }: { children?: ReactNode }) {
  return <View style={st.rack}>{children}</View>;
}

/** Where people or things will hang once there are some: empty dashed slats and one quiet line. Never a drawing. */
export function EmptyRack({ line, count = 2, testID }: { line: string; count?: 1 | 2; testID?: string }) {
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <View style={st.rack}>
        {Array.from({ length: count }, (_, i) => (
          <View key={i} style={[st.slat, st.slatEmpty]} />
        ))}
      </View>
      <Txt v="tiny" muted>{line}</Txt>
    </View>
  );
}

/** A line of a rate list that opens a page: "Language ........ English". */
export function RateLink({ k, v, onPress, testID }: { k: string; v?: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={st.rate} testID={testID}>
      <Txt v="body" w={600} style={{ flexShrink: 1 }}>{k}</Txt>
      <View style={st.dots} />
      {v ? <Txt v="money" style={{ flexShrink: 1, textAlign: 'right' }}>{v}</Txt> : <Icon d={ic.chev} size={20} sw={2.6} />}
    </Pressable>
  );
}

/** One answer of a few, in a line with a round mark: a time, a plan. The chosen one has a gold line under it. */
export function Option({ on, title, line, value, onPress, testID, children }: { on: boolean; title: string; line?: string | null; value?: string; onPress: () => void; testID?: string; children?: ReactNode }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }} style={[st.option, on ? st.optionOn : null]} testID={testID}>
      <View style={st.radio}>{on ? <View style={st.radioDot} /> : null}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="body" w={700}>{title}</Txt>
        {line ? <Txt v="tiny" muted>{line}</Txt> : null}
        {children}
      </View>
      {value ? <Txt v="money">{value}</Txt> : null}
    </Pressable>
  );
}

/** Whether the page is in one of the Indian scripts (they have no capitals). */
export { tallScript };

const st = StyleSheet.create({
  board: { borderRadius: 5, borderWidth: 2, paddingTop: 18, paddingBottom: 18, paddingHorizontal: 20 },
  boardSmall: { paddingTop: 16, paddingBottom: 14, paddingHorizontal: 14 },
  inner: { position: 'absolute', top: 4, left: 4, right: 4, bottom: 4, borderWidth: 2, borderRadius: 2 },
  innerOff: { borderStyle: 'dashed', borderWidth: 1.5 },
  hooks: { position: 'absolute', top: 0, left: 30, right: 30, flexDirection: 'row', justifyContent: 'space-between' },
  hook: { width: 14, alignItems: 'center' },
  hookBar: { width: 3, height: 10, backgroundColor: C.navy },
  hookDot: { width: 13, height: 13, borderRadius: 7, borderWidth: 1.5, borderColor: C.white, backgroundColor: C.navy },
  peg: { width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderColor: C.peg, marginHorizontal: 1.5 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, minHeight: 22 },
  lampRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  lampRing: { width: 19, height: 19, borderRadius: 10, backgroundColor: C.navy, borderWidth: 1.5, borderColor: C.white, alignItems: 'center', justifyContent: 'center' },
  lamp: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.lamp },
  lampOff: { width: 13, height: 13, borderRadius: 7, borderWidth: 2, borderColor: C.peg },
  numbers: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 22, rowGap: 8 },
  rack: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  slat: { flexGrow: 1, flexBasis: 144, minWidth: 144, minHeight: 74, justifyContent: 'center', gap: 4, backgroundColor: C.white, borderWidth: 2, borderColor: C.navy, borderRadius: 5, paddingVertical: 11, paddingHorizontal: 12 },
  slatTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  slatLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  slatEmpty: { borderStyle: 'dashed', borderWidth: 1.5, borderColor: C.peg },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.green },
  rate: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingVertical: 6 },
  dots: { flex: 1, minWidth: 12, height: 0, borderBottomWidth: 2, borderStyle: 'dotted', borderColor: C.dots },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingVertical: 8, borderBottomWidth: 1.5, borderBottomColor: C.line },
  optionOn: { borderBottomWidth: 4, borderBottomColor: C.gold },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: C.navy, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 13, height: 13, borderRadius: 7, backgroundColor: C.navy },
});
