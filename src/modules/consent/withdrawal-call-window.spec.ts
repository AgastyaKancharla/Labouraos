import { LIVE_CALL_MAX_MINUTES, withdrawalCallInWindow } from './withdrawal-call-window';

const now = new Date('2026-11-29T11:00:00Z');
const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000);

describe('Which call allows a consent withdrawal (CA12, 29 Nov browser test)', () => {
  it('during a live answered call (no end yet) → allowed', () => {
    expect(withdrawalCallInWindow({ answered: true, answeredAt: minsAgo(1), endedAt: null }, now, 60)).toBe(true);
  });

  it('just after the call, inside the policy window → allowed; after it → refused', () => {
    expect(withdrawalCallInWindow({ answered: true, answeredAt: minsAgo(10), endedAt: minsAgo(5) }, now, 60)).toBe(true);
    expect(withdrawalCallInWindow({ answered: true, answeredAt: minsAgo(70), endedAt: minsAgo(61) }, now, 60)).toBe(false);
  });

  it('never answered → refused, live or ended', () => {
    expect(withdrawalCallInWindow({ answered: false, answeredAt: null, endedAt: null }, now, 60)).toBe(false);
    expect(withdrawalCallInWindow({ answered: false, answeredAt: null, endedAt: minsAgo(1) }, now, 60)).toBe(false);
  });

  it(`a "live" call answered more than ${LIVE_CALL_MAX_MINUTES} min ago (end signal lost) → refused`, () => {
    expect(withdrawalCallInWindow({ answered: true, answeredAt: minsAgo(LIVE_CALL_MAX_MINUTES + 1), endedAt: null }, now, 60)).toBe(false);
  });

  it('times in the future are refused', () => {
    expect(withdrawalCallInWindow({ answered: true, answeredAt: minsAgo(-5), endedAt: null }, now, 60)).toBe(false);
    expect(withdrawalCallInWindow({ answered: true, answeredAt: minsAgo(1), endedAt: minsAgo(-1) }, now, 60)).toBe(false);
  });
});
