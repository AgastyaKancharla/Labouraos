/**
 * The short film "How Laboura works" that the welcome screen's play button opens (owner, 25 Dec 2026).
 * It is drawn by the app itself, in the app's own look (little boards, painted words): six moving pictures with one line
 * of words each, 30 seconds, no sound. So it needs
 * no video file and no player, adds nothing to the app's size, and a new language is only a new line of words
 * (see data/howItWorks.ts). A filmed video with a voice can take its place later.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet,  View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './words';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts } from '@/theme';
import { FILM_SCENES, FILM_WORDS, SCENE_MS, type FilmArt, type FilmLang } from './data/howItWorks';
import { C, Icon, Logo, ic } from './ui';

const PLAY = 'M8 5v14l11-7z';

/** Comes in between two moments of the scene (0 = its start, 1 = its end): fades in and grows to full size. */
function pop(t: Animated.Value, from: number, to: number) {
  const inputRange = [from, to];
  return {
    opacity: t.interpolate({ inputRange, outputRange: [0, 1], extrapolate: 'clamp' }),
    transform: [{ scale: t.interpolate({ inputRange, outputRange: [0.6, 1], extrapolate: 'clamp' }) }],
  };
}

/** Comes in between two moments of the scene by sliding up into place. */
function rise(t: Animated.Value, from: number, to: number) {
  const inputRange = [from, to];
  return {
    opacity: t.interpolate({ inputRange, outputRange: [0, 1], extrapolate: 'clamp' }),
    transform: [{ translateY: t.interpolate({ inputRange, outputRange: [18, 0], extrapolate: 'clamp' }) }],
  };
}

type Paint = 'blue' | 'white';

