import { BadRequestException } from '@nestjs/common';
import {
  HARD_TO_REACH_DAYS, HARD_TO_REACH_TRIES, hidesEverywhere, liveKeyOf, mayUndo, removesFromList, triesSummary, validateMark,
} from './vacancy-marks.rules';

/** Owner, 26 Dec 2026: the Result button's rules, with no database. */
describe('vacancy marks: what each result needs', () => {
  const now = new Date('2026-12-26T06:30:00.000Z'); // 12:00 PM IST, 26 Dec
  const ok = (input: Record<string, unknown>) => validateMark(input, now);
  const bad = (input: Record<string, unknown>) => expect(() => ok(input)).toThrow(BadRequestException);

  it('interested and no answer need nothing else', () => {
    expect(ok({ result: 'interested' })).toMatchObject({ result: 'interested', reason: null, untilDate: null, callBackAt: null });
    expect(ok({ result: 'no_answer', callRecordId: 'c1' })).toMatchObject({ result: 'no_answer', callRecordId: 'c1' });
  });

  it('an unknown result is refused', () => {
    bad({ result: 'maybe' });
    bad({});
  });

  it('"not for this job" needs one of the five reasons; "other" needs a note', () => {
    for (const reason of ['too_far', 'pay_too_low', 'shift', 'kind_of_work']) expect(ok({ result: 'not_for_job', reason })).toMatchObject({ reason });
    bad({ result: 'not_for_job' });
    bad({ result: 'not_for_job', reason: 'because' });
    bad({ result: 'not_for_job', reason: 'other' });
    bad({ result: 'not_for_job', reason: 'other', note: 'x' });
    expect(ok({ result: 'not_for_job', reason: 'other', note: 'Wants a driver job only' })).toMatchObject({ reason: 'other', note: 'Wants a driver job only' });
  });

  it('a note never holds a phone number', () => {
    bad({ result: 'not_for_job', reason: 'other', note: 'call him on 98765 43210 later' });
  });

  it('call back needs a future date and time, at most 60 days ahead', () => {
    expect(ok({ result: 'call_back', callBackAt: '2026-12-26T10:00:00.000Z' }).callBackAt?.toISOString()).toBe('2026-12-26T10:00:00.000Z');
    bad({ result: 'call_back' });
    bad({ result: 'call_back', callBackAt: 'tomorrow' });
    bad({ result: 'call_back', callBackAt: '2026-12-26T05:00:00.000Z' });
    bad({ result: 'call_back', callBackAt: '2027-03-01T05:00:00.000Z' });
  });

  it('not looking now needs a reason and a date after today (at most a year)', () => {
    expect(ok({ result: 'not_looking', reason: 'later', untilDate: '2027-01-15' }).untilDate?.toISOString()).toBe('2027-01-15T00:00:00.000Z');
    bad({ result: 'not_looking', reason: 'later' });
    bad({ result: 'not_looking', reason: 'later', untilDate: '2026-12-26' });
    bad({ result: 'not_looking', reason: 'later', untilDate: '2028-01-01' });
    bad({ result: 'not_looking', reason: 'moon', untilDate: '2027-01-15' });
    bad({ result: 'not_looking', reason: 'later', untilDate: '2027-02-30' });
  });

  it('never call me and wrong number are results too (they use the existing contact block)', () => {
    expect(ok({ result: 'never_call' }).result).toBe('never_call');
    expect(ok({ result: 'wrong_number' }).result).toBe('wrong_number');
  });
});

describe('vacancy marks: one live mark per vacancy, person and kind', () => {
  it('the live key names the three; no answer has none (every try is its own row)', () => {
    expect(liveKeyOf('v1', 'p1', 'not_for_job')).toBe('v1|p1|not_for_job');
    expect(liveKeyOf('v1', 'p1', 'interested')).toBe('v1|p1|interested');
    expect(liveKeyOf('v1', 'p1', 'no_answer')).toBeNull();
  });
});

