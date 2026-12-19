import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { auditAverage, median, percent, rankBy, ScorecardService, totalsOf, AgentScorecard } from './scorecard.service';

/** Agent scorecards (owner, 19 Dec 2026): scope, ranking and the figures, with the database mocked. */
describe('ScorecardService', () => {
  const NOW = new Date('2026-12-19T08:00:00.000Z');
  const TL = 'tl-1';
  const staff = [
    { id: 'ca-1', code: 'CA-00001', name: 'Asha', role: 'call_agent', reportsToId: TL },
    { id: 'ca-2', code: 'CA-00002', name: 'Bhanu', role: 'call_agent', reportsToId: TL },
    { id: 'ca-3', code: 'CA-00003', name: 'Chitra', role: 'call_agent', reportsToId: TL },
    { id: 'fa-1', code: 'FA-00001', name: 'Dev', role: 'field_agent', reportsToId: TL },
  ];
  const savedBy: Record<string, number> = { 'ca-1': 2, 'ca-2': 5, 'ca-3': 0 };

  type W = { id?: string | { in: string[] }; reportsToId?: string; role?: unknown; registeredByStaffId?: string; hitCount?: unknown; assignedStaffId?: string; assignedToStaffId?: string };
  const actor = (sub: string, role: string): JwtPayload => ({ sub, code: sub, email: `${sub}@x`, role } as JwtPayload);

  function build() {
    const empty = () => jest.fn().mockResolvedValue([]);
    const zero = () => jest.fn().mockResolvedValue(0);
    const prisma = {
      staff: {
        findUnique: jest.fn(async ({ where }: { where: W }) => staff.find((s) => s.id === where.id) ?? (where.id === TL ? { reportsToId: 'mgr-1' } : null)),
        findMany: jest.fn(async ({ where }: { where: W }) => {
          let rows = staff;
          const ids = typeof where.id === 'object' ? where.id.in : null;
          if (ids) rows = rows.filter((s) => ids.includes(s.id));
          if (where.reportsToId) rows = rows.filter((s) => s.reportsToId === where.reportsToId);
          if (typeof where.role === 'string') rows = rows.filter((s) => s.role === where.role);
          return rows;
        }),
      },
      staffProfile: { findMany: jest.fn().mockResolvedValue([{ staffId: 'ca-3', callTrack: 'business' }]) },
      jobSeeker: {
        findMany: jest.fn(async ({ where }: { where: W }) => {
          if (where.hitCount) return [];
          const n = savedBy[where.registeredByStaffId ?? ''] ?? 0;
          return Array.from({ length: n }, (_, i) => ({ id: `js-${i}`, createdAt: NOW, trades: i === 0 ? [{ trade: 'Cook' }] : [] }));
        }),
        count: zero(),
      },
      whatsAppConversation: { findMany: jest.fn(async ({ where }: { where: W }) => (where.assignedStaffId === 'ca-1' ? [{ id: 'c1', assignedAt: new Date(NOW.getTime() - 60 * 60_000) }] : [])) },
      whatsAppMessage: { findFirst: jest.fn(async () => ({ createdAt: new Date(NOW.getTime() - 50 * 60_000) })) },
      callbackTask: { findMany: jest.fn(async ({ where }: { where: W }) => (where.assignedToStaffId === 'ca-1' ? [{ assignedAt: new Date(NOW.getTime() - 30 * 60_000), firstAttemptAt: new Date(NOW.getTime() - 10 * 60_000) }] : [])) },
      // V1 was open when the seekers were saved (closed only later); V2 opened after.
      vacancy: { findMany: jest.fn().mockResolvedValue([{ id: 'v1', status: 'filled' }, { id: 'v2', status: 'open' }]) },
      statusHistory: {
        findMany: jest.fn().mockResolvedValue([
          { subjectId: 'v1', fromStatus: 'open', toStatus: 'filled', changedAt: new Date(NOW.getTime() + 60_000) },
          { subjectId: 'v2', fromStatus: 'awaiting_confirmation', toStatus: 'open', changedAt: new Date(NOW.getTime() + 60_000) },
        ]),
      },
      interview: { count: zero(), findMany: jest.fn().mockResolvedValue([{ status: 'completed' }, { status: 'no_show' }]) },
      placement: { findMany: empty() },
      business: { findMany: empty() },
      payment: { findMany: empty(), count: zero() },
      referral: { count: zero() },
      callQualityScore: { findMany: jest.fn().mockResolvedValue([{ score: 90, criticalFails: [] }, { score: 70, criticalFails: ['C1'] }]) },
    };
    const scope = { peopleUnder: jest.fn().mockResolvedValue(staff.map((s) => s.id)) };
    const pricing = { current: jest.fn().mockResolvedValue({ refundPriorityWindowDays: 7, jobSeekerGuaranteeDays: 30 }) };
    const callMetrics = { getCallAgentMetrics: jest.fn().mockResolvedValue({ metrics: { refundRate: 0.25 }, details: { refundRate: { maturedCount: 4 } } }) };
    const fieldMetrics = { getFieldAgentMetrics: jest.fn().mockResolvedValue({ metrics: { placementsClosed: 3, repeatBusinesses: 1, replacementsSecuredInside15Days: 0 } }) };
    const service = new ScorecardService(...([prisma, scope, pricing, callMetrics, fieldMetrics] as unknown as ConstructorParameters<typeof ScorecardService>));
    return { service, prisma, scope };
  }

  it('helpers: median, percent, audit average (critical fail = 0) and a stable rank', () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(percent(1, 0)).toBeNull();
    expect(percent(1, 3)).toBe(33);
    expect(auditAverage([])).toBeNull();
    expect(auditAverage([{ score: 90, criticalFails: [] }, { score: 70, criticalFails: ['C1'] }])).toBe(45);
    const ranks = rankBy([{ code: 'B', value: 2 }, { code: 'A', value: 2 }, { code: 'C', value: null }, { code: 'D', value: 5 }], 'higher');
    expect([...ranks.entries()]).toEqual([['D', 1], ['A', 2], ['B', 3], ['C', 4]]);
    expect(rankBy([{ code: 'A', value: 9 }, { code: 'B', value: 3 }], 'lower').get('B')).toBe(1);
  });

  it('refuses Finance, HR and the Quality Auditor', async () => {
    const { service } = build();
    for (const role of ['finance', 'hr', 'quality_auditor']) {
      await expect(service.forViewer(actor('x', role), {}, NOW)).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('an agent gets only his own card, plus a ranking of his team with names and the main figure only', async () => {
    const { service } = build();
    const a = await service.forViewer(actor('ca-1', 'call_agent'), {}, NOW);
    expect(a.scope).toBe('self');
    expect(a.measureOnly).toBe(true);
    expect(a.month).toBe('2026-12');
    expect(a.agents.map((c) => c.staffId)).toEqual(['ca-1']);
    expect(a.totals).toBeUndefined();
    // Same kind (job seeker calls) only: ca-3 is a matchmaker.
    expect(a.ranking).toEqual([
      { position: 1, name: 'Bhanu', value: 5, me: false },
      { position: 2, name: 'Asha', value: 2, me: true },
    ]);
    expect(Object.keys(a.ranking![0]).sort()).toEqual(['me', 'name', 'position', 'value']);
    await expect(service.forViewer(actor('ca-1', 'call_agent'), { staffId: 'ca-2' }, NOW)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('supply card: saved = activated, speed is the median minutes, wanted trades, refund rate and quality', async () => {
    const { service } = build();
    const a = await service.forViewer(actor('ca-1', 'call_agent'), {}, NOW);
    const m = Object.fromEntries(a.agents[0].metrics.map((x) => [x.key, x]));
    expect(m.jobSeekersActivated.value).toBe(2);
    expect(m.speedToFirstReply.value).toBe(15); // median of 10 (chat) and 20 (missed call)
    expect(m.speedToFirstReply.basis).toBe(2);
    expect(m.wantedTradeSignups.value).toBe(50); // 1 of 2 had a primary trade with an open vacancy
    expect(m.refundRate.value).toBe(25);
    expect(m.lostToThreeHits.value).toBe(0);
    expect(m.callQuality.value).toBe(45);
  });

  // Scorecard query:staffId: another team and another agent are refused
  it('a Team Lead sees his team, the three kinds and the totals; another agent is 404', async () => {
    const { service, scope } = build();
    const t = await service.forViewer(actor(TL, 'team_lead'), {}, NOW);
    expect(scope.peopleUnder).toHaveBeenCalledWith(TL);
    expect(t.scope).toBe('team');
    expect(t.agents.map((c) => [c.code, c.kind])).toEqual([
      ['CA-00001', 'call_supply'], ['CA-00002', 'call_supply'], ['CA-00003', 'call_matchmaker'], ['FA-00001', 'field'],
    ]);
    const supply = t.totals!.find((x) => x.kind === 'call_supply')!;
    expect(supply.agents).toBe(2);
    expect(supply.metrics.find((x) => x.key === 'jobSeekersActivated')!.value).toBe(7);
    const mm = t.agents.find((c) => c.code === 'CA-00003')!;
    expect(mm.metrics.find((x) => x.key === 'showUpRate')!.value).toBe(50);
    expect(t.agents.find((c) => c.code === 'FA-00001')!.metrics.find((x) => x.key === 'placementsClosed')!.value).toBe(3);
    await expect(service.forViewer(actor(TL, 'team_lead'), { staffId: 'someone-else' }, NOW)).rejects.toBeInstanceOf(NotFoundException);
    const one = await service.forViewer(actor(TL, 'team_lead'), { staffId: 'ca-2' }, NOW);
    expect(one.agents.map((c) => c.staffId)).toEqual(['ca-2']);
  });

  it('no figure is money (Manager-safe): no key or label carries rupees except the ₹499 refund count', async () => {
    const { service } = build();
    const c = await service.forViewer(actor('ceo-1', 'ceo'), {}, NOW);
    expect(c.scope).toBe('all');
    for (const card of c.agents) {
      for (const m of card.metrics) {
        expect(m.key).not.toMatch(/paise|amount|rupee/i);
        expect(['count', 'percent', 'minutes', 'score']).toContain(m.unit);
      }
    }
  });

  it('wanted trades: only a vacancy open at the sign-up time counts (status history, review on #493)', async () => {
    const { service, prisma } = build();
    prisma.vacancy.findMany.mockResolvedValue([{ id: 'v2', status: 'open' }]);
    const a = await service.forViewer(actor('ca-1', 'call_agent'), {}, NOW);
    expect(a.agents[0].metrics.find((m) => m.key === 'wantedTradeSignups')!.value).toBe(0);
  });

  it('lost to 3 hits reads only live hits (not reversed, not superseded by paying again)', async () => {
    const { service, prisma } = build();
    await service.forViewer(actor('ca-1', 'call_agent'), {}, NOW);
    type Q = { where: { hitCount?: unknown }; select: { hits: { where: unknown } } };
    const hitQuery = (prisma.jobSeeker.findMany.mock.calls as unknown as Array<[Q]>).map((c) => c[0]).find((q) => q.where.hitCount);
    expect(hitQuery?.select.hits.where).toEqual({ reversedAt: null, supersededAt: null });
  });

  it('a bad month is refused', async () => {
    const { service } = build();
    await expect(service.forViewer(actor('ceo-1', 'ceo'), { month: '2026-13' }, NOW)).rejects.toThrow('month must be YYYY-MM');
  });

  it('totals: counts add up, percentages average over agents that have one', () => {
    const card = (v1: number | null, v2: number | null): AgentScorecard => ({
      staffId: 's', code: 'c', name: 'n', kind: 'call_supply', teamLeadId: null, rank: { position: 1, of: 1, metric: 'a' },
      metrics: [
        { key: 'a', label: 'A', unit: 'count', better: 'higher', value: v1 },
        { key: 'b', label: 'B', unit: 'percent', better: 'higher', value: v2 },
      ],
    });
    const [t] = totalsOf([card(2, 40), card(3, null), card(null, 61)]);
    expect(t.metrics.map((m) => m.value)).toEqual([5, 51]);
  });
});
