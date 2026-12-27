/**
 * A screen that is only a little taller than the phone shrinks to fit, so nobody has to scroll for one last line
 * (owner, 25 Dec 2026: "in some screens there is a small scroll down, just a small text"). A screen that is much
 * longer than the phone keeps its scroll.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Keyboard, ScrollView, TextInput, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';
import { scrollFor } from './keyboard';

/** A page shrinks by at most this much to fit. Anything longer scrolls: smaller letters, and edges that no longer line up with the page's name, are worse than a short scroll. */
export const MIN_FIT = 0.94;
/** A page that must be seen whole, like the PIN keys, may shrink more. */
export const WHOLE_FIT = 0.84;

/** How much to shrink content of this height so it fits a phone of that height: 1 means "leave it as it is". */
export function fitScale(content: number, view: number, least = MIN_FIT): number {
  if (!(content > 0) || !(view > 0)) return 1;
  if (content <= view + 1) return 1;
  const scale = Math.floor((view / content) * 1000) / 1000;
  return scale >= least ? scale : 1;
}

type Scroller = ComponentRef<typeof ScrollView>;

/** An object, so that a test can see when a page goes up. */
export const scroll = { up: (scroller: Scroller | null) => scroller?.scrollTo({ y: 0, animated: false }) };

type Spot = ComponentRef<typeof View>;
const Reveal = createContext<(spot: Spot) => void>(() => {});

/**
 * How a page marks what still needs an answer: false, or how many times the person tapped the button without it. A new tap
 * brings the first marked box into sight again.
 */
export type Marked = boolean | number;

/** Brings a box that still needs an answer into sight the moment it is marked; of several, the first one on the page. */
export function useShowWhen(marked: Marked) {
  const spot = useRef<Spot>(null);
  const reveal = useContext(Reveal);
  useEffect(() => {
    if (marked && spot.current) reveal(spot.current);
  }, [marked, reveal]);
  return spot;
}

const ToTop = createContext<() => void>(() => {});

/**
 * Opens the page at its top again whenever this changes: a next step put into the same page must not open half way down.
 * `onOpen` false: only a change counts, not the first time it is known (a card among others, a payment being loaded).
 */
export function useTopOn(page: string | number | null, onOpen = true) {
  const toTop = useContext(ToTop);
  const last = useRef<string | number | null>(null);
  useEffect(() => {
    if (page === null || last.current === page) return;
    if (onOpen || last.current !== null) toTop();
    last.current = page;
  }, [page, onOpen, toTop]);
}

interface FitScrollProps {
  /** Must be seen whole: it may shrink more before it scrolls. */
  whole?: boolean;
  /** Which step or page this is. When it changes, the scroll goes back to the top. */
  page?: string | number;

  style?: StyleProp<ViewStyle>;
  /** The padding and gaps of the content (what a ScrollView takes as `contentContainerStyle`). */
  contentStyle?: StyleProp<ViewStyle>;
  /** The content is at least as tall as the phone, so a `flex: 1` spacer inside it pushes the last buttons down. */
  grow?: boolean;
  /** Short content stands a little above the middle of the free room; content that fills the phone starts at the top as always. */
  middle?: boolean;
  /** A tall page top (the home's ID card) that moves away with the page, so it never eats a small phone's room. */
  top?: ReactNode;
  testID?: string;
  children?: ReactNode;
}

/**
 * The scrolling body of a screen. It measures the phone's room and the content's own height (the content is always
 * laid out at its full size, so the measure never depends on the shrink), and shrinks the picture when it nearly fits.
 */
