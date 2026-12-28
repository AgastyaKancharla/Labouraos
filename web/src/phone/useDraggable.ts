import { useCallback, useEffect, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

interface Spot {
  x: number;
  y: number;
}

/** Keeps the card fully on screen. */
function clampSpot(spot: Spot, el: HTMLElement | null): Spot {
  const w = el?.offsetWidth ?? 280;
  const h = el?.offsetHeight ?? 56;
  const maxX = Math.max(0, window.innerWidth - w - 8);
  const maxY = Math.max(0, window.innerHeight - h - 8);
  return { x: Math.min(Math.max(8, spot.x), maxX), y: Math.min(Math.max(8, spot.y), maxY) };
}

/**
 * Owner, 18 Dec 2026: "they can drag that thing wherever they want"; 28 Dec 2026: so does the incoming-call card.
 * Drag the card itself (mouse or touch, not its buttons), or move it with the arrow keys on the grip. The spot is kept
 * for this session; until it is moved the card stays where its CSS puts it.
 */
export function useDraggable(storageKey: string) {
  // State, not a ref: the card comes and goes (a call rings, ends), and each new one must be measured.
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [spot, setSpot] = useState<Spot | null>(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      const parsed = saved ? (JSON.parse(saved) as Spot) : null;
      return parsed && Number.isFinite(parsed.x) && Number.isFinite(parsed.y) ? parsed : null;
    } catch {
      return null;
    }
  });
  const keep = useCallback(
    (next: Spot) => {
      setSpot(next);
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // storage blocked: kept for this page only
      }
    },
    [storageKey],
  );
  const moved = spot !== null;
  // A smaller window, or the card growing (a call starts, a pill is opened), must not leave any of it off screen.
  useEffect(() => {
    if (!moved || !el) return;
    const reclamp = () =>
      setSpot((s) => {
        if (!s) return s;
        const next = clampSpot(s, el);
        return next.x === s.x && next.y === s.y ? s : next;
      });
    reclamp();
    window.addEventListener('resize', reclamp);
    const watcher = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(reclamp) : null;
    watcher?.observe(el);
    return () => {
      window.removeEventListener('resize', reclamp);
      watcher?.disconnect();
    };
  }, [moved, el]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!el || e.button > 0 || (e.target as HTMLElement).closest('button, a, input, select, textarea')) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const dx = e.clientX - box.left;
      const dy = e.clientY - box.top;
      const move = (ev: PointerEvent) => keep(clampSpot({ x: ev.clientX - dx, y: ev.clientY - dy }, el));
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    },
    [el, keep],
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      const step = e.shiftKey ? 80 : 20;
      const moves: Record<string, Spot> = { ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step }, ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 } };
      const by = moves[e.key];
      if (!by) return;
      e.preventDefault();
      const box = el?.getBoundingClientRect();
      const from = spot ?? { x: box?.left ?? 16, y: box?.top ?? window.innerHeight - 72 };
      keep(clampSpot({ x: from.x + by.x, y: from.y + by.y }, el));
    },
    [el, keep, spot],
  );

  const style: CSSProperties | undefined = spot ? { left: spot.x, top: spot.y, bottom: 'auto', right: 'auto' } : undefined;
  return { ref, style, onPointerDown, onKeyDown };
}
