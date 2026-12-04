import { createContext, useContext, useEffect, useState } from 'react';
import { istDateKey } from './format/date';

/**
 * The current time, injectable for tests (AGENTS.md: time-based logic uses
 * injectable time). Wrap a test in <NowContext.Provider value={() => fixed}>.
 */
export const NowContext = createContext<() => Date>(() => new Date());

/** How often the shared day check runs. */
export const DAY_CHECK_MS = 60_000;

/**
 * One timer for every screen that asked for no refresh: once a minute it lets
 * each of them check whether the IST day has changed. It runs only while at
 * least one such screen is mounted.
 */
const dayListeners = new Set<() => void>();
let dayTimer: ReturnType<typeof setInterval> | null = null;

function onDayCheck(listener: () => void): () => void {
  dayListeners.add(listener);
  if (dayTimer === null) dayTimer = setInterval(() => dayListeners.forEach((check) => check()), DAY_CHECK_MS);
  return () => {
    dayListeners.delete(listener);
    if (dayListeners.size === 0 && dayTimer !== null) {
      clearInterval(dayTimer);
      dayTimer = null;
    }
  };
}

/** How many screens the shared day timer serves, and whether it runs (for tests). */
export function dayCheckState(): { listeners: number; running: boolean } {
  return { listeners: dayListeners.size, running: dayTimer !== null };
}

/**
 * The current time; re-renders every `refreshMs` when given. With no refresh it
 * still moves on when the IST day changes (checked once a minute on the shared
 * timer), so a page left open past midnight in India never keeps yesterday's
 * date; within the same day it stays as it was and causes no re-render.
 */
export function useNow(refreshMs?: number): Date {
  const clock = useContext(NowContext);
  const [now, setNow] = useState(() => clock());
  useEffect(() => {
    if (refreshMs) {
      const id = setInterval(() => setNow(clock()), refreshMs);
      return () => clearInterval(id);
    }
    return onDayCheck(() => {
      const next = clock();
      setNow((current) => (istDateKey(current) === istDateKey(next) ? current : next));
    });
  }, [clock, refreshMs]);
  return now;
}

export function useClock(): () => Date {
  return useContext(NowContext);
}
