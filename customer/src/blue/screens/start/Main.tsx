import { useEffect, useState } from 'react';
import { Animated, Easing, Image, Pressable, useWindowDimensions, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { images } from '../../images';
import { reset, useParams } from '../../nav';
import { useStart } from '../../state/session';
import { C, G } from '../../theme';
import { ErrorBox, Logo, Txt, useStill, Wordmark } from '../../ui';

/** How long the film plays, and how long the finished picture stays before the app goes on. */
const FILM_MS = 1290;
const STAY_MS = 350;

/**
 * App opens: black, a line of light, two lids open like an eye, and a shine passes: under 1.5 seconds. Then it goes on by
 * itself (or at once with a tap): language, number, or the person's own Home. With less movement asked for, it is a still picture.
 */
export default function Main() {
  const { width, height } = useWindowDimensions();
  const still = useStill();
  const open = useIsFocused();
  const { stay } = useParams();
  const { start, retry } = useStart();
  const time = useState(() => new Animated.Value(0))[0];
  const [done, setDone] = useState(false);
  const to = 'to' in start ? start.to : null;

  useEffect(() => {
    // One clock for the whole film; each part takes its own piece of it.
    const film = Animated.timing(time, { toValue: FILM_MS, duration: FILM_MS, easing: Easing.linear, useNativeDriver: true });
    film.start();
    const timer = setTimeout(() => setDone(true), FILM_MS + STAY_MS);
    return () => {
      clearTimeout(timer);
      film.stop();
    };
  }, [time]);

  // Only while it is the page in front: a tapped notification may have opened its own page over it.
  useEffect(() => {
    if (done && open && to && !(__DEV__ && stay)) reset(to);
  }, [done, open, to, stay]);

  const at = (from: number, until: number, a: number, b: number, curve: (x: number) => number) =>
    time.interpolate({
      inputRange: Array.from({ length: 9 }, (_, i) => from + ((until - from) * i) / 8),
      outputRange: Array.from({ length: 9 }, (_, i) => a + (b - a) * curve(i / 8)),
      extrapolate: 'clamp',
    });
  const lid = Easing.bezier(0.7, 0, 0.2, 1);
  // Two black lids, a little round like an eye.
  const lidSize = height * 0.56;
  const round = width * 1.15;
  const side = { position: 'absolute', left: -width * 0.65, right: -width * 0.65, height: lidSize, backgroundColor: '#000' } as const;
  const sky = Math.max(96, Math.min(150, height * 0.17));

  return (
    <Pressable onPress={() => setDone(true)} accessibilityRole="button" accessibilityLabel="Laboura" style={{ flex: 1, backgroundColor: C.black, overflow: 'hidden' }} testID="main-film">
      <Animated.View style={{ flex: 1, alignItems: 'center', paddingTop: sky, paddingHorizontal: 18, backgroundImage: G.hero, transform: still ? [] : [{ scale: at(140, 1290, 1.22, 1, Easing.bezier(0.16, 0.9, 0.25, 1)) }] }}>
        <Image source={images.pics['open-land']} style={{ position: 'absolute', left: 0, bottom: height <= 720 ? -26 : 0, width, height: (width * 1230) / 1170 }} />
        <Logo width={168} />
        <View style={{ marginTop: 28 }}>
          <Wordmark width={258} color={C.white} />
        </View>
        <Txt center style={{ marginTop: 18, maxWidth: 350, fontSize: 16.5, fontWeight: '600', color: '#C6D5F5' }}>
          The right people, right when you need them.
        </Txt>
      </Animated.View>
      {still ? null : (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
          <Animated.View style={{ ...side, top: 0, borderBottomLeftRadius: round, borderBottomRightRadius: round, transform: [{ translateY: at(200, 660, 0, -lidSize * 1.02, lid) }] }} />
          <Animated.View style={{ ...side, bottom: 0, borderTopLeftRadius: round, borderTopRightRadius: round, transform: [{ translateY: at(200, 660, 0, lidSize * 1.02, lid) }] }} />
          <Animated.View style={{ position: 'absolute', left: '-20%', right: '-20%', top: '50%', height: 5, marginTop: -2, opacity: time.interpolate({ inputRange: [20, 195, 520], outputRange: [0, 1, 0], extrapolate: 'clamp' }), backgroundImage: 'radial-gradient(50% 50% at 50% 50%, #fff 0%, #9CC6FF 30%, rgba(28,98,232,0) 100%)', transform: [{ scaleX: time.interpolate({ inputRange: [20, 195, 520], outputRange: [0.01, 1, 1.2], extrapolate: 'clamp' }) }, { scaleY: time.interpolate({ inputRange: [195, 520], outputRange: [1, 7], extrapolate: 'clamp' }) }] }} />
          <Animated.View style={{ position: 'absolute', top: '-20%', bottom: '-20%', left: 0, width: '46%', opacity: time.interpolate({ inputRange: [500, 725, 1250], outputRange: [0, 1, 0], extrapolate: 'clamp' }), backgroundImage: 'linear-gradient(90deg, rgba(255,255,255,0), rgba(200,225,255,.34), rgba(255,255,255,0))', transform: [{ translateX: at(500, 1250, -220, 620, Easing.inOut(Easing.ease)) }, { skewX: '-16deg' }] }} />
        </View>
      )}
      {done && 'error' in start ? (
        <View style={{ position: 'absolute', left: 20, right: 20, bottom: 60 }}>
          <ErrorBox error={start.error} onRetry={retry} />
        </View>
      ) : null}
    </Pressable>
  );
}
