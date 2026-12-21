import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ScorecardService } from './scorecard.service';
import { mondayOf } from './scorecard-weeks';

/**
 * Scorecard targets everywhere (owner, 21 Dec 2026: "The new metrics and target — update them in whole software so the
 * agents, CEO, manager, TL, everyone can see it"). Every screen that shows a call agent's target reads his scorecard for
 * his current period (no more "No target" from the old monthly table, which has no rows for them), field agents keep
 * their old rows, and the probation weeks count from 21 Dec 2026 at the earliest.
 *
 * The screen checks run on the real clock: the agents joined on this week's Monday, so they are always in probation
 * week 1 (the scorecard start is in the past) and the seeded week 1 points target (80) applies.
 */
describe('Scorecard targets everywhere', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let scorecards: ScorecardService;
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const staffIds: string[] = [];
  const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  // The Monday of this IST week (a Sunday belongs to the week before it): always probation week 1 today.
  const thisMonday = () => new Date(`${mondayOf(istToday())}T00:00:00.000Z`);

  async function staff(key: string, role: string, boss: string | null, extra: Record<string, unknown> = {}) {
    const row = await prisma.staff.create({
      data: { code: `SE-${key}-${tag}`, name: `SE ${key} ${tag}`, email: `se_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active', reportsToId: boss, teamLeadId: ['call_agent', 'field_agent'].includes(role) ? boss : null, ...extra },
    });
    staffIds.push(row.id);
    ids[key] = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email, teamLeadId: row.teamLeadId });
  }
  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);
  type Row = { staff: { id: string } } & Record<string, unknown>;
  const rowOf = <T extends Row>(rows: T[], key: string): T => {
    const row = rows.find((r) => r.staff.id === ids[key]);
    if (!row) throw new Error(`no row for ${key}`);
    return row;
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    scorecards = app.get(ScorecardService);
    await staff('CEO', 'ceo', null);
    await staff('MGR', 'manager', ids.CEO);
    await staff('TL', 'team_lead', ids.MGR);
    await staff('HR', 'hr', ids.CEO);
    await staff('A1', 'call_agent', ids.TL, { joinedOn: thisMonday() });
    await staff('A2', 'call_agent', ids.TL, { joinedOn: thisMonday() });
    await staff('F1', 'field_agent', ids.TL, { joinedOn: thisMonday() });
    // For the start-date rule (fixed clock): joined 16 Dec, no joining date (account made 17 Dec), joined 28 Dec.
    await staff('J16', 'call_agent', ids.TL, { joinedOn: new Date('2026-12-16T00:00:00.000Z'), status: 'deactivated' });
    await staff('JNULL', 'call_agent', ids.TL, { joinedOn: null, createdAt: new Date('2026-12-17T06:00:00.000Z'), status: 'deactivated' });
    await staff('J28', 'call_agent', ids.TL, { joinedOn: new Date('2026-12-28T00:00:00.000Z'), status: 'deactivated' });
  }, 120_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  describe('probation weeks count from 21 Dec 2026 at the earliest', () => {
    it('joined 16 Dec: week 1 on Monday 21 Dec (not week 2); HR dates untouched', async () => {
      const now = new Date('2026-12-21T06:00:00.000Z');
      const card = (await scorecards.callSummaries([ids.J16], { now })).get(ids.J16)!;
      expect(card.period).toBe('probation_w1');
      expect(card.fromYmd).toBe('2026-12-21');
      expect(card.toYmd).toBe('2026-12-26');
      expect(card.probation).toMatchObject({ day: 1, joinedOn: '2026-12-16', startsOn: '2026-12-21', endsOn: '2027-01-16' });
      expect(card.pointsTarget).toBe(80);
      const row = await prisma.staff.findUnique({ where: { id: ids.J16 }, select: { joinedOn: true } });
      expect(row?.joinedOn?.toISOString()).toBe('2026-12-16T00:00:00.000Z');
      // Week 2 on 28 Dec.
      const w2 = (await scorecards.callSummaries([ids.J16], { now: new Date('2026-12-28T06:00:00.000Z') })).get(ids.J16)!;
      expect(w2.period).toBe('probation_w2');
      expect(w2.pointsTarget).toBe(140);
    });

    it('no joining date: falls back to when the account was made (17 Dec), so also week 1 on 21 Dec', async () => {
      const card = (await scorecards.callSummaries([ids.JNULL], { now: new Date('2026-12-21T06:00:00.000Z') })).get(ids.JNULL)!;
      expect(card.period).toBe('probation_w1');
      expect(card.probation).toMatchObject({ joinedOn: '2026-12-17', startsOn: '2026-12-21' });
    });

    it('joined 28 Dec: week 1 starts on 28 Dec', async () => {
      const card = (await scorecards.callSummaries([ids.J28], { now: new Date('2026-12-28T06:00:00.000Z') })).get(ids.J28)!;
      expect(card.period).toBe('probation_w1');
      expect([card.fromYmd, card.toYmd]).toEqual(['2026-12-28', '2027-01-02']);
      expect(card.probation).toMatchObject({ day: 1, startsOn: '2026-12-28', endsOn: '2027-01-23' });
    });

    it('field agents and other roles get no call scorecard summary', async () => {
      const cards = await scorecards.callSummaries([ids.F1, ids.TL, ids.HR]);
      expect(cards.size).toBe(0);
    });
  });

  describe('every target screen shows the call agent scorecard target (not "No target")', () => {
    const expectScorecard = (card: { pointsTarget: number | null; periodLabel: string } | null | undefined) => {
      expect(card).toBeTruthy();
      expect(card?.pointsTarget).toBe(80);
      expect(card?.periodLabel).toMatch(/^Week 1/);
    };

    it('CEO targets board: points against the points target, pace from the colour; field agents unchanged', async () => {
      const res = await get('/ceo/targets', 'CEO');
      expect(res.status).toBe(200);
      const a1 = rowOf(res.body.rows, 'A1');
      expectScorecard(a1.scorecard as never);
      expect(a1.main).toEqual({ achieved: 0, target: 80 });
      expect(a1.progressPercent).toBe(0);
      expect(a1.pace).toBe('behind'); // 0 of 80 is red
      expect(a1.target).toBeNull(); // the old monthly row is not read for call agents
      const f1 = rowOf(res.body.rows, 'F1');
      expect(f1.scorecard).toBeNull();
      expect(f1.pace).toBe('no_target');
      expect(JSON.stringify(a1.scorecard)).not.toMatch(/₹|Paise|paise/);
    });

    it('CEO leaderboard (today / week / custom): call agents carry their scorecard, ranked before field agents', async () => {
      const res = await get('/ceo/leaderboard', 'CEO');
      expect(res.status).toBe(200);
      const a1 = rowOf(res.body.leaderboard, 'A1');
      expectScorecard(a1.scorecard as never);
      expect(a1.progressPercent).toBe(0);
      const positions = res.body.leaderboard.map((r: { staff: { role: string } }) => r.staff.role);
      expect(positions.lastIndexOf('call_agent')).toBeLessThan(positions.indexOf('field_agent'));
    });

    it('Manager: targets board, agents, teams, one agent and one Team Lead', async () => {
      const board = await get('/manager/targets', 'MGR');
      expect(board.status).toBe(200);
      const a1 = rowOf(board.body.agents, 'A1');
      expect(a1.main).toMatchObject({ metric: 'points', done: 0, target: 80, percent: 0 });
      expectScorecard(a1.scorecard as never);
      expect(rowOf(board.body.agents, 'F1').main).toMatchObject({ metric: 'placed' });

      const agents = await get('/manager/agents', 'MGR');
      expect(agents.status).toBe(200);
      const row = rowOf(agents.body.rows, 'A2');
      expect(row.main).toMatchObject({ metric: 'points', target: 80 });
      expectScorecard(row.scorecard as never);

      const teams = await get('/manager/teams', 'MGR');
      const card = teams.body.cards.find((c: { teamLeadId: string }) => c.teamLeadId === ids.TL);
      expect(card.callScorecards).toEqual({ agents: 2, green: 0, amber: 0, red: 2, measureOnly: 0 });

      const one = await get(`/manager/agents/${ids.A1}`, 'MGR');
      expect(one.status).toBe(200);
      expect(one.body.scorecard.metrics).toHaveLength(11);
      // Team Lead redesign (owner, 21 Dec 2026): the 10 metrics and points are on the scorecard card only; the page no
      // longer repeats them as a second "Targets" table, so `targets` is empty for a call agent.
      expect(one.body.targets).toEqual([]);
      expect(one.body.targets.find((t: { key: string }) => t.key === 'points')).toMatchObject({ target: 80, verdict: 'short' });

      const team = await get(`/manager/teams/${ids.TL}`, 'MGR');
      expect(team.status).toBe(200);
      expect(team.body.callScorecards.agents).toBe(2);
      expectScorecard(rowOf(team.body.members, 'A1').scorecard as never);
    });

    it('Team Lead: targets, agents and one agent', async () => {
      const targets = await get('/team-lead/targets', 'TL');
      expect(targets.status).toBe(200);
      const a1 = rowOf(targets.body.agents, 'A1');
      expect(a1.target).toBe(80);
      expect(a1.verdict).toMatch(/^Behind · Week 1/);
      expect(a1.onTrack).toBe(false);
      expectScorecard(a1.scorecard as never);
      expect(a1.scorecardFull).toBeUndefined();

      const agents = await get('/team-lead/agents', 'TL');
      const row = rowOf(agents.body.rows, 'A2');
      expect((row.main as { target: number }).target).toBe(80);
      expectScorecard(row.scorecard as never);

      const one = await get(`/team-lead/agents/${ids.A1}`, 'TL');
      expect(one.status).toBe(200);
      // Team Lead redesign (owner, 21 Dec 2026): the 10 metrics and points are on the scorecard card only; the page no
      // longer repeats them as a second "Targets" table, so `targets` is empty for a call agent.
      expect(one.body.targets).toEqual([]);
      expect(one.body.scorecard.metrics).toHaveLength(11);
    });

    it('HR Performance: the person card and the month board carry the scorecard (counts and points, no money)', async () => {
      const card = await get(`/hr/performance/people/${ids.A1}/scorecard`, 'HR');
      expect(card.status).toBe(200);
      expectScorecard(card.body.callScorecard);
      expect(card.body.targetsSet).toBeNull();
      expect(JSON.stringify(card.body)).not.toMatch(/₹|Paise|paise|amount/);
      const field = await get(`/hr/performance/people/${ids.F1}/scorecard`, 'HR');
      expect(field.body.callScorecard).toBeNull();

      const board = await get('/hr/performance/scorecards', 'HR');
      expect(board.status).toBe(200);
      const row = board.body.rows.find((r: { id: string }) => r.id === ids.A1);
      expect(row.scorecard).toMatchObject({ points: 0, pointsTarget: 80, rag: 'red' });
    });

    it('the agent sees his own scorecard with the target; never another agent', async () => {
      const mine = await get('/scorecards', 'A1');
      expect(mine.status).toBe(200);
      expect(mine.body.agents[0].pointsDetail).toMatchObject({ target: 80 });
      expect((await get(`/scorecards?staffId=${ids.A2}`, 'A1')).status).toBe(403);
    });

    it('the Team Lead and the Manager view the scorecard targets; only the CEO changes them', async () => {
      for (const who of ['TL', 'MGR', 'CEO']) expect((await get('/scorecard-targets', who)).status).toBe(200);
      for (const who of ['A1', 'HR']) expect((await get('/scorecard-targets', who)).status).toBe(403);
      const body = { role: 'call_agent', period: 'probation_w1', metric: 'points', min: 81, max: 81, reason: 'not allowed' };
      for (const who of ['TL', 'MGR']) {
        const res = await request(app.getHttpServer()).put('/scorecard-targets').set('Authorization', `Bearer ${tokens[who]}`).send(body);
        expect(res.status).toBe(403);
      }
    });
  });
});
