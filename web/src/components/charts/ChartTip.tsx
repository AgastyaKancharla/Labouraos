import './charts.css';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';

/**
 * The one hover-and-tap box for every chart in the console (owner, 27 Dec 2026: "when I hover on any graph it should show
 * me the details there"). It says three things in plain words: the exact label (a day, a week, a trade, a person), the
 * number(s), and what each number counts. On a computer it shows while the pointer is over the bar (or the bar has the
 * keyboard focus); on a phone a tap on the bar shows it and it stays until a tap elsewhere or Escape.
 *
 * The box is drawn on the page itself (not inside the chart), so a chart that scrolls inside, or a table, never cuts it off.
 *
 * Use: `const tip = useChartTip();` spread `{...tip.bind(key, content)}` on every bar, and put `<ChartTip tip={tip.shown} />`
 * anywhere in the chart. `bind(key, content, { pin: false })` is for a bar that is itself a button: a tap does the
 * button's job and the tip is only shown, never held. `{ at: 'pointer' }` puts the box over the pointer instead of over
 * the middle of a long bar.
 */

export interface TipLine {
  /** What is counted: "Registered", "Open", "Payments". */
  name: string;
  /** The number as it is read: "12", "₹2,891". */
  value: string;
  /** Plain words for what the number counts. */
  meaning?: string;
}

export interface TipContent {
  /** The exact label: "23 Dec (today so far)", "Plumber", "21–27 Dec". */
  label: string;
  lines: readonly TipLine[];
  /** One sentence under the numbers when the whole bar needs it ("A person with two trades is counted in each."). */
  note?: string;
  /** A last small line, e.g. "Tap to open the list". */
  hint?: string;
}

export interface ShownTip {
  key: string;
  content: TipContent;
  /** Viewport pixels: the middle of the bar (or the pointer) and the top of it (the bottom, when `below`). */
  x: number;
  y: number;
  below: boolean;
  pinned: boolean;
}

export interface TipOptions {
  pin?: boolean;
  at?: 'center' | 'pointer';
}

/** A bar close to the top of the window gets the box underneath instead of on top. */
const FLIP_BELOW_PX = 110;

export function useChartTip() {
  const lastPointer = useRef<string>('');
  const [shown, setShown] = useState<ShownTip | null>(null);

  const place = useCallback((el: Element, key: string, content: TipContent, pinned: boolean, options: TipOptions, clientX?: number): ShownTip => {
    const r = el.getBoundingClientRect();
    const below = r.top < FLIP_BELOW_PX;
    const x = options.at === 'pointer' && typeof clientX === 'number' && clientX > 0 ? Math.min(Math.max(clientX, r.left), r.right) : r.left + r.width / 2;
    return { key, content, x, y: below ? r.bottom : r.top, below, pinned };
  }, []);

  const clear = useCallback(() => setShown(null), []);

  // A tap anywhere else, Escape, or any scrolling closes the box.
  const open = shown !== null;
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target && typeof target.closest === 'function' && target.closest('[data-chart-tip]')) return;
      setShown(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShown(null);
    };
    const onScroll = () => setShown(null);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  const bind = useCallback(
    (key: string, content: TipContent, options: TipOptions = {}) => ({
      'data-chart-tip': '',
      onPointerDown: (e: ReactPointerEvent<Element>) => {
        lastPointer.current = e.pointerType || '';
      },
      onMouseEnter: (e: MouseEvent<Element>) => {
        const el = e.currentTarget;
        const x = e.clientX;
        setShown((s) => (s && s.key === key && s.pinned ? s : place(el, key, content, false, options, x)));
      },
      onMouseLeave: () => setShown((s) => (s && s.key === key && !s.pinned ? null : s)),
      onFocus: (e: FocusEvent<Element>) => {
        const el = e.currentTarget;
        setShown((s) => (s && s.key === key && s.pinned ? s : place(el, key, content, false, options)));
      },
      onBlur: () => setShown((s) => (s && s.key === key ? null : s)),
      // A tap (or a click with no mouse before it) pins the box; a click with a mouse keeps it as the hover left it.
      onClick: (e: MouseEvent<Element>) => {
        const el = e.currentTarget;
        const x = e.clientX;
        const withMouse = lastPointer.current === 'mouse' || lastPointer.current === 'pen';
        lastPointer.current = '';
        if (withMouse || options.pin === false) {
          setShown((s) => (s && s.key === key ? s : place(el, key, content, false, options, x)));
          return;
        }
        setShown((s) => (s && s.key === key && s.pinned ? null : place(el, key, content, true, options, x)));
      },
    }),
    [place],
  );

  return { shown, bind, clear };
}

/** The box itself. Renders nothing while no bar is picked. */
export function ChartTip({ tip }: { tip: ShownTip | null }) {
  const id = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);

  // Keep the box inside the window on the left and right.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!tip || !box) {
      setShift(0);
      return;
    }
    const w = box.offsetWidth;
    const room = document.documentElement.clientWidth;
    if (!w || !room) {
      setShift(0);
      return;
    }
    const margin = 8;
    const left = tip.x - w / 2;
    const clamped = Math.min(Math.max(margin, left), Math.max(margin, room - w - margin));
    setShift(clamped - left);
  }, [tip]);

  if (!tip || typeof document === 'undefined') return null;
  const { content } = tip;
  return createPortal(
    <div
      ref={boxRef}
      id={id}
      role="tooltip"
      className={tip.below ? 'ctip below' : 'ctip'}
      style={{ left: tip.x, top: tip.y, transform: `translate(calc(-50% + ${shift}px), ${tip.below ? '8px' : 'calc(-100% - 8px)'})` }}
    >
      <p className="ctip-label">{content.label}</p>
      {content.lines.map((l) => (
        <div className="ctip-line" key={l.name}>
          <p className="ctip-row">
            <span className="ctip-name">{l.name}</span>
            <b className="ctip-val">{l.value}</b>
          </p>
          {l.meaning && <p className="ctip-meaning">{l.meaning}</p>}
        </div>
      ))}
      {content.note && <p className="ctip-meaning">{content.note}</p>}
      {content.hint && <p className="ctip-hint">{content.hint}</p>}
    </div>,
    document.body,
  );
}
