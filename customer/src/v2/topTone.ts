import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname } from 'expo-router';

/**
 * The strip behind the phone's clock has the colour of the page under it: blue over a blue page top, white over a
 * white one. The page that is open says which; pages waiting under it say nothing.
 */
export type TopTone = 'blue' | 'light';

let tone: TopTone = 'blue';
const listeners = new Set<() => void>();

function setTopTone(next: TopTone): void {
  if (next === tone) return;
  tone = next;
  listeners.forEach((tell) => tell());
}

const listen = (tell: () => void) => {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
};

/** For the layout that draws the strip. */
export function useTopTone(): TopTone {
  return useSyncExternalStore(listen, () => tone, () => tone);
}

/** For a page top: its own colour, while its page is the one that is open. */
export function useOwnTopTone(own: TopTone): void {
  const path = usePathname();
  const mine = useRef(path);
  useEffect(() => {
    if (path === mine.current) setTopTone(own);
  }, [path, own]);
}
