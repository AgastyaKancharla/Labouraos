import { describe, expect, it } from 'vitest';
import { phoneLines } from './group';
import { notCalledBack, type RecentCall } from './log';

const row = (id: string, kind: 'dialled' | 'received' | 'missed', at: string, extra: Partial<RecentCall> = {}): RecentCall => ({
  id, kind, at, direction: kind === 'dialled' ? 'outbound' : 'inbound', status: 'completed', answered: kind === 'received', durationSec: null,
  subjectType: null, subjectId: null, name: null, personCode: null, phone: '98450 14412', ...extra,
});
const ids = (rows: RecentCall[]) => phoneLines(rows).map((l) => l.calls.map((c) => c.id));

describe('phoneLines (owner, 28 Dec 2026: like a mobile phone)', () => {
  it('joins only calls of one kind with one person right after each other, newest first', () => {
    const js = { subjectType: 'job_seeker' as const, subjectId: 'js1', phone: null };
    expect(
      ids([
        row('m1', 'missed', '2026-12-08T09:00:00Z'),
        row('m2', 'missed', '2026-12-08T10:00:00Z', { phone: '+91 98450 14412' }),
        row('d1', 'dialled', '2026-12-08T11:00:00Z'),
        row('other', 'missed', '2026-12-08T11:30:00Z', js),
        row('m3', 'missed', '2026-12-08T12:00:00Z'),
      ]),
    ).toEqual([['m3'], ['other'], ['d1'], ['m2', 'm1']]);
  });
  it('a new day (IST) is a new line, and two hidden numbers are never joined', () => {
    // 19:00 UTC on the 7th is 00:30 IST on the 8th.
    expect(ids([row('a', 'missed', '2026-12-08T09:00:00Z'), row('b', 'missed', '2026-12-07T19:00:00Z'), row('c', 'missed', '2026-12-07T18:00:00Z')])).toEqual([['a', 'b'], ['c']]);
    expect(ids([row('x', 'missed', '2026-12-08T10:00:00Z', { phone: null, last4: '1111' }), row('y', 'missed', '2026-12-08T09:00:00Z', { phone: null, last4: '1111' })])).toHaveLength(2);
  });
});

describe('notCalledBack', () => {
  const ring = row('m1', 'missed', '2026-12-08T10:00:00Z');
  it('a call back takes the missed call out, picked up or not; a new ring counts again', () => {
    expect(notCalledBack([ring])).toEqual([ring]);
    expect(notCalledBack([ring, row('d', 'dialled', '2026-12-08T10:05:00Z', { answered: false })])).toEqual([]);
    const again = row('m2', 'missed', '2026-12-08T11:00:00Z');
    expect(notCalledBack([ring, row('d', 'dialled', '2026-12-08T10:05:00Z'), again])).toEqual([again]);
  });
  it('talking when they rang again, or a call back by someone else, also takes it out; an earlier call does not', () => {
    expect(notCalledBack([ring, row('r', 'received', '2026-12-08T10:05:00Z')])).toEqual([]);
    expect(notCalledBack([{ ...ring, calledBackAt: '2026-12-08T10:09:00Z' }])).toEqual([]);
    expect(notCalledBack([ring, row('d', 'dialled', '2026-12-08T09:00:00Z')])).toEqual([ring]);
  });
});