interface SignProps {
  t: Animated.Value;
  from: number;
  size?: number;
  /** Blue with a white line, like a board; or white. */
  paint?: Paint;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

/** One piece of a picture: a little painted board. */
function Sign({ t, from, size = 72, paint = 'blue', style, children }: SignProps) {
  return (
    <Animated.View style={[st.sign, { width: size, height: size, backgroundColor: paint === 'blue' ? C.blue : C.white }, pop(t, from, from + 0.12), style]}>
      {paint === 'blue' ? <View pointerEvents="none" style={st.signLine} /> : null}
      {children}
    </Animated.View>
  );
}

/** What is drawn on a little board: white on blue, navy on white. */
const ink = (paint: Paint): string => (paint === 'blue' ? C.white : C.navy);

/** A small green tick on the corner of a board. */
function Tick({ t, from }: { t: Animated.Value; from: number }) {
  return (
    <Animated.View style={[st.tick, pop(t, from, from + 0.1)]}>
      <Icon d={ic.check} size={14} color={C.white} sw={3} />
    </Animated.View>
  );
}

/** A line that grows between two bubbles. */
function Link({ t, from }: { t: Animated.Value; from: number }) {
  const scaleX = t.interpolate({ inputRange: [from, from + 0.18], outputRange: [0, 1], extrapolate: 'clamp' });
  return <Animated.View style={[st.link, { transform: [{ scaleX }] }]} />;
}

/** The moving picture of one scene. It has no words, so it is the same in every language. */
function Art({ kind, t }: { kind: FilmArt; t: Animated.Value }) {
  if (kind === 'bridge') {
    return (
      <View style={st.artRow}>
        <Sign t={t} from={0} paint="white">
          <Icon d={ic.users} size={34} color={ink('white')} />
        </Sign>
        <Link t={t} from={0.2} />
        <Animated.View style={pop(t, 0.36, 0.5)}>
          <Logo size={64} />
        </Animated.View>
        <Link t={t} from={0.2} />
        <Sign t={t} from={0.1}>
          <Icon d={ic.briefcase} size={34} color={ink('blue')} />
        </Sign>
      </View>
    );
  }
  if (kind === 'look') {
    return (
      <View style={st.artCol}>
        <Sign t={t} from={0} paint="white">
          <Icon d={ic.search} size={34} color={ink('white')} />
        </Sign>
        {[0.14, 0.24, 0.34].map((from, i) => (
          <Animated.View key={from} style={[st.rowCard, rise(t, from, from + 0.12)]}>
            <View style={[st.rowDot, { backgroundColor: i === 1 ? C.blue : C.white }]} />
            <View style={st.rowLines}>
              <View style={[st.rowLine, { width: '70%' }]} />
              <View style={[st.rowLine, { width: '45%', backgroundColor: C.onHero }]} />
            </View>
          </Animated.View>
        ))}
      </View>
    );
  }
  if (kind === 'check') {
    return (
      <View style={st.artRow}>
        <Sign t={t} from={0} paint="white">
          <Icon d={ic.doc} size={32} color={ink('white')} />
          <Tick t={t} from={0.34} />
        </Sign>
        <Sign t={t} from={0.2} size={96} style={st.gapSide}>
          <Icon d={ic.shield} size={48} color={ink('blue')} />
        </Sign>
        <Sign t={t} from={0.1} paint="white">
          <Icon d={ic.camera} size={32} color={ink('white')} />
          <Tick t={t} from={0.42} />
        </Sign>
      </View>
    );
  }
  if (kind === 'pay') {
    return (
      <View style={st.artCol}>
        <Sign t={t} from={0} size={96}>
          <Icon d={ic.rupee} size={48} color={ink('blue')} />
        </Sign>
        <Animated.Text style={[st.price, rise(t, 0.16, 0.3)]}>₹499</Animated.Text>
        <Animated.View style={[st.once, pop(t, 0.32, 0.44)]}>
          <Text style={st.onceT}>1×</Text>
        </Animated.View>
      </View>
    );
  }
  if (kind === 'interested') {
    return (
      <View style={st.artRow}>
        <Sign t={t} from={0} paint="white">
          <Icon d={ic.user} size={34} color={ink('white')} />
          <Tick t={t} from={0.24} />
        </Sign>
        <Link t={t} from={0.44} />
        <Sign t={t} from={0.5} size={84} paint="white">
          <Icon d={ic.phone} size={38} color={ink('white')} />
        </Sign>
        <Link t={t} from={0.44} />
        <Sign t={t} from={0.1}>
          <Icon d={ic.briefcase} size={34} color={ink('blue')} />
          <Tick t={t} from={0.34} />
        </Sign>
      </View>
    );
  }
  return (
    <View style={st.artCol}>
      <View style={st.artRow}>
        {[0, 0.1, 0.2].map((from, i) => (
          <Sign key={from} t={t} from={from} size={64} paint="white" style={i === 1 ? st.gapSide : null}>
            <Text style={st.slot}>{i + 1}</Text>
          </Sign>
        ))}
      </View>
      <View style={[st.artRow, st.gapTop]}>
        <Sign t={t} from={0.4} size={64}>
          <Icon d={ic.rupee} size={30} color={ink('blue')} />
        </Sign>
        <Animated.View style={[st.orLine, pop(t, 0.5, 0.6)]} />
        <Sign t={t} from={0.56} size={64}>
          <Text style={[st.slot, { color: C.white }]}>+3</Text>
        </Sign>
      </View>
    </View>
  );
}

interface FilmProps {
  lang: FilmLang;
  onClose: () => void;
}

/** The film while it is open: it plays by itself, scene after scene, and can be paused, stepped and played again. */
function Film({ lang, onClose }: FilmProps) {
  const insets = useSafeAreaInsets();
  const words = FILM_WORDS[lang];
  const last = FILM_SCENES.length - 1;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [done, setDone] = useState(false);
  /** Goes up on every step by hand, so the film starts moving again even when the scene number stays the same. */
  const [turn, setTurn] = useState(0);
  const [t] = useState(() => new Animated.Value(0));
  /** How far the scene has played (0 to 1), kept so that Play goes on from where Pause stopped. */
  const at = useRef(0);

  useEffect(() => {
    const id = t.addListener(({ value }) => {
      at.current = value;
    });
    return () => t.removeListener(id);
  }, [t]);

  useEffect(() => {
    if (paused || done) return undefined;
    const run = Animated.timing(t, {
      toValue: 1,
      duration: Math.max(1, Math.round(SCENE_MS * (1 - at.current))),
      easing: Easing.linear,
      useNativeDriver: false,
    });
    run.start(({ finished }) => {
      if (!finished) return;
      if (index >= last) {
        setDone(true);
        return;
      }
      t.setValue(0);
      setIndex(index + 1);
    });
    return () => run.stop();
  }, [index, paused, done, turn, last, t]);

  const show = (scene: number) => {
    t.setValue(0);
    setDone(false);
    setPaused(false);
    setIndex(Math.max(0, Math.min(last, scene)));
    setTurn((n) => n + 1);
  };
  const next = () => {
    if (index >= last) {
      t.setValue(1);
      setDone(true);
      return;
    }
    show(index + 1);
  };

  const scene = FILM_SCENES[index] ?? FILM_SCENES[0]!;
  const width = t.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'], extrapolate: 'clamp' });

  return (
    <View style={[st.page, { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 18 }]} testID="film">
      <View style={st.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {FILM_SCENES.map((s, i) => (
          <View key={s.art} style={st.bar}>
            {i < index || done ? <View style={[st.barFill, st.full]} /> : i === index ? <Animated.View style={[st.barFill, { width }]} /> : null}
          </View>
        ))}
      </View>

      <View style={st.head}>
        <Logo size={36} />
        <Text style={st.heading} numberOfLines={1}>
          {words.heading}
        </Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={words.close} hitSlop={8} style={st.round} testID="film-close">
          <Icon d={ic.x} size={20} color={C.white} sw={2.6} />
        </Pressable>
      </View>

      <Pressable
        style={st.stage}
        onPress={() => (done ? show(0) : setPaused((p) => !p))}
        accessibilityRole="button"
        accessibilityLabel={done ? words.again : paused ? words.play : words.pause}
        testID="film-stage"
      >
        <View style={st.art}>
          <Art kind={scene.art} t={t} />
        </View>
        <Animated.Text accessibilityRole="header" style={[st.title, lang === 'en' ? st.titleEn : null, rise(t, 0, 0.08)]} testID="film-title">
          {scene.title[lang]}
        </Animated.Text>
        <Animated.Text style={[st.line, rise(t, 0.04, 0.14)]} testID="film-line">
          {scene.line[lang]}
        </Animated.Text>
        {index === last ? <Animated.Text style={[st.never, rise(t, 0.6, 0.72)]}>{words.never}</Animated.Text> : null}
      </Pressable>

      {done ? (
        <View style={st.controls}>
          <Pressable onPress={() => show(0)} accessibilityRole="button" style={[st.wide, st.wideLine]} testID="film-again">
            <Text style={[st.wideT, { color: C.white }]}>{words.again}</Text>
          </Pressable>
          <Pressable onPress={onClose} accessibilityRole="button" style={[st.wide, { backgroundColor: C.gold }]} testID="film-done">
            <Text style={[st.wideT, { color: C.navy }]}>{words.close}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={st.controls}>
          <Pressable onPress={() => show(index - 1)} accessibilityRole="button" accessibilityLabel={words.back} style={st.round} testID="film-back">
            <Icon d={ic.back} size={22} color={C.white} sw={2.6} />
          </Pressable>
          <Pressable
            onPress={() => setPaused((p) => !p)}
            accessibilityRole="button"
            accessibilityLabel={paused ? words.play : words.pause}
            style={st.big}
            testID="film-pause"
          >
            {paused ? <Icon d={PLAY} size={26} color={C.navy} fill /> : <Icon d={ic.pause} size={26} color={C.navy} sw={3} />}
          </Pressable>
          <Pressable onPress={next} accessibilityRole="button" accessibilityLabel={words.next} style={st.round} testID="film-next">
            <Icon d={ic.chev} size={22} color={C.white} sw={2.6} />
          </Pressable>
        </View>
      )}
    </View>
  );
}

interface HowItWorksProps {
  visible: boolean;
  lang: FilmLang;
  onClose: () => void;
}

/** The film over the whole screen. Each opening starts it from its first scene. */
export function HowItWorks({ visible, lang, onClose }: HowItWorksProps) {
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      {visible ? <Film lang={lang} onClose={onClose} /> : null}
    </Modal>
  );
}

const st = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.navy, paddingHorizontal: 20 },
  bars: { flexDirection: 'row', gap: 5 },
  bar: { flex: 1, height: 6, backgroundColor: C.blue, overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: C.white },
  full: { width: '100%' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  heading: { flex: 1, fontFamily: fonts.body700, fontSize: 17, lineHeight: 24, color: C.white },
  round: { width: 48, height: 48, borderRadius: 4, borderWidth: 2, borderColor: C.white, alignItems: 'center', justifyContent: 'center' },
  big: { width: 72, height: 56, borderRadius: 4, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },

  stage: { flex: 1, justifyContent: 'center' },
  art: { height: 230, alignItems: 'center', justifyContent: 'center' },
  artRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  artCol: { alignItems: 'center', justifyContent: 'center', gap: 10 },
  gapSide: { marginHorizontal: 14 },
  gapTop: { marginTop: 16 },
  sign: { borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  signLine: { position: 'absolute', top: 4, left: 4, right: 4, bottom: 4, borderWidth: 2, borderRadius: 2, borderColor: C.white },
  tick: { position: 'absolute', right: -6, top: -6, width: 26, height: 26, borderRadius: 2, backgroundColor: C.green, borderWidth: 2, borderColor: C.white, alignItems: 'center', justifyContent: 'center' },
  link: { width: 34, height: 4, backgroundColor: C.white, marginHorizontal: 6 },
  rowCard: { width: 220, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 2, borderColor: C.white, borderRadius: 5, paddingVertical: 8, paddingHorizontal: 10 },
  rowDot: { width: 26, height: 26, borderRadius: 3, borderWidth: 2, borderColor: C.white },
  rowLines: { flex: 1, gap: 6 },
  rowLine: { height: 6, backgroundColor: C.white },
  // The price is painted like a board's word: white with the gold shadow.
  price: { fontFamily: fonts.display800, fontSize: 56, lineHeight: 62, color: C.white, textShadowColor: C.gold, textShadowOffset: { width: 3, height: 3 }, textShadowRadius: 0.1 },
  once: { paddingVertical: 2, paddingHorizontal: 14, borderRadius: 2, backgroundColor: C.white },
  onceT: { fontFamily: fonts.display700, fontSize: 20, lineHeight: 26, color: C.navy },
  slot: { fontFamily: fonts.display800, fontSize: 30, lineHeight: 34, color: C.navy },
  orLine: { width: 28, height: 4, backgroundColor: C.white, marginHorizontal: 10 },

  title: { fontFamily: fonts.display800, fontSize: 30, lineHeight: 42, color: C.white, textAlign: 'center', marginTop: 8 },
  titleEn: { fontSize: 36, lineHeight: 40, textTransform: 'uppercase', letterSpacing: 0.4 },
  line: { fontFamily: fonts.body500, fontSize: 18, lineHeight: 29, color: C.onHero, textAlign: 'center', marginTop: 10 },
  never: { fontFamily: fonts.body700, fontSize: 16, lineHeight: 24, color: C.white, textAlign: 'center', marginTop: 14 },

  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 22, minHeight: 64 },
  wide: { flex: 1, minHeight: 54, borderRadius: 4, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  wideLine: { borderWidth: 2, borderColor: C.white },
  wideT: { fontFamily: fonts.body700, fontSize: 18, lineHeight: 24, textAlign: 'center' },
});
