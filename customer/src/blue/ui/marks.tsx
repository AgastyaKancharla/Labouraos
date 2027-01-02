import { useEffect, useState, type ComponentProps } from 'react';
import { Animated, Easing, Image, View, type ColorValue, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { images, type DotShape } from '../images';
import { C } from '../theme';
import { useStill } from './context';
import { ICONS, type IconName } from './icons';
import { LETTERS } from './letters';

export type { IconName } from './icons';

/** A line icon of the design: `<Icon n="bell" size={23} color={C.white} />`. */
export function Icon({ n, size = 22, color = C.ink, sw = 1.9, style }: { n: IconName; size?: number; color?: ColorValue; sw?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={[{ flexShrink: 0 }, style]} aria-hidden>
      <Path d={ICONS[n]} stroke={color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** LABOURA in its own letters: `<Wordmark width={258} color={C.white} />`. In a sentence just write Laboura in a Txt. */
export function Wordmark({ width = 160, color = C.navy }: { width?: number; color?: ColorValue }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Laboura">
      <Svg width={width} height={(width * 148) / 970} viewBox="0 0 970 148">
        <Path d={LETTERS} fill={color} />
      </Svg>
    </View>
  );
}

/** The emblem: three people in a pin above a handshake. */
export function Logo({ width = 78 }: { width?: number }) {
  return <Image source={images.pics.emblem} style={{ width, height: (width * 486) / 512 }} resizeMode="contain" accessibilityLabel="Laboura" accessibilityRole="image" />;
}

/** A dot-art picture ("living dots"). It floats a little, and stands still when the phone asks for less movement. */
export function Dots({ shape, size = 136, still = false, style }: { shape: DotShape; size?: number; still?: boolean; style?: ComponentProps<typeof Animated.View>['style'] }) {
  const move = useState(() => new Animated.Value(0))[0];
  const quiet = useStill() || still;
  useEffect(() => {
    if (quiet) return;
    const half = (toValue: number) => Animated.timing(move, { toValue, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([half(1), half(0)]));
    loop.start();
    return () => loop.stop();
  }, [move, quiet]);
  return (
    <Animated.View aria-hidden style={[{ width: size, height: size, flexShrink: 0, transform: [{ translateY: move.interpolate({ inputRange: [0, 1], outputRange: [0, -5] }) }] }, style]}>
      <Image source={images.dots[shape]} style={{ width: '118%', height: '118%', margin: '-9%' }} resizeMode="contain" />
    </Animated.View>
  );
}
