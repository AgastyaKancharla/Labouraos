import { agentRow, agentsToShow, agentsTotal, emptyLists, median, type AgentFacts } from './agents/agents.rules';
import { visitsByOutcome, shopsByAgent } from './field/field.rules';
import { averageScore, failedByCode } from './quality/quality.rules';
import { dayFigures, roundToTotal, teamTotals, type DayInput } from './staff-day/staff-day.rules';

const item = { code: null, name: null, last4: null, at: '2031-09-10T04:00:00.000Z' };
const agent = (name: string, over: Partial<AgentFacts> = {}, counts: Partial<Record<keyof ReturnType<typeof emptyLists>, number>> = {}): AgentFacts => {
  const lists = emptyLists();
  for (const [cell, n] of Object.entries(counts)) lists[cell as keyof typeof lists] = Array.from({ length: n as number }, () => item);
  return { staffId: name, code: name, name, active: true, loggedIn: true, callsMade: 0, typedReplies: 0, replyMinutes: [], lists, ...over };
};

describe('CEO Home sections 2, 3, 7, 8: the sums', () => {
  it('agents: worked needs a sign-in and some work; the total connect rate is from the totals', () => {
    const a = agentRow(agent('A', { callsMade: 1 }, { called: 4, picked_up: 3 }));
    const b = agentRow(agent('B', {}, { called: 1 }));
    expect(a.worked).toBe(true);
    expect(b.worked).toBe(false);
    expect(agentRow(agent('C', { loggedIn: false, callsMade: 3 })).worked).toBe(false);
    expect(agentsTotal([a, b]).missed.connectPercent).toBe(60);
    expect(agentsTotal([]).missed.connectPercent).toBeNull();
    expect(median([10, 2, 30])).toBe(10);
    expect(median([])).toBeNull();
    expect(agentsToShow([agent('Z', { active: false, loggedIn: false }), agent('Y', { active: false }), agent('X', { loggedIn: false })]).map((f) => f.name)).toEqual(['X', 'Y']);
  });

  it('staff day: rounded parts add up to the minutes short', () => {
    expect(roundToTotal([12.4, 6.4, 3.2], 22).reduce((s, v) => s + v, 0)).toBe(22);
    const at = (hhmm: string) => new Date(`2031-09-10T${hhmm}:00+05:30`);
    // Signed in 1:11 PM, out 6:38 PM, no breaks: late 3 h 41, less 8 min stayed and the hour of break not taken.
    const input: DayInput = {
      now: at('20:00'),
      loginAt: at('13:11'),
      logoutAt: at('18:38'),
      shiftStartsAt: at('09:30'),
      shiftEndsAt: at('18:30'),
      targetSeconds: 8 * 3600,
      shortBreakMinutes: 15,
      lunchMinutes: 30,
      shortBreaks: 2,
      totals: { productionSeconds: 327 * 60, breakSeconds: 0, idleSeconds: 0, startOfDaySeconds: 0 },
      segments: [],
    };
    const day = dayFigures(input);
    expect(day.shortSeconds).toBe(153 * 60);
    expect(day.shortParts).toEqual({ late: 221, early: 0, extraBreak: -60, idle: 0, startOfDay: 0, stayedExtra: 8, other: 0 });
    const p = day.shortParts;
    expect(p.late + p.early + p.extraBreak + p.idle + p.startOfDay - p.stayedExtra + p.other).toBe(153);
  });

  it('staff day: the team strip counts the people who signed in', () => {
    const row = { loginAt: 'x', lateMinutes: 12, productionSeconds: 100, targetSeconds: 200, breakSeconds: 70, breakAllowanceSeconds: 60, breaks: [1], shortSeconds: 100 };
    expect(teamTotals([row, { ...row, lateMinutes: 0, breakSeconds: 0, breaks: [] }, { ...row, loginAt: null }])).toEqual({
      productionSeconds: 200,
      targetSeconds: 400,
      breakSeconds: 70,
      breakAllowanceSeconds: 120,
      overBreak: 1,
      withBreaks: 1,
      late: 1,
      loggedIn: 2,
      lateMinutes: 12,
      shortSeconds: 200,
    });
  });

  it('field and quality groups add up', () => {
    expect(visitsByOutcome(['onboarded', null, 'something', 'owner_not_there'])).toEqual({ interested_later: 0, owner_not_there: 1, not_interested: 0, onboarded: 1, no_outcome: 2 });
    expect(shopsByAgent([{ agentId: 'b', agentName: 'B' }, { agentId: 'a', agentName: 'A' }, { agentId: 'b', agentName: 'B' }])).toEqual([{ name: 'B', shops: 2 }, { name: 'A', shops: 1 }]);
    expect(failedByCode([{ errorCode: null }, { errorCode: '999' }, { errorCode: '131048' }, { errorCode: '131026' }, { errorCode: '131048' }])).toEqual([
      { code: '131048', count: 2 },
      { code: '131026', count: 1 },
      { code: 'other', count: 2 },
    ]);
    expect(averageScore([{ score: 80, criticalFails: [] }, { score: 90, criticalFails: ['x'] }])).toBe(40);
    expect(averageScore([])).toBeNull();
  });
});