describe('vacancy marks: tries and "hard to reach"', () => {
  const at = (iso: string) => ({ at: new Date(iso) });
  it('counts tries, the different days and the last one', () => {
    const t = triesSummary([at('2026-12-24T05:00:00Z'), at('2026-12-24T09:00:00Z'), at('2026-12-26T06:10:00Z')]);
    expect(t).toMatchObject({ tries: 3, days: 2, hardToReach: false });
    expect(t.lastAt?.toISOString()).toBe('2026-12-26T06:10:00.000Z');
  });

  it(`${HARD_TO_REACH_TRIES} tries on ${HARD_TO_REACH_DAYS} different days is hard to reach; 3 tries in one day is not`, () => {
    expect(triesSummary([at('2026-12-23T05:00:00Z'), at('2026-12-24T05:00:00Z'), at('2026-12-26T05:00:00Z')]).hardToReach).toBe(true);
    expect(triesSummary([at('2026-12-26T04:00:00Z'), at('2026-12-26T05:00:00Z'), at('2026-12-26T06:00:00Z')]).hardToReach).toBe(false);
    expect(triesSummary([at('2026-12-24T05:00:00Z'), at('2026-12-26T05:00:00Z')]).hardToReach).toBe(false);
  });

  it('the day is the IST day, not the UTC day', () => {
    // 11:30 PM IST on the 24th and 12:30 AM IST on the 25th are two IST days but both the 24th in UTC.
    const t = triesSummary([at('2026-12-24T18:00:00Z'), at('2026-12-24T19:00:00Z')]);
    expect(t.days).toBe(2);
  });

  it('no tries: nothing', () => {
    expect(triesSummary([])).toEqual({ tries: 0, days: 0, lastAt: null, hardToReach: false });
  });
});

describe('vacancy marks: who may undo', () => {
  const now = new Date('2026-12-26T09:00:00Z');
  const mark = { staffId: 'agent-1', createdAt: new Date('2026-12-26T04:00:00Z') };
  const yesterday = { staffId: 'agent-1', createdAt: new Date('2026-12-25T10:00:00Z') };

  it('the agent who made it, the same day', () => {
    expect(mayUndo({ id: 'agent-1', role: 'call_agent' }, mark, now)).toBe(true);
    expect(mayUndo({ id: 'agent-1', role: 'field_agent' }, mark, now)).toBe(true);
  });
  it('not another agent, and not the same agent the next day', () => {
    expect(mayUndo({ id: 'agent-2', role: 'call_agent' }, mark, now)).toBe(false);
    expect(mayUndo({ id: 'agent-1', role: 'call_agent' }, yesterday, now)).toBe(false);
  });
  it('a Team Lead, Manager or the CEO, any time', () => {
    for (const role of ['team_lead', 'manager', 'ceo']) {
      expect(mayUndo({ id: 'someone', role }, yesterday, now)).toBe(true);
      expect(mayUndo({ id: 'someone', role }, { staffId: 'agent-9', createdAt: new Date('2026-11-01T00:00:00Z') }, now)).toBe(true);
    }
  });
  it('never Finance, HR or the Quality Auditor', () => {
    for (const role of ['finance', 'hr', 'quality_auditor']) expect(mayUndo({ id: 'agent-1', role }, mark, now)).toBe(false);
  });
});

describe('vacancy marks: what takes a person off a list', () => {
  const now = new Date('2026-12-26T06:30:00Z');
  it('only a live "not for this job" removes him from that vacancy', () => {
    expect(removesFromList({ kind: 'not_for_job', liftedAt: null })).toBe(true);
    expect(removesFromList({ kind: 'not_for_job', liftedAt: now })).toBe(false);
    for (const kind of ['interested', 'no_answer', 'call_back', 'not_looking']) expect(removesFromList({ kind, liftedAt: null })).toBe(false);
  });
  it('"not looking now" hides him everywhere until its date, including the day itself', () => {
    const until = (d: string) => ({ kind: 'not_looking', liftedAt: null, untilDate: new Date(`${d}T00:00:00Z`) });
    expect(hidesEverywhere(until('2027-01-15'), now)).toBe(true);
    expect(hidesEverywhere(until('2026-12-26'), now)).toBe(true);
    expect(hidesEverywhere(until('2026-12-25'), now)).toBe(false);
    expect(hidesEverywhere({ ...until('2027-01-15'), liftedAt: now }, now)).toBe(false);
    expect(hidesEverywhere({ kind: 'not_for_job', liftedAt: null, untilDate: new Date('2027-01-15T00:00:00Z') }, now)).toBe(false);
  });
});
