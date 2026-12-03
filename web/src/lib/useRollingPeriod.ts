import { useEffect, useRef } from 'react';
import { istDateKey } from './format/date';
import { periodFor, type Period } from './period';
import { useClock, useNow } from './useNow';

/**
 * Keeps a preset period (Today / This week / This month) on the current IST
 * day. A screen works out its preset once, when it opens; a page left open past
 * midnight in India would otherwise keep yesterday's range (4 Dec, 00:10 IST:
 * "This week" still 27 Nov – 3 Dec, so a credit dated 4 Dec was not shown).
 * When the IST day changes, the preset moves on to the new day. A custom
 * range, or no period ("Any date"), is never touched.
 */
export function useRollingPeriod(value: Period | null, onChange: (period: Period) => void): void {
  const clock = useClock();
  const today = istDateKey(useNow(60_000));
  const seen = useRef(today);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  useEffect(() => {
    if (seen.current === today) return;
    seen.current = today;
    const { value: current, onChange: change } = latest.current;
    if (!current || current.preset === 'custom') return;
    const fresh = periodFor(current.preset, clock());
    if (fresh.from !== current.from || fresh.to !== current.to) change(fresh);
  }, [today, clock]);
}
