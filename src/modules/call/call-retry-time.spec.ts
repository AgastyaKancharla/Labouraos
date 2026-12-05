import { RETRY_AFTER_MINUTES, nextDayRetryAt, nextRetryAt } from './call-retry-time';

/** 2026-11-11 in IST; times written as IST and compared as UTC. */
const ist = (hhmm: string, day = '2026-11-11') => new Date(`${day}T${hhmm}:00+05:30`);
/** Morning or evening, as the contact attempt records it: by the IST hour of the call. */
const half = (at: Date) => (Number(at.toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false })) < 12 ? 'am' : 'pm');

describe('retry time after an unanswered call (owner, 5 Dec 2026: no calling window)', () => {
  it('is a few hours later', () => {
    expect(RETRY_AFTER_MINUTES).toBe(180);
    expect(nextRetryAt(ist('14:10')).toISOString()).toBe(ist('17:10').toISOString());
  });

  it('moves a morning miss to the afternoon of the same day, so the day has a morning and an evening try', () => {
    expect(nextRetryAt(ist('10:05')).toISOString()).toBe(ist('13:05').toISOString());
    // An early-morning miss: never before noon, so the second try is an evening (pm) try.
    const early = nextRetryAt(ist('06:00'));
    expect(early.toISOString()).toBe(ist('12:00').toISOString());
    expect(half(ist('06:00'))).toBe('am');
    expect(half(early)).toBe('pm');
    expect(half(nextRetryAt(ist('11:59')))).toBe('pm');
  });

  it('is not held back to 9 AM: a late-evening miss is retried a few hours later, after midnight', () => {
    expect(nextRetryAt(ist('20:30')).toISOString()).toBe(ist('23:30').toISOString());
    expect(nextRetryAt(ist('23:30')).toISOString()).toBe(ist('02:30', '2026-11-12').toISOString());
  });

  it('handles a miss just after midnight IST (still the same IST day, retried at noon)', () => {
    expect(nextRetryAt(new Date('2026-11-10T18:45:00Z')).toISOString()).toBe(ist('12:00').toISOString());
  });
});

describe('follow-up retry the next day', () => {
  it('goes to tomorrow at the start of the office day, whatever time today it was missed', () => {
    expect(nextDayRetryAt(ist('10:00'), '09:30').toISOString()).toBe(ist('09:30', '2026-11-12').toISOString());
    expect(nextDayRetryAt(ist('23:30'), '09:30').toISOString()).toBe(ist('09:30', '2026-11-12').toISOString());
    expect(nextDayRetryAt(ist('20:30'), 'bad').toISOString()).toBe(ist('09:30', '2026-11-12').toISOString());
  });
});
