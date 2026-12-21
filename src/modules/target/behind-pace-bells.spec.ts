import { BehindPaceBellsService, BEHIND_PACE_CHECK_EVERY_MS, scorecardBehindLine } from './behind-pace-bells.service';
import { evaluateMetricPace } from './target.constants';

/** Guide, Monthly targets: agents who fall behind pace are flagged to their Team Lead and Manager. */
describe('behind-pace bells for the Team Lead, Manager and CEO', () => {
  const now = new Date('2026-11-20T06:00:00Z');
  const agent = { id: 'ca-1', code: 'CA-0042', name: 'Deepa Nair', role: 'call_agent', city: 'Bengaluru', email: null, teamLeadId: 'tl-1', status: 'active' };
  const onPace = { ...agent, id: 'ca-2', code: 'CA-0043', name: 'Kiran' };
  function setup(ceo: { id: string; status: string; role: string } | null = null, ceos: Array<{ id: string; status: string; role: string }> = []) {
    const prisma = { staff: { findMany: jest.fn().mockResolvedValue([agent, onPace]) } };
    const overview = {
      buildSingleAgentOverview: jest.fn().mockImplementation(async (staff: { id: string }) => ({
        isBehindPace: staff.id === 'ca-1',
        metrics: {
          candidatesActivated: { direction: 'higher_is_better', isBehindPace: staff.id === 'ca-1', label: 'Candidates activated', achieved: 2, effectiveTarget: 12, expectedPace: 7.4 },
          refundRate: { direction: 'lower_is_better', isBehindPace: false, label: 'Refund rate', achieved: 0, effectiveTarget: 10, expectedPace: null },
        },
      })),
    };
    const notifications = { reconcileKind: jest.fn().mockResolvedValue({ opened: 2, cleared: 0 }) };
    const tl = { id: 'tl-1', status: 'active', role: 'team_lead' };
    const mgr = { id: 'mg-1', status: 'active', role: 'manager' };
    const sources = {
      registerRequestSource: jest.fn(),
      directory: jest.fn().mockResolvedValue({ chainOf: () => ({ teamLead: tl, manager: mgr, ceo }), ceos: () => ceos }),
      drafts: jest.fn().mockImplementation((people: Array<{ id: string }>, base: Record<string, unknown>) => people.map((p) => ({ ...base, recipientStaffId: p.id }))),
    };
    const service = new BehindPaceBellsService(prisma as never, overview as never, notifications as never, sources as never);
    return { service, overview, notifications, sources };
  }

  it('rings the Team Lead and the Manager for an agent behind pace, in counts, and clears the rest', async () => {
    const { service, notifications } = setup();
    expect(await service.sweep(now)).toMatchObject({ behind: 1 });
    const [kind, drafts] = notifications.reconcileKind.mock.calls[0];
    expect(kind).toBe('behind_pace');
    expect(drafts.map((d: { recipientStaffId: string }) => d.recipientStaffId)).toEqual(['tl-1', 'mg-1']);
    expect(drafts[0]).toMatchObject({ subjectType: 'staff_pace', subjectId: 'ca-1' });
    expect(drafts[0].title).toContain('Deepa Nair (CA-0042) is behind pace');
    expect(drafts[0].body).toBe('Candidates activated: 2 of 12, about 8 by now');
    expect(drafts[0].body).not.toMatch(/₹/);
  });

  it('rings the CEO too (owner decision 12 Nov): one bell per agent, counts only, opening the targets', async () => {
    const ceo = { id: 'ceo-1', status: 'active', role: 'ceo' };
    const { service, notifications } = setup(ceo, [ceo, { id: 'ceo-2', status: 'active', role: 'ceo' }]);
    await service.sweep(now);
    const [, drafts, clearInfo] = notifications.reconcileKind.mock.calls[0];
    // The CEO at the top of the agent's line, once; reconcileKind clears it when the agent is back on pace.
    expect(drafts.map((d: { recipientStaffId: string }) => d.recipientStaffId)).toEqual(['tl-1', 'mg-1', 'ceo-1']);
    expect(drafts.filter((d: { subjectId: string }) => d.subjectId === 'ca-1')).toHaveLength(3);
    expect(drafts[2]).toMatchObject({ kind: 'behind_pace', subjectType: 'staff_pace', subjectId: 'ca-1', body: 'Candidates activated: 2 of 12, about 8 by now' });
    expect(clearInfo({})).toEqual({ reason: 'back_on_pace' });
  });

  it('an agent with no CEO on their line reaches every active CEO', async () => {
    const { service, notifications } = setup(null, [{ id: 'ceo-1', status: 'active', role: 'ceo' }, { id: 'ceo-2', status: 'active', role: 'ceo' }]);
    await service.sweep(now);
    const [, drafts] = notifications.reconcileKind.mock.calls[0];
    expect(drafts.map((d: { recipientStaffId: string }) => d.recipientStaffId)).toEqual(['tl-1', 'mg-1', 'ceo-1', 'ceo-2']);
  });

  it('runs with the bell sweep at most once an hour', async () => {
    const { service, overview, sources } = setup();
    service.onModuleInit();
    expect(sources.registerRequestSource).toHaveBeenCalledWith('behind pace', expect.any(Function));
    await service.sweepIfDue(now);
    await service.sweepIfDue(new Date(now.getTime() + 5 * 60 * 1000));
    expect(overview.buildSingleAgentOverview).toHaveBeenCalledTimes(2);
    await service.sweepIfDue(new Date(now.getTime() + BEHIND_PACE_CHECK_EVERY_MS));
    expect(overview.buildSingleAgentOverview).toHaveBeenCalledTimes(4);
  });

  it('pace uses the Settings start day and threshold when given', () => {
    const base = {
      metric: 'candidatesActivated' as const,
      targetEvaluation: { direction: 'higher_is_better', status: 'active', storedTarget: 10, effectiveTarget: 10 } as never,
      achieved: 3,
      currentDay: 6,
      daysElapsed: 6,
      daysInPeriod: 10,
    };
    // Defaults: nothing before day 8.
    expect(evaluateMetricPace(base).isBehindPace).toBe(false);
    // Settings: from day 5, behind below 60% of 6 = 3.6.
    expect(evaluateMetricPace({ ...base, startDay: 5, thresholdPercent: 60 }).isBehindPace).toBe(true);
    expect(evaluateMetricPace({ ...base, startDay: 5, thresholdPercent: 50 }).isBehindPace).toBe(false);
  });
});

