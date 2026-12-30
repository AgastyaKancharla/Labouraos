import { countGivenFromPile, lastShiftEnd } from './daily-share';

const at = (iso: string) => new Date(iso);
const START = at('2026-11-11T04:00:00.000Z'); // 9:30 AM IST

describe('daily share helpers (owner, 30 Dec 2026)', () => {
  it('the last shift end is today at 6:30 PM once it has passed, else yesterday', () => {
    const shift = { end: '18:30' };
    expect(lastShiftEnd(at('2026-11-11T12:59:00.000Z'), shift)).toEqual(at('2026-11-10T13:00:00.000Z'));
    expect(lastShiftEnd(at('2026-11-11T13:00:00.000Z'), shift)).toEqual(at('2026-11-11T13:00:00.000Z'));
    // 1 AM IST the next day still looks back to the evening before.
    expect(lastShiftEnd(at('2026-11-11T19:30:00.000Z'), shift)).toEqual(at('2026-11-11T13:00:00.000Z'));
  });

  it('counts people, not rings; a call missed today does not count; a pile person who rings again still does', () => {
    const old = at('2026-11-10T15:00:00.000Z');
    const given = at('2026-11-11T04:05:00.000Z');
    const noon = at('2026-11-11T06:30:00.000Z');
    const row = (key: string, createdAt: Date, assignedAt: Date) => ({ key, staffId: 'a', createdAt, assignedAt });
    expect(countGivenFromPile([row('p1', old, given), row('p1', old, given), row('p2', noon, noon)], START)).toEqual(new Map([['a', 1]]));
    expect(countGivenFromPile([row('p1', old, given), row('p1', noon, noon)], START)).toEqual(new Map([['a', 1]]));
    // Rang at noon, and only then were his older rings given too: that is today's call back.
    expect(countGivenFromPile([row('p3', old, noon), row('p3', noon, noon)], START)).toEqual(new Map());
  });
});
