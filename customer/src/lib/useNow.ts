import { useEffect, useState } from 'react';

/**
 * The time now, refreshed every `everyMs` (a minute by default), for
 * countdowns ("in 3 hours"). Read in an effect, never during render.
 */
export function useNow(everyMs: number = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
