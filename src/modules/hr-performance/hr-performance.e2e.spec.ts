import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

/** HR waves 5 and 6 against a real database: probation, reviews, improvement plans and the scorecard view. */
describe('HR performance (probation, reviews, PIP, scorecard)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string }> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const day = (offset: number) => new Date(Date.now() + 5.5 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);

  async function makeStaff(role: string, key: string) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRP-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `HRP ${key} ${stamp}`,
        email: `hrp-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Hrp-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        joinedOn: new Date('2026-06-01T00:00:00Z'),
      },
    });
    staffIds.push(staff.id);
    people[key] = { id: staff.id, code: staff.code };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead'], ['call_agent', 'agent'], ['call_agent', 'agent2'], ['field_agent', 'field']] as const) {
      await makeStaff(role, key);
    }
    await prisma.staffProfile.create({ data: { staffId: people.agent.id, probationEndsOn: new Date(`${day(10)}T00:00:00Z`) } });
    await prisma.staffProfile.create({ data: { staffId: people.agent2.id, probationEndsOn: new Date(`${day(100)}T00:00:00Z`) } });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staffReview.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffPip.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffProfile.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const ratings = { work_quality: 4, teamwork: 5 };

  it('only HR and the CEO get in', async () => {
    for (const key of ['finance', 'manager', 'team_lead', 'agent', 'field']) {
      await request(server()).get('/hr/performance/probation').set(as(key)).expect(403);
    }
    await request(server()).get('/hr/performance/probation').set(as('hr')).expect(200);
  });

  it('lists probation soonest first with the 14-day reminder', async () => {
    const res = await request(server()).get('/hr/performance/probation').set(as('hr')).expect(200);
    const mine = res.body.rows.filter((r: { staffId: string }) => [people.agent.id, people.agent2.id].includes(r.staffId));
    expect(mine.map((r: { staffId: string }) => r.staffId)).toEqual([people.agent.id, people.agent2.id]);
    expect(mine[0]).toMatchObject({ reminderDue: true, overdue: false, reviewDone: false });
    expect(mine[1].reminderDue).toBe(false);
    const soon = await request(server()).get('/hr/performance/probation?withinDays=14').set(as('hr')).expect(200);
    expect(soon.body.rows.some((r: { staffId: string }) => r.staffId === people.agent2.id)).toBe(false);
  });

  it('a probation review needs a decision; extending is capped at 3 months; confirming stamps the profile', async () => {
    const base = `/hr/performance/people/${people.agent.id}/reviews`;
    await request(server()).post(base).set(as('hr')).send({ kind: 'probation', period: 'Probation', ratings }).expect(400);
    await request(server()).post(base).set(as('hr')).send({ kind: 'probation', period: 'Probation', ratings: { work_quality: 9 }, decision: 'confirm' }).expect(400);
    await request(server()).post(base).set(as('hr')).send({ kind: 'yearly', period: '2026', ratings, decision: 'confirm' }).expect(400);
    await request(server()).post(base).set(as('hr')).send({ kind: 'probation', period: 'Probation', ratings, decision: 'extend', extendedTo: day(10 + 120) }).expect(400);
    const ext = await request(server()).post(base).set(as('hr')).send({ kind: 'probation', period: 'Probation 1', ratings, decision: 'extend', extendedTo: day(10 + 60), improve: 'Calls per hour' }).expect(201);
    expect(ext.body.extendedTo).toBe(day(70));
    let profile = await prisma.staffProfile.findUnique({ where: { staffId: people.agent.id } });
    expect(profile?.probationEndsOn?.toISOString().slice(0, 10)).toBe(day(70));
    await request(server()).post(base).set(as('ceo')).send({ kind: 'probation', period: 'Probation 2', ratings, decision: 'confirm' }).expect(201);
    profile = await prisma.staffProfile.findUnique({ where: { staffId: people.agent.id } });
    expect(profile?.confirmedOn?.toISOString().slice(0, 10)).toBe(day(0));
    await request(server()).post(base).set(as('hr')).send({ kind: 'probation', period: 'Probation 3', ratings, decision: 'confirm' }).expect(409);
    const board = await request(server()).get('/hr/performance/probation').set(as('hr')).expect(200);
    expect(board.body.rows.some((r: { staffId: string }) => r.staffId === people.agent.id)).toBe(false);
  });

  it('a review can be shared once, lists newest first, and never carries money or an Aadhaar-shaped note', async () => {
    const base = `/hr/performance/people/${people.agent2.id}/reviews`;
    await request(server()).post(base).set(as('hr')).send({ kind: 'yearly', period: '2026', ratings, strengths: 'Aadhaar 1234 5678 9012' }).expect(400);
    const made = await request(server()).post(base).set(as('hr')).send({ kind: 'yearly', period: '2026', ratings, strengths: 'Calm with callers' }).expect(201);
    const shared = await request(server()).post(`/hr/performance/reviews/${made.body.id}/share`).set(as('hr')).expect(201);
    expect(shared.body.sharedAt).toBeTruthy();
    const again = await request(server()).post(`/hr/performance/reviews/${made.body.id}/share`).set(as('hr')).expect(201);
    expect(again.body.sharedAt).toBe(shared.body.sharedAt);
    const list = await request(server()).get(base).set(as('hr')).expect(200);
    expect(list.body.rows).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toMatch(/paise|salary|₹/);
    const audit = await prisma.auditLog.findMany({ where: { entityCode: made.body.id } });
    expect(JSON.stringify(audit)).not.toContain('Calm with callers');
  });

  it('runs a 30 to 60 day plan with check-ins; only the CEO can close it with an exit', async () => {
    const base = `/hr/performance/people/${people.agent2.id}/pips`;
    await request(server()).post(base).set(as('hr')).send({ startsOn: day(0), endsOn: day(10), goals: ['Hit quality 80'] }).expect(400);
    await request(server()).post(base).set(as('hr')).send({ startsOn: day(0), endsOn: day(45), goals: [] }).expect(400);
    const pip = await request(server()).post(base).set(as('hr')).send({ startsOn: day(0), endsOn: day(45), goals: ['Hit quality 80', 'No late days'] }).expect(201);
    await request(server()).post(base).set(as('hr')).send({ startsOn: day(0), endsOn: day(45), goals: ['Again'] }).expect(409);
    await request(server()).post(`/hr/performance/pips/${pip.body.id}/check-ins`).set(as('hr')).send({ onTrack: true, note: 'Better this week' }).expect(201);
    await request(server()).post(`/hr/performance/pips/${pip.body.id}/check-ins`).set(as('hr')).send({ on: day(90), onTrack: true }).expect(400);
    await request(server()).put(`/hr/performance/pips/${pip.body.id}/close`).set(as('hr')).send({ outcome: 'exit' }).expect(400);
    const closed = await request(server()).put(`/hr/performance/pips/${pip.body.id}/close`).set(as('ceo')).send({ outcome: 'exit' }).expect(200);
    expect(closed.body.outcome).toBe('exit');
    await request(server()).post(`/hr/performance/pips/${pip.body.id}/check-ins`).set(as('hr')).send({ onTrack: false }).expect(409);
    const list = await request(server()).get(base).set(as('hr')).expect(200);
    expect(list.body.rows[0].checkIns).toHaveLength(1);
  });

  it('the scorecard gathers attendance and quality for the month and hides the CEO record', async () => {
    const now = new Date(Date.now() + 5.5 * 3600_000);
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1;
    const first = new Date(Date.UTC(year, month - 1, 1));
    await prisma.attendanceDay.create({ data: { staffId: people.agent2.id, date: first, dayType: 'full', lateMinutes: 12 } });
    await prisma.attendanceDay.create({ data: { staffId: people.agent2.id, date: new Date(Date.UTC(year, month - 1, 2)), dayType: 'absent' } });
    const card = await request(server()).get(`/hr/performance/people/${people.agent2.id}/scorecard?year=${year}&month=${month}`).set(as('hr')).expect(200);
    expect(card.body.attendance).toMatchObject({ full: 1, absent: 1, lateDays: 1, lateMinutes: 12 });
    expect(card.body.quality).toMatchObject({ audits: 0, average: null });
    const board = await request(server()).get(`/hr/performance/scorecards?year=${year}&month=${month}`).set(as('hr')).expect(200);
    expect(board.body.rows.find((r: { id: string }) => r.id === people.agent2.id)).toMatchObject({ daysWorked: 1, absent: 1, lateMinutes: 12 });
    await request(server()).get(`/hr/performance/people/${people.agent2.id}/scorecard?year=2026&month=13`).set(as('hr')).expect(400);
    await request(server()).get(`/hr/performance/people/${people.ceo.id}/scorecard`).set(as('hr')).expect(404);
    expect(JSON.stringify(card.body)).not.toMatch(/paise|salary|₹/);
  });

  it('the scorecard list holds every person who has not left, new joiners who have not signed in yet included', async () => {
    const joiner = await makeStaff('call_agent', 'newjoiner');
    await prisma.staff.update({ where: { id: joiner.id }, data: { status: 'pending_invite' } });
    const leaver = await makeStaff('call_agent', 'leaver');
    await prisma.staff.update({ where: { id: leaver.id }, data: { status: 'deactivated', deactivatedAt: new Date() } });
    const finance = people.finance;
    const board = await request(server()).get('/hr/performance/scorecards').set(as('hr')).expect(200);
    const ids = board.body.rows.map((r: { id: string }) => r.id);
    expect(ids).toContain(people.newjoiner.id);
    expect(board.body.rows.find((r: { id: string }) => r.id === people.newjoiner.id)).toMatchObject({ status: 'pending_invite', daysWorked: 0 });
    expect(ids).toContain(finance.id);
    expect(ids).not.toContain(people.leaver.id);
    expect(ids).not.toContain(people.ceo.id);
    // Each row opens that person's review page: the new joiner's card and reviews load.
    await request(server()).get(`/hr/performance/people/${people.newjoiner.id}/scorecard`).set(as('hr')).expect(200);
    await request(server()).get(`/hr/performance/people/${people.newjoiner.id}/reviews`).set(as('hr')).expect(200);
    for (const key of ['finance', 'manager', 'team_lead', 'agent']) await request(server()).get('/hr/performance/scorecards').set(as(key)).expect(403);
  });
});
