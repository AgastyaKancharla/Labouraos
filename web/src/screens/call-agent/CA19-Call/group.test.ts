import { describe, expect, it } from 'vitest';
import { groupCalls } from './group';

const row = (id: string, at: string, extra: Partial<{ subjectType: string; subjectId: string; phone: string; last4: string }> = {}) => ({
  id, at, subjectType: extra.subjectType ?? null, subjectId: extra.subjectId ?? null, phone: extra.phone ?? null, last4: extra.last4 ?? null,
});

describe('groupCalls', () => {
  it('one group per person across days (owner, 28 Dec 2026), in the order of their newest call, newest first inside', () => {
    const groups = groupCalls([
      row('a3', '2026-12-08T12:00:00Z', { phone: '+91 98450 14412' }),
      row('b1', '2026-12-08T11:00:00Z', { subjectType: 'job_seeker', subjectId: 'js1' }),
      row('a2', '2026-12-08T10:00:00Z', { phone: '9845014412' }),
      row('b0', '2026-12-08T09:00:00Z', { subjectType: 'job_seeker', subjectId: 'js1' }),
      // 19:00 UTC on the 7th is 00:30 IST on the 8th: the same day.
      row('a1', '2026-12-07T19:00:00Z', { phone: '98450 14412' }),
      row('a0', '2026-12-07T09:00:00Z', { phone: '98450 14412' }),
    ]);
    expect(groups.map((g) => g.calls.map((c) => c.id))).toEqual([['a3', 'a2', 'a1', 'a0'], ['b1', 'b0']]);
  });
  it('never joins two calls that share only the last 4 digits', () => {
    expect(groupCalls([row('x', '2026-12-08T10:00:00Z', { last4: '1111' }), row('y', '2026-12-08T09:00:00Z', { last4: '1111' })])).toHaveLength(2);
  });
});
