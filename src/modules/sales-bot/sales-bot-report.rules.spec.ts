import { countMessages, countStopped, flowOf, flowSteps } from './sales-bot-report.rules';
import { InyoraPerson, STOPPED_KEYS, StoppedKey, countInyora } from './sales-bot-tile.rules';

/** 29 December 2026 in India: from 28 Dec 18:30 UTC. */
const FROM = new Date('2026-12-28T18:30:00.000Z');
const DAY = 24 * 3600_000;
const days = (n: number) => ({ from: FROM, to: new Date(FROM.getTime() + n * DAY) });
const began = (iso: string) => ({ startedAt: new Date(iso) });

describe('the Inyora tab: the chart', () => {
  it('one day is 24 hours of India, from its midnight', () => {
    const { by, points } = flowOf(days(1), [], []);
    expect(by).toBe('hour');
    expect(points).toHaveLength(24);
    expect(points[0].at).toBe('2026-12-28T18:30:00.000Z');
    expect(points[23].at).toBe('2026-12-29T17:30:00.000Z');
  });

  it('the first and the last moment of the day stand in the first and the last hour', () => {
    const { points } = flowOf(days(1), [began('2026-12-28T18:30:00.000Z'), began('2026-12-28T19:29:59.999Z'), began('2026-12-28T19:30:00.000Z'), began('2026-12-29T18:29:59.999Z')], [{ slot: 23, in: 4, out: 2 }]);
    expect(points[0].newPeople).toBe(2);
    expect(points[1].newPeople).toBe(1);
    expect(points[23]).toEqual({ at: '2026-12-29T17:30:00.000Z', newPeople: 1, messagesOut: 2 });
  });

  it('more days are one point a day, at most a year', () => {
    expect(flowSteps(days(2))).toMatchObject({ by: 'day', count: 2 });
    expect(flowSteps(days(366))).toMatchObject({ by: 'day', count: 366 });
    const { by, points } = flowOf(days(2), [began('2026-12-29T18:29:59.999Z'), began('2026-12-29T18:30:00.000Z')], [{ slot: 1, in: 0, out: 7 }]);
    expect(by).toBe('day');
    expect(points).toEqual([
      { at: '2026-12-28T18:30:00.000Z', newPeople: 1, messagesOut: 0 },
      { at: '2026-12-29T18:30:00.000Z', newPeople: 1, messagesOut: 7 },
    ]);
  });

  it('the messages are the sum of the points', () => {
    const slots = [{ slot: 0, in: 3, out: 1 }, { slot: 5, in: 2, out: 4 }];
    expect(countMessages(slots)).toEqual({ in: 5, out: 5 });
    expect(flowOf(days(1), [], slots).points.reduce((sum, p) => sum + p.messagesOut, 0)).toBe(5);
    expect(countMessages([])).toEqual({ in: 0, out: 0 });
  });
});

describe('the Inyora tab: where people stopped', () => {
  it('has every key and adds up to the people who went quiet', () => {
    const person = (place: InyoraPerson['place'], stoppedAt: StoppedKey | null): InyoraPerson => ({ conversationId: 'c', name: null, code: null, place, registered: false, link: null, linkDone: false, paidPaise: 0, lastAt: null, startedAt: FROM, stoppedAt, handoverReason: null, waitingForTeam: false, waitingSince: null });
    const people = [...STOPPED_KEYS.map((key) => person('quiet', key)), person('quiet', 'salary'), person('talking', null), person('said_no', null)];
    const stopped = countStopped(people);
    expect(stopped.map((s) => s.key)).toEqual([...STOPPED_KEYS]);
    expect(stopped.find((s) => s.key === 'salary')?.count).toBe(2);
    expect(stopped.reduce((sum, s) => sum + s.count, 0)).toBe(countInyora(people).lines.quiet);
    expect(countStopped([]).every((s) => s.count === 0)).toBe(true);
  });
});
