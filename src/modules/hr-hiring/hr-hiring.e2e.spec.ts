import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

/** HR wave 4 against a real database: openings, candidates and interview rounds. */
describe('HR hiring pipeline (HR wave 4)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const openingIds: string[] = [];
  const candidateIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string }> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });

  async function makeStaff(role: string, key: string) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRH-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `HRH ${key} ${stamp}`,
        email: `hrh-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Hrh-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        joinedOn: new Date('2026-12-01T00:00:00Z'),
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
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead'], ['call_agent', 'agent'], ['field_agent', 'field']] as const) {
      await makeStaff(role, key);
    }
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: [...candidateIds, ...openingIds] } }] } });
    await prisma.hrInterviewRound.deleteMany({ where: { candidateId: { in: candidateIds } } });
    await prisma.hrCandidate.deleteMany({ where: { id: { in: candidateIds } } });
    await prisma.hrOpening.deleteMany({ where: { id: { in: openingIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for HR and the CEO only', async () => {
    for (const key of ['finance', 'manager', 'team_lead', 'agent', 'field']) {
      await request(server()).get('/hr/hiring/openings').set(as(key)).expect(403);
      await request(server()).post('/hr/hiring/openings').set(as(key)).send({ role: 'call_agent', headcount: 1 }).expect(403);
      await request(server()).get('/hr/hiring/candidates').set(as(key)).expect(403);
      await request(server()).post('/hr/hiring/candidates').set(as(key)).send({ name: 'Nobody', role: 'call_agent', source: 'walk_in' }).expect(403);
      await request(server()).put('/hr/hiring/rounds/00000000-0000-4000-8000-000000000000/result').set(as(key)).send({ result: 'go' }).expect(403);
    }
    await request(server()).get('/hr/hiring/openings').expect(401);
  });

  let openingId = '';
  it('HR requests an opening; HR cannot approve it; the CEO approves and sets the pay range that only the CEO sees', async () => {
    const made = await request(server()).post('/hr/hiring/openings').set(as('hr')).send({ role: 'call_agent', headcount: 3, neededBy: '2027-01-15', teamLeadId: people.team_lead.id, note: 'Evening shift' }).expect(201);
    openingId = made.body.id;
    openingIds.push(openingId);
    expect(made.body).toMatchObject({ status: 'requested', headcount: 3, salaryRangeSet: false });
    await request(server()).post('/hr/hiring/openings').set(as('hr')).send({ role: 'ceo', headcount: 1 }).expect(400);
    await request(server()).post('/hr/hiring/openings').set(as('hr')).send({ role: 'call_agent', headcount: 0 }).expect(400);
    await request(server()).post('/hr/hiring/openings').set(as('hr')).send({ role: 'call_agent', headcount: 1, salaryMinPaise: 1 }).expect(400);
    await request(server()).post(`/hr/hiring/openings/${openingId}/approve`).set(as('hr')).send({ salaryMinPaise: 1500000, salaryMaxPaise: 2000000 }).expect(403);
    await request(server()).post(`/hr/hiring/openings/${openingId}/approve`).set(as('ceo')).send({ salaryMinPaise: 2000000, salaryMaxPaise: 1500000 }).expect(400);
    const approved = await request(server()).post(`/hr/hiring/openings/${openingId}/approve`).set(as('ceo')).send({ salaryMinPaise: 1500000, salaryMaxPaise: 2000000 }).expect(201);
    expect(approved.body).toMatchObject({ status: 'approved', salaryRangeSet: true, salaryMinPaise: 1500000, salaryMaxPaise: 2000000 });
    await request(server()).post(`/hr/hiring/openings/${openingId}/approve`).set(as('ceo')).send({ salaryMinPaise: 1, salaryMaxPaise: 2 }).expect(409);
    const forHr = await request(server()).get('/hr/hiring/openings').set(as('hr')).expect(200);
    const row = forHr.body.rows.find((r: { id: string }) => r.id === openingId);
    expect(row.salaryRangeSet).toBe(true);
    expect(JSON.stringify(row)).not.toMatch(/Paise|1500000|2000000/);
    const forCeo = await request(server()).get('/hr/hiring/openings').set(as('ceo')).expect(200);
    expect(forCeo.body.rows.find((r: { id: string }) => r.id === openingId).salaryMinPaise).toBe(1500000);
  });

  let candidateId = '';
  it('adds a candidate to an approved opening; the phone is kept encrypted and shown as the last 4 only', async () => {
    await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'A', role: 'call_agent', source: 'walk_in' }).expect(400);
    await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'Meena Rao', role: 'call_agent', source: 'walk_in', phone: '12345' }).expect(400);
    await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'Meena Rao', role: 'call_agent', source: 'walk_in', religion: 'x' }).expect(400);
    await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'Meena Rao', role: 'call_agent', source: 'walk_in', referredByStaffId: people.agent.id }).expect(400);
    const res = await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: `Meena Rao ${stamp}`, role: 'call_agent', source: 'referral', referredByStaffId: people.agent.id, phone: '+91 98450 12345', openingId, consent: true }).expect(201);
    candidateId = res.body.id;
    candidateIds.push(candidateId);
    expect(res.body).toMatchObject({ stage: 'applied', phoneLast4: '2345', consentGiven: true, openingId });
    expect(JSON.stringify(res.body)).not.toContain('9845012345');
    const stored = await prisma.hrCandidate.findUniqueOrThrow({ where: { id: candidateId } });
    expect(stored.phoneEnc).toBeTruthy();
    expect(stored.phoneEnc).not.toContain('9845012345');
    const audits = await prisma.auditLog.findMany({ where: { entityCode: candidateId } });
    expect(JSON.stringify(audits)).not.toMatch(/Meena|9845012345/);
    const closed = await request(server()).post('/hr/hiring/openings').set(as('hr')).send({ role: 'call_agent', headcount: 1 }).expect(201);
    openingIds.push(closed.body.id);
    await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: 'Needs Approval', role: 'call_agent', source: 'walk_in', openingId: closed.body.id }).expect(400);
  });

  it('follows the stage rules: no skipping, selection needs consent and a "go" round', async () => {
    const move = (body: Record<string, unknown>) => request(server()).put(`/hr/hiring/candidates/${candidateId}/stage`).set(as('hr')).send(body);
    await move({ stage: 'offer_sent' }).expect(409);
    await move({ stage: 'selected' }).expect(409); // from applied
    await move({ stage: 'screening' }).expect(200);
    await move({ stage: 'rejected' }).expect(400); // needs a reason
    await move({ stage: 'screening', reasonCategory: 'no_show' }).expect(409);
    // schedule a round: moves the candidate to interview
    const round = await request(server()).post(`/hr/hiring/candidates/${candidateId}/rounds`).set(as('hr')).send({ kind: 'voice', interviewerStaffId: people.team_lead.id, scheduledAt: new Date(Date.now() - 3600_000).toISOString() }).expect(201);
    await request(server()).post(`/hr/hiring/candidates/${candidateId}/rounds`).set(as('hr')).send({ kind: 'voice', interviewerStaffId: '00000000-0000-4000-8000-000000000000', scheduledAt: new Date().toISOString() }).expect(400);
    expect((await request(server()).get(`/hr/hiring/candidates/${candidateId}`).set(as('hr')).expect(200)).body.stage).toBe('interview');
    await move({ stage: 'selected' }).expect(400); // no go yet
    const result = (body: Record<string, unknown>) => request(server()).put(`/hr/hiring/rounds/${round.body.id}/result`).set(as('hr')).send(body);
    await result({ result: 'go', scores: { communication: 6 } }).expect(400);
    await result({ result: 'go', scores: { luck: 3 } }).expect(400);
    await result({ result: 'go', scores: {} }).expect(400);
    await result({ result: 'no_go', scores: { communication: 2 } }).expect(400); // needs a reason
    const ok = await result({ result: 'go', scores: { communication: 4, attitude: 5 }, note: 'Clear voice' }).expect(200);
    expect(ok.body).toMatchObject({ result: 'go', scores: { communication: 4, attitude: 5 } });
    await move({ stage: 'selected' }).expect(200);
    await move({ stage: 'offer_sent' }).expect(200);
    await move({ stage: 'offer_accepted' }).expect(200);
    await move({ stage: 'joined' }).expect(400); // needs the staff record
    await move({ stage: 'joined', joinedStaffId: people.field.id }).expect(400); // wrong role
    const joined = await move({ stage: 'joined', joinedStaffId: people.agent.id }).expect(200);
    expect(joined.body).toMatchObject({ stage: 'joined', joinedStaffId: people.agent.id });
    await move({ stage: 'rejected', reasonCategory: 'no_show' }).expect(409); // joined is final
    const opening = (await request(server()).get('/hr/hiring/openings').set(as('hr')).expect(200)).body.rows.find((r: { id: string }) => r.id === openingId);
    expect(opening.joined).toBe(1);
  });

  it('a rejection needs a fixed reason and sets the removal date 6 months ahead; no selection without consent', async () => {
    const res = await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: `Ravi Kumar ${stamp}`, role: 'field_agent', source: 'job_site' }).expect(201);
    candidateIds.push(res.body.id);
    expect(res.body.consentGiven).toBe(false);
    const move = (body: Record<string, unknown>) => request(server()).put(`/hr/hiring/candidates/${res.body.id}/stage`).set(as('hr')).send(body);
    await move({ stage: 'interview' }).expect(200);
    const rej = await move({ stage: 'rejected', reasonCategory: 'salary_expectation' }).expect(200);
    expect(rej.body.reasonCategory).toBe('salary_expectation');
    expect(rej.body.deleteAfter).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await move({ stage: 'rejected', reasonCategory: 'nope' }).expect(409);
    const noConsent = await request(server()).post('/hr/hiring/candidates').set(as('hr')).send({ name: `Sita Devi ${stamp}`, role: 'field_agent', source: 'agency' }).expect(201);
    candidateIds.push(noConsent.body.id);
    await request(server()).put(`/hr/hiring/candidates/${noConsent.body.id}/stage`).set(as('hr')).send({ stage: 'interview' }).expect(200);
    await request(server()).put(`/hr/hiring/candidates/${noConsent.body.id}/stage`).set(as('hr')).send({ stage: 'selected' }).expect(400);
  });

  it('lists and filters candidates and closes an opening', async () => {
    const list = await request(server()).get('/hr/hiring/candidates').query({ q: stamp }).set(as('hr')).expect(200);
    expect(list.body.total).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(list.body)).not.toMatch(/phoneEnc|9845012345/);
    const joined = await request(server()).get('/hr/hiring/candidates').query({ stage: 'joined', q: stamp }).set(as('hr')).expect(200);
    expect(joined.body.rows.map((r: { id: string }) => r.id)).toEqual([candidateId]);
    await request(server()).get('/hr/hiring/candidates').query({ stage: 'dancing' }).set(as('hr')).expect(400);
    const closed = await request(server()).post(`/hr/hiring/openings/${openingId}/close`).set(as('hr')).send({ filled: true }).expect(201);
    expect(closed.body.status).toBe('filled');
    await request(server()).post(`/hr/hiring/openings/${openingId}/close`).set(as('hr')).send({}).expect(409);
  });
});