/**
 * Team Lead redesign (owner, 21 Dec 2026; audit point 13): call agents have no monthly Target row any more, so the
 * old check never rang for them. Their bell now follows the scorecard: red points, once more than half the period is over.
 */
describe('behind-pace bells for call agents follow the scorecard', () => {
  const week = { staffId: 'ca-1', period: 'probation_w1', periodLabel: 'Week 1 · 2026-12-21 to 2026-12-26', fromYmd: '2026-12-21', toYmd: '2026-12-26', points: 12, pointsTarget: 80, rag: 'red' };
  const at = (ymd: string) => new Date(`${ymd}T06:00:00Z`);

  it('says nothing early in the week (everyone is red on Monday), then rings from Thursday', () => {
    expect(scorecardBehindLine(week as never, at('2026-12-21'))).toBeNull();
    expect(scorecardBehindLine(week as never, at('2026-12-23'))).toBeNull(); // 3 of 6 days: not yet more than half
    expect(scorecardBehindLine(week as never, at('2026-12-24'))).toBe('Scorecard points: 12 of 80 · Week 1');
    expect(scorecardBehindLine(week as never, at('2026-12-26'))).toBe('Scorecard points: 12 of 80 · Week 1');
  });

  it('never rings for amber, green, measure only or no scorecard; the line has no money', () => {
    expect(scorecardBehindLine({ ...week, rag: 'amber' } as never, at('2026-12-25'))).toBeNull();
    expect(scorecardBehindLine({ ...week, rag: 'green' } as never, at('2026-12-25'))).toBeNull();
    expect(scorecardBehindLine({ ...week, rag: null, pointsTarget: null } as never, at('2026-12-25'))).toBeNull();
    expect(scorecardBehindLine(null, at('2026-12-25'))).toBeNull();
    expect(scorecardBehindLine(week as never, at('2026-12-25'))).not.toMatch(/₹|Rs/);
  });

  it('the sweep reads the scorecard for call agents and the month check only for field agents', async () => {
    const call = { id: 'ca-1', code: 'CA-0042', name: 'Deepa Nair', role: 'call_agent', city: 'Bengaluru', email: null, teamLeadId: 'tl-1', status: 'active' };
    const field = { id: 'fa-1', code: 'FA-0007', name: 'Kiran', role: 'field_agent', city: 'Bengaluru', email: null, teamLeadId: 'tl-1', status: 'active' };
    const prisma = { staff: { findMany: jest.fn().mockResolvedValue([call, field]) } };
    const overview = { buildSingleAgentOverview: jest.fn().mockResolvedValue({ isBehindPace: false, metrics: {} }) };
    const notifications = { reconcileKind: jest.fn().mockResolvedValue({ opened: 1, cleared: 0 }) };
    const sources = {
      registerRequestSource: jest.fn(),
      directory: jest.fn().mockResolvedValue({ chainOf: () => ({ teamLead: { id: 'tl-1' }, manager: { id: 'mg-1' }, ceo: null }), ceos: () => [] }),
      drafts: jest.fn().mockImplementation((people: Array<{ id: string }>, base: Record<string, unknown>) => people.map((p) => ({ ...base, recipientStaffId: p.id }))),
    };
    const scorecards = { callSummaries: jest.fn().mockResolvedValue(new Map([['ca-1', week]])) };
    const service = new BehindPaceBellsService(prisma as never, overview as never, notifications as never, sources as never, scorecards as never);
    expect(await service.sweep(at('2026-12-24'))).toMatchObject({ behind: 1 });
    expect(scorecards.callSummaries).toHaveBeenCalledWith(['ca-1'], { now: at('2026-12-24') });
    // The old monthly Target check runs for the field agent only.
    expect(overview.buildSingleAgentOverview).toHaveBeenCalledTimes(1);
    expect(overview.buildSingleAgentOverview.mock.calls[0][0]).toMatchObject({ id: 'fa-1' });
    const [, drafts] = notifications.reconcileKind.mock.calls[0];
    expect(drafts.map((d: { recipientStaffId: string }) => d.recipientStaffId)).toEqual(['tl-1', 'mg-1']);
    expect(drafts[0]).toMatchObject({ kind: 'behind_pace', subjectId: 'ca-1', title: 'Deepa Nair (CA-0042) is behind on the scorecard', body: 'Scorecard points: 12 of 80 · Week 1' });
  });
});
