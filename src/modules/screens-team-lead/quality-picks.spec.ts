import { PickableCall, pickWeekly, weekRange } from './quality-picks';

const call = (id: string, durationSec: number | null, agentOutcome: string | null = null): PickableCall => ({ id, durationSec, agentOutcome });
const kinds = (picks: Array<{ kind: string }>) => picks.map((p) => p.kind).sort();

const pool: PickableCall[] = [
  ...Array.from({ length: 8 }, (_, i) => call(`long-${i}`, 120 + i)),
  ...Array.from({ length: 4 }, (_, i) => call(`short-${i}`, 10 + i)),
  call('ni-1', 45, 'not_interested'),
  call('ni-2', 90, 'not_interested'),
  call('mid-1', 45),
  call('pay-1', 200),
];

describe('weekly picks', () => {
  it('gives 2 long, 1 short, 1 not interested and 1 payment-link call', () => {
    const picks = pickWeekly({ agentId: 'agent-1', weekKey: '2026-12-21', calls: pool, paymentLinkCallIds: new Set(['pay-1']) });
    expect(picks).toHaveLength(5);
    expect(kinds(picks)).toEqual(['long', 'long', 'not_interested', 'payment_link', 'short']);
    expect(picks.find((p) => p.kind === 'payment_link')?.callId).toBe('pay-1');
    const byId = new Map(pool.map((c) => [c.id, c]));
    for (const p of picks.filter((x) => x.kind === 'long')) expect(byId.get(p.callId)!.durationSec!).toBeGreaterThan(60);
    expect(byId.get(picks.find((p) => p.kind === 'short')!.callId)!.durationSec!).toBeLessThan(30);
    expect(byId.get(picks.find((p) => p.kind === 'not_interested')!.callId)!.agentOutcome).toBe('not_interested');
    expect(new Set(picks.map((p) => p.callId)).size).toBe(5);
  });

  it('fills the payment-link place with another random answered call when none exists', () => {
    const picks = pickWeekly({ agentId: 'agent-1', weekKey: '2026-12-21', calls: pool, paymentLinkCallIds: new Set() });
    expect(picks).toHaveLength(5);
    expect(kinds(picks)).toEqual(['long', 'long', 'not_interested', 'random', 'short']);
    expect(new Set(picks.map((p) => p.callId)).size).toBe(5);
  });

  it('is the same on every reload and differs by agent and by week', () => {
    const a = pickWeekly({ agentId: 'agent-1', weekKey: '2026-12-21', calls: pool, paymentLinkCallIds: new Set(['pay-1']) });
    const again = pickWeekly({ agentId: 'agent-1', weekKey: '2026-12-21', calls: [...pool].reverse(), paymentLinkCallIds: new Set(['pay-1']) });
    expect(again).toEqual(a);
    const otherWeek = pickWeekly({ agentId: 'agent-1', weekKey: '2026-12-28', calls: pool, paymentLinkCallIds: new Set(['pay-1']) });
    const otherAgent = pickWeekly({ agentId: 'agent-2', weekKey: '2026-12-21', calls: pool, paymentLinkCallIds: new Set(['pay-1']) });
    const longs = (p: typeof a) => p.filter((x) => x.kind === 'long').map((x) => x.callId).join();
    expect([longs(otherWeek), longs(otherAgent)]).not.toEqual([longs(a), longs(a)]);
  });

  it('gives as many as exist when fewer than 5 are available', () => {
    expect(pickWeekly({ agentId: 'a', weekKey: '2026-12-21', calls: [call('x', 100), call('y', 5)], paymentLinkCallIds: new Set() })).toHaveLength(2);
    expect(pickWeekly({ agentId: 'a', weekKey: '2026-12-21', calls: [], paymentLinkCallIds: new Set() })).toEqual([]);
  });

  it('keeps a call that was already scored in the picks when new calls arrive', () => {
    const base = pickWeekly({ agentId: 'agent-1', weekKey: '2026-12-21', calls: pool, paymentLinkCallIds: new Set() });
    const scored = base.find((p) => p.kind === 'long')!.callId;
    const more = [...pool, ...Array.from({ length: 30 }, (_, i) => call(`new-${i}`, 300 + i))];
    const after = pickWeekly({ agentId: 'agent-1', weekKey: '2026-12-21', calls: more, paymentLinkCallIds: new Set(), scoredCallIds: new Set([scored]) });
    expect(after.map((p) => p.callId)).toContain(scored);
  });
});

describe('week boundary (IST Monday midnight)', () => {
  it('Sunday 23:59 IST is the old week, Monday 00:00 IST is the next', () => {
    // Monday 21 Dec 2026 00:00 IST = Sunday 20 Dec 18:30 UTC.
    const monday = new Date('2026-12-20T18:30:00.000Z');
    const sundayLastMinute = new Date(monday.getTime() - 60 * 1000);
    expect(weekRange(monday).weekKey).toBe('2026-12-21');
    expect(weekRange(sundayLastMinute).weekKey).toBe('2026-12-14');
    const w = weekRange(monday);
    expect(w.start.toISOString()).toBe('2026-12-20T18:30:00.000Z');
    expect(w.lastDayKey).toBe('2026-12-27');
    expect(w.end.toISOString()).toBe('2026-12-27T18:30:00.000Z');
    expect(weekRange('2026-12-27').weekKey).toBe('2026-12-21');
  });
});