export function FitScroll({ page = '', style, contentStyle, grow, whole = false, middle = false, top, testID, children }: FitScrollProps) {
  const scroller = useRef<Scroller>(null);
  const toTop = useCallback(() => scroll.up(scroller.current), []);
  const shown = useRef(page);
  useEffect(() => {
    if (shown.current !== page) toTop();
    shown.current = page;
  }, [page, toTop]);
  const at = useRef(0);
  const marked = useRef<Spot | null>(null);
  const reveal = useCallback((spot: Spot) => {
    // The boxes report in the order they stand on the page: the first one wins.
    if (marked.current) return;
    marked.current = spot;
    setTimeout(() => {
      marked.current = null;
      scroller.current?.measureInWindow((_x, top) =>
        spot.measureInWindow((_sx, y) => scroller.current?.scrollTo({ y: Math.max(0, at.current + y - top - 24), animated: true })),
      );
    }, 60);
  }, []);
  useEffect(() => {
    let waits: ReturnType<typeof setTimeout>[] = [];
    const show = Keyboard.addListener('keyboardDidShow', () => {
      // After the page has made room for the keyboard: bring the box being typed in, and what is right under it, above it.
      // Twice, because a slow phone takes longer to make that room.
      const look = () => {
        const box = TextInput.State.currentlyFocusedInput();
        const page = scroller.current;
        if (!box || !page) return;
        page.measureInWindow((_x, top, _w, height) =>
          box.measureInWindow((_bx, boxTop, _bw, boxHeight) => {
            const by = scrollFor({ top: boxTop, bottom: boxTop + boxHeight }, { top, bottom: top + height });
            if (by > 0) page.scrollTo({ y: at.current + by, animated: false });
          }),
        );
      };
      waits = [setTimeout(look, 120), setTimeout(look, 500)];
    });
    return () => {
      waits.forEach(clearTimeout);
      show.remove();
    };
  }, []);
  const [view, setView] = useState({ w: 0, h: 0 });
  const [content, setContent] = useState(0);
  const [above, setAbove] = useState(0);

  const onView = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    // While the keyboard is open the room (shorter, or taller when the page's top makes way) does not count: the page must not jump.
    setView((v) => (v.h > 0 && Keyboard.isVisible() ? v : v.w === width && v.h === height ? v : { w: width, h: height }));
  }, []);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    at.current = e.nativeEvent.contentOffset.y;
  }, []);
  const onContent = useCallback((e: LayoutChangeEvent) => {
    const height = Math.round(e.nativeEvent.layout.height);
    setContent((c) => (c === height ? c : height));
  }, []);

  const onTop = useCallback((e: LayoutChangeEvent) => {
    const height = Math.round(e.nativeEvent.layout.height);
    setAbove((h) => (h === height ? h : height));
  }, []);

  const room = top ? view.h - above : view.h;
  const scale = fitScale(content, room, whole ? WHOLE_FIT : MIN_FIT);
  const shrunk = scale < 1;
  const free = middle && content > 0 ? Math.max(0, room - content) : 0;
  return (
    <ScrollView ref={scroller} style={style} onLayout={onView} onScroll={onScroll} scrollEventThrottle={32} keyboardShouldPersistTaps="handled" testID={testID}>
      {top ? <View collapsable={false} onLayout={onTop}>{top}</View> : null}
      {/*
        `collapsable={false}` on both: Android leaves a View without a look of its own out of the real screen. These two get
        their look only while the page is shrunk, so a page that starts or stops shrinking (an error line comes or goes under
        a box) would move every box to a new parent, and the box being typed in would lose the keyboard after one letter.
      */}
      <View collapsable={false} style={shrunk ? { height: Math.floor(content * scale), overflow: 'hidden' } : free > 40 ? { marginTop: Math.round(free * 0.4) } : null}>
        <View
          collapsable={false}
          onLayout={onContent}
          testID={testID ? `${testID}-content` : undefined}
          style={[
            contentStyle,
            grow && room > 0 ? { minHeight: room } : null,
            shrunk ? { transform: [{ scale }], transformOrigin: ['50%', '0%', 0] } : null,
          ]}
        >
          <ToTop.Provider value={toTop}>
            <Reveal.Provider value={reveal}>{children}</Reveal.Provider>
          </ToTop.Provider>
        </View>
      </View>
    </ScrollView>
  );
}
