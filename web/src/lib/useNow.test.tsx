import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { istDateKey } from './format/date';
import { DAY_CHECK_MS, NowContext, dayCheckState, useNow } from './useNow';

const BEFORE_MIDNIGHT = new Date('2026-12-03T18:25:00Z'); // 23:55 IST, 3 Dec
const LATER_SAME_DAY = new Date('2026-12-03T18:29:00Z'); // 23:59 IST, 3 Dec
const AFTER_MIDNIGHT = new Date('2026-12-03T18:40:00Z'); // 00:10 IST, 4 Dec (UTC still 3 Dec)

const renders: Record<string, number> = {};
function Today({ id }: { id: string }) {
  const now = useNow();
  renders[id] = (renders[id] ?? 0) + 1;
  return <span data-testid={id}>{istDateKey(now)}</span>;
}

describe('useNow() with no refresh moves on to the new IST day', () => {
  afterEach(() => vi.useRealTimers());

  it('one shared timer for every screen, a re-render only when the IST day changes, and the new day after midnight IST', async () => {
    vi.useFakeTimers();
    let now = BEFORE_MIDNIGHT;
    const clock = () => now;
    const view = render(
      <NowContext.Provider value={clock}>
        <Today id="a" />
        <Today id="b" />
        <Today id="c" />
      </NowContext.Provider>,
    );
    expect(screen.getByTestId('a')).toHaveTextContent('2026-12-03');
    expect(dayCheckState()).toEqual({ listeners: 3, running: true });
    expect(vi.getTimerCount()).toBe(1);

    // Same IST day: nothing re-renders.
    const before = { ...renders };
    now = LATER_SAME_DAY;
    await act(async () => {
      vi.advanceTimersByTime(DAY_CHECK_MS);
    });
    expect(renders).toEqual(before);

    // 00:10 IST on 4 Dec: every screen shows the new day within a minute.
    now = AFTER_MIDNIGHT;
    await act(async () => {
      vi.advanceTimersByTime(DAY_CHECK_MS);
    });
    for (const id of ['a', 'b', 'c']) expect(screen.getByTestId(id)).toHaveTextContent('2026-12-04');

    view.unmount();
    expect(dayCheckState()).toEqual({ listeners: 0, running: false });
    expect(vi.getTimerCount()).toBe(0);
  });
});
