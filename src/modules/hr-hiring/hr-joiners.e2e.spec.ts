import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

/** "Create login": HR asks, the CEO approves with the pay, HR creates the login once. Real database. */
describe('HR create login (joiner requests)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const createdStaffIds: string[] = [];
  const requestIds: string[] = [];
  const candidateIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string }> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });

  async function makeStaff(role: string, key: string) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRJ-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `HRJ ${key} ${stamp}`,
        email: `hrj-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Hrj-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        joinedOn: new Date('2026-12-01T00:00:00Z'),
      },
    });
    staffIds.push(staff.id);
    people[key] = { id: staff.id };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead'], ['call_agent', 'agent']] as const) {
      await makeStaff(role, key);
    }
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    const all = [...staffIds, ...createdStaffIds];
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: all } }, { entityCode: { in: [...requestIds, ...candidateIds] } }] } });
    await prisma.hrJoinerRequest.deleteMany({ where: { id: { in: requestIds } } });
    await prisma.hrCandidate.deleteMany({ where: { id: { in: candidateIds } } });
    await prisma.staffSalary.deleteMany({ where: { staffId: { in: all } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: all } } });
    await prisma.staff.deleteMany({ where: { id: { in: createdStaffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for HR and the CEO only; only the CEO approves', async () => {
    for (const key of ['finance', 'manager', 'team_lead', 'agent']) {
      await request(server()).get('/hr/joiners').set(as(key)).expect(403);
      await request(server()).post('/hr/joiners').set(as(key)).send({}).expect(403);
      await request(server()).post('/hr/joiners/00000000-0000-4000-8000-000000000000/create-login').set(as(key)).expect(403);
    }
    await request(server()).post('/hr/joiners/00000000-0000-4000-8000-000000000000/approve').set(as('hr')).send({ probationPaise: 1200000, confirmedPaise: 1800000 }).expect(403);
    await request(server()).get('/hr/joiners').expect(401);
  });

  let id = '';
  it('checks the request: HR roles only, team lead needed for an agent, no unknown fields', async () => {
    const base = { name: `Ravi Kumar ${stamp}`, role: 'call_agent', teamLeadId: people.team_lead.id, joinedOn: '2026-12-14' };
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, role: 'manager' }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, role: 'hr' }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, teamLeadId: undefined }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, joinedOn: '2026-02-30' }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, salary: 1 }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, teamLeadId: people.agent.id }).expect(400);
    const made = await request(server()).post('/hr/joiners').set(as('hr')).send(base).expect(201);
    id = made.body.id;
    requestIds.push(id);
    expect(made.body).toMatchObject({ status: 'requested', payApproved: false });
    // Login before approval is refused.
    await request(server()).post(`/hr/joiners/${id}/create-login`).set(as('hr')).expect(409);
  });

  it('the CEO sets the pay: probation may not be more than confirmed; HR never sees an amount', async () => {
    await request(server()).post(`/hr/joiners/${id}/approve`).set(as('ceo')).send({ probationPaise: 1800000, confirmedPaise: 1200000 }).expect(400);
    await request(server()).post(`/hr/joiners/${id}/approve`).set(as('ceo')).send({ probationPaise: 1200050, confirmedPaise: 1800000 }).expect(400);
    await request(server()).post(`/hr/joiners/${id}/approve`).set(as('ceo')).send({ probationPaise: 1200000 }).expect(400);
    const ok = await request(server()).post(`/hr/joiners/${id}/approve`).set(as('ceo')).send({ probationPaise: 1200000, confirmedPaise: 1800000 }).expect(201);
    expect(ok.body).toMatchObject({ status: 'approved', payApproved: true, probationPaise: 1200000, confirmedPaise: 1800000 });
    const forHr = await request(server()).get('/hr/joiners').set(as('hr')).expect(200);
    const row = forHr.body.rows.find((r: { id: string }) => r.id === id);
    expect(row.payApproved).toBe(true);
    expect(JSON.stringify(row)).not.toMatch(/Paise|1200000|1800000/);
  });

  it('HR creates the login once: staff made, probation pay set from the joining month, temp password shown once', async () => {
    const res = await request(server()).post(`/hr/joiners/${id}/create-login`).set(as('hr')).expect(201);
    createdStaffIds.push(res.body.staff.id);
    expect(res.body.staff).toMatchObject({ role: 'call_agent' });
    expect(typeof res.body.tempPassword).toBe('string');
    expect(res.body.payPending).toBe(false);
    expect(JSON.stringify(res.body)).not.toMatch(/Paise|1200000/);
    const staff = await prisma.staff.findUniqueOrThrow({ where: { id: res.body.staff.id } });
    expect(staff.teamLeadId).toBe(people.team_lead.id);
    expect(staff.joinedOn?.toISOString().slice(0, 10)).toBe('2026-12-14');
    const salary = await prisma.staffSalary.findFirstOrThrow({ where: { staffId: staff.id } });
    expect(salary).toMatchObject({ monthlyPaise: 1200000, effectiveFromMonth: '2026-12', setByStaffId: people.ceo.id });
    // Owner decision 11 Dec 2026: the profile starts with probation 1 month from joining and 30 days notice.
    const profile = await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: staff.id } });
    expect(profile.probationEndsOn?.toISOString().slice(0, 10)).toBe('2027-01-13');
    expect(profile.noticeDays).toBe(30);
    const stored = await prisma.hrJoinerRequest.findUniqueOrThrow({ where: { id } });
    expect(stored).toMatchObject({ status: 'login_created', staffId: staff.id, paySet: true, confirmedPaise: 1800000, loginCreatedByStaffId: people.hr.id });
    await request(server()).post(`/hr/joiners/${id}/create-login`).set(as('hr')).expect(409);
    await request(server()).post(`/hr/joiners/${id}/cancel`).set(as('hr')).expect(409);
    const audits = await prisma.auditLog.findMany({ where: { entityCode: id } });
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(['hr.joiner_requested', 'hr.joiner_approved', 'hr.joiner_login_created']));
    expect(JSON.stringify(audits)).not.toMatch(/Ravi|tempPassword/);
    // The defaults written at login creation are named in the audit row (field names only, never the values).
    const loginAudit = audits.find((a) => a.action === 'hr.joiner_login_created');
    expect(loginAudit?.changedFields).toEqual(expect.arrayContaining(['probationEndsOn', 'noticeDays']));
    expect(JSON.stringify(loginAudit)).not.toMatch(/2027-01-13/);
  });

  it('the CEO applies the confirmed pay once, only after probation is confirmed', async () => {
    const stored = await prisma.hrJoinerRequest.findUniqueOrThrow({ where: { id } });
    const staffId = stored.staffId as string;
    const url = `/hr/joiners/${id}/apply-confirmed-pay`;
    for (const key of ['hr', 'manager', 'finance', 'team_lead', 'agent']) {
      await request(server()).post(url).set(as(key)).send({ effectiveFromMonth: '2027-01' }).expect(403);
      await request(server()).get('/hr/joiners/confirmed-pay-due').set(as(key)).expect(403);
    }
    // Not confirmed yet.
    await request(server()).post(url).set(as('ceo')).send({ effectiveFromMonth: '2027-01' }).expect(409);
    const before = await request(server()).get('/hr/joiners').set(as('hr')).expect(200);
    expect(before.body.rows.find((r: { id: string }) => r.id === id).confirmedPayWaiting).toBe(false);
    await prisma.staffProfile.update({ where: { staffId }, data: { confirmedOn: new Date('2027-01-13T00:00:00Z') } });
    const forHr = await request(server()).get('/hr/joiners').set(as('hr')).expect(200);
    const row = forHr.body.rows.find((r: { id: string }) => r.id === id);
    expect(row.confirmedPayWaiting).toBe(true);
    expect(JSON.stringify(row)).not.toMatch(/Paise|1800000/);
    const due = await request(server()).get('/hr/joiners/confirmed-pay-due').set(as('ceo')).expect(200);
    expect(due.body.rows.find((r: { id: string }) => r.id === id)).toMatchObject({ suggestedMonth: '2027-01' });
    await request(server()).post(url).set(as('ceo')).send({ effectiveFromMonth: '2027-01' }).expect(201);
    const salary = await prisma.staffSalary.findFirstOrThrow({ where: { staffId, effectiveFromMonth: '2027-01' } });
    expect(salary.monthlyPaise).toBe(1800000);
    await request(server()).post(url).set(as('ceo')).send({ effectiveFromMonth: '2027-02' }).expect(409);
    const audits = await prisma.auditLog.findMany({ where: { entityCode: id, action: 'hr.confirmed_pay_applied' } });
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toMatch(/1800000/);
  });

  it('confirmed pay: pay set earlier on the salary screen is not waiting, a fresh claim blocks, a dead claim can be retried', async () => {
    const staffId = people.agent.id;
    await prisma.staffProfile.upsert({ where: { staffId }, create: { staffId, confirmedOn: new Date('2027-01-13T00:00:00Z') }, update: { confirmedOn: new Date('2027-01-13T00:00:00Z') } });
    const row = await prisma.hrJoinerRequest.create({ data: { name: `Old Flow ${stamp}`, role: 'call_agent', joinedOn: new Date('2026-12-14T00:00:00Z'), status: 'login_created', staffId, probationPaise: 1000000, confirmedPaise: 1500000, requestedByStaffId: people.hr.id, decidedByStaffId: people.ceo.id } });
    requestIds.push(row.id);
    const listed = async () => (await request(server()).get('/hr/joiners/confirmed-pay-due').set(as('ceo')).expect(200)).body.rows.map((r: { id: string }) => r.id);
    expect(await listed()).toContain(row.id);
    // A salary row at the confirmed amount (set on the salary screen) counts as applied.
    await prisma.staffSalary.create({ data: { staffId, monthlyPaise: 1500000, effectiveFromMonth: '2027-01', setByStaffId: people.ceo.id } });
    expect(await listed()).not.toContain(row.id);
    await prisma.staffSalary.deleteMany({ where: { staffId } });
    // A claim taken a minute ago (no salary row yet) is in progress: not listed, a second apply is refused.
    await prisma.hrJoinerRequest.update({ where: { id: row.id }, data: { confirmedPayAppliedAt: new Date(Date.now() - 60_000), confirmedPayAppliedMonth: '2027-01' } });
    expect(await listed()).not.toContain(row.id);
    await request(server()).post(`/hr/joiners/${row.id}/apply-confirmed-pay`).set(as('ceo')).send({ effectiveFromMonth: '2027-01' }).expect(409);
    // A claim older than the stale window with no salary row died half way: listed again and can be applied.
    await prisma.hrJoinerRequest.update({ where: { id: row.id }, data: { confirmedPayAppliedAt: new Date(Date.now() - 20 * 60_000) } });
    expect(await listed()).toContain(row.id);
    await request(server()).post(`/hr/joiners/${row.id}/apply-confirmed-pay`).set(as('ceo')).send({ effectiveFromMonth: '2027-01' }).expect(201);
    expect((await prisma.staffSalary.findFirstOrThrow({ where: { staffId } })).monthlyPaise).toBe(1500000);
    expect(await listed()).not.toContain(row.id);
    await prisma.staffProfile.deleteMany({ where: { staffId } });
  });

  it('a candidate who accepted the offer becomes joined; a used email puts the request back', async () => {
    const candidate = await prisma.hrCandidate.create({ data: { name: `Sita Devi ${stamp}`, role: 'field_agent', source: 'walk_in', stage: 'offer_accepted', createdByStaffId: people.hr.id } });
    candidateIds.push(candidate.id);
    const notReady = await prisma.hrCandidate.create({ data: { name: `Early ${stamp}`, role: 'field_agent', source: 'walk_in', stage: 'selected', createdByStaffId: people.hr.id } });
    candidateIds.push(notReady.id);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ candidateId: notReady.id, teamLeadId: people.team_lead.id, joinedOn: '2026-12-15' }).expect(409);
    const clash = await prisma.staff.findUniqueOrThrow({ where: { id: people.agent.id } });
    const taken = await request(server()).post('/hr/joiners').set(as('hr')).send({ candidateId: candidate.id, teamLeadId: people.team_lead.id, joinedOn: '2026-12-15', email: clash.email }).expect(201);
    requestIds.push(taken.body.id);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ candidateId: candidate.id, teamLeadId: people.team_lead.id, joinedOn: '2026-12-15' }).expect(409);
    await request(server()).post(`/hr/joiners/${taken.body.id}/approve`).set(as('ceo')).send({ probationPaise: 1000000, confirmedPaise: 1500000 }).expect(201);
    await request(server()).post(`/hr/joiners/${taken.body.id}/create-login`).set(as('hr')).expect(409);
    expect((await prisma.hrJoinerRequest.findUniqueOrThrow({ where: { id: taken.body.id } })).status).toBe('approved');
    // Cancel the clashing request and ask again without the email.
    await request(server()).post(`/hr/joiners/${taken.body.id}/cancel`).set(as('hr')).expect(201);
    const again = await request(server()).post('/hr/joiners').set(as('hr')).send({ candidateId: candidate.id, teamLeadId: people.team_lead.id, joinedOn: '2026-12-15' }).expect(201);
    requestIds.push(again.body.id);
    await request(server()).post(`/hr/joiners/${again.body.id}/approve`).set(as('ceo')).send({ probationPaise: 1000000, confirmedPaise: 1500000 }).expect(201);
    const res = await request(server()).post(`/hr/joiners/${again.body.id}/create-login`).set(as('hr')).expect(201);
    createdStaffIds.push(res.body.staff.id);
    const after = await prisma.hrCandidate.findUniqueOrThrow({ where: { id: candidate.id } });
    expect(after).toMatchObject({ stage: 'joined', joinedStaffId: res.body.staff.id });
  });

  it('the CEO can turn a request down', async () => {
    const made = await request(server()).post('/hr/joiners').set(as('hr')).send({ name: `Turned Down ${stamp}`, role: 'team_lead', joinedOn: '2026-12-20' }).expect(201);
    requestIds.push(made.body.id);
    await request(server()).post(`/hr/joiners/${made.body.id}/reject`).set(as('hr')).expect(403);
    await request(server()).post(`/hr/joiners/${made.body.id}/reject`).set(as('ceo')).expect(201);
    await request(server()).post(`/hr/joiners/${made.body.id}/approve`).set(as('ceo')).send({ probationPaise: 1000000, confirmedPaise: 1500000 }).expect(409);
  });
});
