import { createContext, useContext, useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** 0 = roomy … 3 = tightest. A page with `<Screen fit>` sits closer together, step by step, until it needs no scroll. */
export const FitContext = createContext<0 | 1 | 2 | 3>(0);
export const useFit = (): 0 | 1 | 2 | 3 => useContext(FitContext);

/** The style of the text around a nested Txt. */
export const TextContext = createContext<TextStyle | null>(null);

/** Turns to true when the Indian fonts are in, so every text is drawn again with them. */
export const FontsContext = createContext(false);

/** Room at the top under the phone's own bar (the design's 44), and at the bottom over its home line. */
export function useRoom(): { top: number; foot: number; tabs: number } {
  const { top, bottom } = useSafeAreaInsets();
  return {
    top: top || (Platform.OS === 'web' ? 44 : 24),
    foot: bottom ? bottom + 8 : 28,
    tabs: bottom || 22,
  };
}

/** The person asked the phone for less movement: everything stands still. */
export function useStill(): boolean {
  const [still, setStill] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      if (live) setStill(on);
    });
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => {
      live = false;
      listener.remove();
    };
  }, []);
  return still;
}
