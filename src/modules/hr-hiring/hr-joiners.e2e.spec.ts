import { ForbiddenException, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PayrollService } from '../finance/payroll.service';
import { HrChecklistService } from '../hr/hr-checklist.service';
import { PricingService } from '../pricing/pricing.service';
import { StaffService } from '../staff/staff.service';

const PROBATION = 1200000;
const CONFIRMED = 1800000;
const NO_SUCH_ID = '00000000-0000-4000-8000-000000000000';
const CLOSED_MONTH = '2027-03';

/**
 * HR onboards end to end (owner decision 12 Dec 2026): HR saves a joiner with the boss and the pay, the CEO may change
 * the pay too (the last write wins), HR makes the login, nothing waits for the CEO. Real database.
 */
describe('HR onboards a joiner (no CEO approval)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const createdStaffIds: string[] = [];
  const requestIds: string[] = [];
  const candidateIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; email: string | null; code: string; role: string }> = {};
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
    people[key] = { id: staff.id, email: staff.email, code: staff.code, role };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  const hrCaller = (): JwtPayload => ({ sub: people.hr.id, role: 'hr', email: people.hr.email, code: people.hr.code });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['manager', 'qa_manager'], ['team_lead', 'team_lead'], ['call_agent', 'agent']] as const) {
      await makeStaff(role, key);
    }
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    const all = [...staffIds, ...createdStaffIds];
    await prisma.monthClose.deleteMany({ where: { month: CLOSED_MONTH, closedByStaffId: people.ceo?.id } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: all } }, { entityCode: { in: [...requestIds, ...candidateIds] } }] } });
    await prisma.hrJoinerRequest.deleteMany({ where: { id: { in: requestIds } } });
    await prisma.hrCandidate.deleteMany({ where: { id: { in: candidateIds } } });
    await prisma.staffSalary.deleteMany({ where: { staffId: { in: all } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: all } } });
    await prisma.staff.deleteMany({ where: { id: { in: createdStaffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const pay = { probationPaise: PROBATION, confirmedPaise: CONFIRMED };

  it('is for HR and the CEO only; only turning a request down is the CEO alone', async () => {
    for (const key of ['finance', 'manager', 'team_lead', 'agent']) {
      await request(server()).get('/hr/joiners').set(as(key)).expect(403);
      await request(server()).get('/hr/joiners/bosses?role=call_agent').set(as(key)).expect(403);
      await request(server()).post('/hr/joiners').set(as(key)).send({}).expect(403);
      await request(server()).post(`/hr/joiners/${NO_SUCH_ID}/approve`).set(as(key)).send(pay).expect(403);
      await request(server()).post(`/hr/joiners/${NO_SUCH_ID}/cancel`).set(as(key)).expect(403);
      await request(server()).post(`/hr/joiners/${NO_SUCH_ID}/reject`).set(as(key)).expect(403);
      await request(server()).post(`/hr/joiners/${NO_SUCH_ID}/create-login`).set(as(key)).expect(403);
    }
    await request(server()).post(`/hr/joiners/${NO_SUCH_ID}/reject`).set(as('hr')).expect(403);
    await request(server()).get('/hr/joiners').expect(401);
  });

  it('the boss picker follows the role', async () => {
    await request(server()).get('/hr/joiners/bosses').set(as('hr')).expect(400);
    await request(server()).get('/hr/joiners/bosses?role=ceo').set(as('hr')).expect(400);
    const agents = await request(server()).get('/hr/joiners/bosses?role=call_agent').set(as('hr')).expect(200);
    expect(agents.body.bossRole).toBe('team_lead');
    expect(agents.body.rows.map((r: { id: string }) => r.id)).toContain(people.team_lead.id);
    expect(agents.body.rows.map((r: { id: string }) => r.id)).not.toContain(people.manager.id);
    const leads = await request(server()).get('/hr/joiners/bosses?role=team_lead').set(as('ceo')).expect(200);
    expect(leads.body.rows.map((r: { id: string }) => r.id)).toContain(people.manager.id);
    const managers = await request(server()).get('/hr/joiners/bosses?role=finance').set(as('hr')).expect(200);
    expect(managers.body.bossRole).toBe('ceo');
    expect(managers.body.rows.map((r: { id: string }) => r.id)).toContain(people.ceo.id);
  });

  it('checks the request: no CEO or HR account, a boss of the right role, no unknown fields, pay in whole rupees', async () => {
    const base = { name: `Ravi Kumar ${stamp}`, role: 'call_agent', reportsToId: people.team_lead.id, joinedOn: '2026-12-14' };
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, role: 'ceo', reportsToId: undefined }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, role: 'hr', reportsToId: people.ceo.id }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, reportsToId: undefined }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, reportsToId: people.manager.id }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, reportsToId: people.agent.id }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, role: 'team_lead', reportsToId: people.team_lead.id }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, joinedOn: '2026-02-30' }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, salary: 1 }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, probationPaise: PROBATION }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, probationPaise: CONFIRMED, confirmedPaise: PROBATION }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, probationPaise: 1200050, confirmedPaise: CONFIRMED }).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...base, role: 'quality_auditor', reportsToId: people.qa_manager.id, ...pay }).expect(400);
  });

  let id = '';
  it('HR saves a joiner without pay, sets the pay, the CEO changes it, HR changes it again: the last write wins and HR sees the figures', async () => {
    const made = await request(server()).post('/hr/joiners').set(as('hr')).send({ name: `Ravi Kumar ${stamp}`, role: 'call_agent', reportsToId: people.team_lead.id, teamLeadId: people.team_lead.id, joinedOn: '2026-12-14' }).expect(201);
    id = made.body.id;
    requestIds.push(id);
    expect(made.body).toMatchObject({ status: 'requested', payApproved: false, probationPaise: null, requestedByStaffId: people.hr.id, reportsToId: people.team_lead.id });
    // Pay is not set yet: no login.
    await request(server()).post(`/hr/joiners/${id}/create-login`).set(as('hr')).expect(409);
    await request(server()).post(`/hr/joiners/${id}/approve`).set(as('hr')).send({ probationPaise: CONFIRMED, confirmedPaise: PROBATION }).expect(400);
    const first = await request(server()).post(`/hr/joiners/${id}/approve`).set(as('hr')).send(pay).expect(201);
    expect(first.body).toMatchObject({ status: 'approved', payApproved: true, probationPaise: PROBATION, confirmedPaise: CONFIRMED, paySetByStaffId: people.hr.id });
    const byCeo = await request(server()).post(`/hr/joiners/${id}/approve`).set(as('ceo')).send({ probationPaise: 1300000, confirmedPaise: 1900000 }).expect(201);
    expect(byCeo.body).toMatchObject({ probationPaise: 1300000, paySetByStaffId: people.ceo.id });
    const again = await request(server()).post(`/hr/joiners/${id}/approve`).set(as('hr')).send(pay).expect(201);
    expect(again.body).toMatchObject({ probationPaise: PROBATION, confirmedPaise: CONFIRMED, paySetByStaffId: people.hr.id });
    const forHr = await request(server()).get('/hr/joiners').set(as('hr')).expect(200);
    const row = forHr.body.rows.find((r: { id: string }) => r.id === id);
    expect(row).toMatchObject({ probationPaise: PROBATION, confirmedPaise: CONFIRMED, requestedByName: `HRJ hr ${stamp}`, reportsToName: `HRJ team_lead ${stamp}` });
  });

  it('HR sees joiner pay and nothing else in money: finance, payroll and settlement routes stay 403', async () => {
    await request(server()).get('/finance/settlements').set(as('hr')).expect(403);
    await request(server()).get('/finance/staff-salary-accounts').set(as('hr')).expect(403);
    await request(server()).get('/payroll/corrections').set(as('hr')).expect(403);
    await request(server()).get('/audit-logs').set(as('hr')).expect(403);
    // The pay flag does not leak into a route that does not set it.
    const created = await request(server()).post(`/hr/joiners/${id}/create-login`).set(as('hr')).expect(201);
    createdStaffIds.push(created.body.staff.id);
    expect(JSON.stringify(created.body)).not.toMatch(/Paise|1200000|1800000/);
  });

  it('the login is made by HR on HR authority: audit and password issuer name HR, the pay is set as the starting salary, once', async () => {
    const stored = await prisma.hrJoinerRequest.findUniqueOrThrow({ where: { id } });
    expect(stored).toMatchObject({ status: 'login_created', paySet: true, loginCreatedByStaffId: people.hr.id });
    const staff = await prisma.staff.findUniqueOrThrow({ where: { id: stored.staffId as string } });
    expect(staff).toMatchObject({ role: 'call_agent', teamLeadId: people.team_lead.id, reportsToId: people.team_lead.id, tempPasswordIssuedByStaffId: people.hr.id });
    expect(staff.joinedOn?.toISOString().slice(0, 10)).toBe('2026-12-14');
    const created = await prisma.auditLog.findFirstOrThrow({ where: { action: 'staff.created', entityCode: staff.code } });
    expect(created.actorId).toBe(people.hr.id);
    const salary = await prisma.staffSalary.findFirstOrThrow({ where: { staffId: staff.id } });
    expect(salary).toMatchObject({ monthlyPaise: PROBATION, effectiveFromMonth: '2026-12', setByStaffId: people.hr.id });
    // Owner decision 11 Dec 2026: the profile starts with probation 1 month from joining and 30 days notice.
    const profile = await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: staff.id } });
    expect(profile.probationEndsOn?.toISOString().slice(0, 10)).toBe('2027-01-13');
    expect(profile.noticeDays).toBe(30);
    // Designation fills itself from the role (owner, 15 Dec 2026).
    expect(profile.designation).toBe('Call Agent');
    await request(server()).post(`/hr/joiners/${id}/create-login`).set(as('hr')).expect(409);
    await request(server()).post(`/hr/joiners/${id}/cancel`).set(as('hr')).expect(409);
    // HR can never change an existing employee's pay: the joiner route is closed and the payroll service refuses.
    await request(server()).post(`/hr/joiners/${id}/approve`).set(as('hr')).send(pay).expect(409);
    const payroll = app.get(PayrollService);
    await expect(payroll.setStartingSalary(staff.id, { monthlyPaise: PROBATION, effectiveFromMonth: '2026-12' }, { id: people.hr.id, role: 'hr' })).rejects.toThrow(/already has a salary/);
    await expect(payroll.setSalary(staff.id, { monthlyPaise: PROBATION, effectiveFromMonth: '2027-01' }, { id: people.hr.id, role: 'hr' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(payroll.setStartingSalary(staff.id, { monthlyPaise: PROBATION, effectiveFromMonth: '2026-12' }, { id: people.finance.id, role: 'finance' })).rejects.toBeInstanceOf(ForbiddenException);
    // The audit rows of the request hold no name, email or amount.
    const audits = await prisma.auditLog.findMany({ where: { entityCode: id } });
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(['hr.joiner_requested', 'hr.joiner_pay_set', 'hr.joiner_login_created']));
    expect(audits.every((a) => a.actorId === people.hr.id || a.actorId === people.ceo.id)).toBe(true);
    expect(JSON.stringify(audits)).not.toMatch(/Ravi|tempPassword|1200000|1800000|1300000/);
    // The defaults written at login creation are named in the audit row (field names only, never the values).
    const loginAudit = audits.find((a) => a.action === 'hr.joiner_login_created');
    expect(loginAudit?.changedFields).toEqual(expect.arrayContaining(['probationEndsOn', 'noticeDays']));
    expect(JSON.stringify(loginAudit)).not.toMatch(/2027-01-13/);
  });

  it('HR makes every role it may: call agent, field agent, team lead (with a Manager), manager, finance, quality auditor', async () => {
    const cases: Array<{ role: string; boss: string; pay: boolean }> = [
      { role: 'call_agent', boss: 'team_lead', pay: true },
      { role: 'field_agent', boss: 'team_lead', pay: true },
      { role: 'team_lead', boss: 'manager', pay: true },
      { role: 'manager', boss: 'ceo', pay: true },
      { role: 'finance', boss: 'ceo', pay: true },
      { role: 'quality_auditor', boss: 'qa_manager', pay: false },
    ];
    for (const c of cases) {
      const name = `Joiner ${c.role} ${stamp}`;
      const made = await request(server()).post('/hr/joiners').set(as('hr')).send({ name, role: c.role, reportsToId: people[c.boss].id, joinedOn: '2026-12-15', ...(c.pay ? pay : {}) }).expect(201);
      requestIds.push(made.body.id);
      expect(made.body.status).toBe(c.pay ? 'approved' : 'requested');
      const res = await request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('hr')).expect(201);
      createdStaffIds.push(res.body.staff.id);
      expect(res.body.staff.role).toBe(c.role);
      expect(res.body.payPending).toBe(false);
      const staff = await prisma.staff.findUniqueOrThrow({ where: { id: res.body.staff.id } });
      expect(staff.reportsToId).toBe(people[c.boss].id);
      expect(staff.tempPasswordIssuedByStaffId).toBe(people.hr.id);
      const salary = await prisma.staffSalary.findMany({ where: { staffId: staff.id } });
      expect(salary.length).toBe(c.pay ? 1 : 0);
      if (c.pay) expect(salary[0]).toMatchObject({ monthlyPaise: PROBATION, setByStaffId: people.hr.id });
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'staff.created', entityCode: staff.code } });
      expect(audit.actorId).toBe(people.hr.id);
    }
    // One quality auditor per Manager: asking again for the same Manager is a 409 before anything is saved.
    await request(server()).post('/hr/joiners').set(as('hr')).send({ name: `Second QA ${stamp}`, role: 'quality_auditor', reportsToId: people.qa_manager.id, joinedOn: '2026-12-15' }).expect(409);
  });

  it('two clicks on Create login make one login', async () => {
    const made = await request(server()).post('/hr/joiners').set(as('hr')).send({ name: `Double Click ${stamp}`, role: 'field_agent', reportsToId: people.team_lead.id, joinedOn: '2026-12-16', ...pay }).expect(201);
    requestIds.push(made.body.id);
    const [a, b] = await Promise.all([
      request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('hr')),
      request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('hr')),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    createdStaffIds.push((a.status === 201 ? a : b).body.staff.id);
    expect(await prisma.staff.count({ where: { name: `Double Click ${stamp}` } })).toBe(1);
  });

  it('a pay change made while Create login is in flight is not lost: the stale claim is refused and nothing is set at the old pay', async () => {
    const made = await request(server()).post('/hr/joiners').set(as('hr')).send({ name: `Race Pay ${stamp}`, role: 'call_agent', reportsToId: people.team_lead.id, joinedOn: '2026-12-16', ...pay }).expect(201);
    requestIds.push(made.body.id);
    const stale = await prisma.hrJoinerRequest.findUniqueOrThrow({ where: { id: made.body.id } });
    await request(server()).post(`/hr/joiners/${made.body.id}/approve`).set(as('ceo')).send({ probationPaise: 1400000, confirmedPaise: 2000000 }).expect(201);
    // The login handler read the row before the CEO's change.
    const spy = jest.spyOn(prisma.hrJoinerRequest, 'findUnique').mockResolvedValueOnce(stale);
    await request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('hr')).expect(409);
    spy.mockRestore();
    expect(await prisma.staff.count({ where: { name: `Race Pay ${stamp}` } })).toBe(0);
    const res = await request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('hr')).expect(201);
    createdStaffIds.push(res.body.staff.id);
    expect(await prisma.staffSalary.findFirstOrThrow({ where: { staffId: res.body.staff.id } })).toMatchObject({ monthlyPaise: 1400000 });
  });

  it('a closed pay month: the login is made, the pay is not set (paySet false), the CEO sets it on the pay screen', async () => {
    await prisma.monthClose.create({ data: { month: CLOSED_MONTH, status: 'closed', closedByStaffId: people.ceo.id, closedAt: new Date(), checklist: {} } });
    const made = await request(server()).post('/hr/joiners').set(as('hr')).send({ name: `Closed Month ${stamp}`, role: 'call_agent', reportsToId: people.team_lead.id, joinedOn: `${CLOSED_MONTH}-15`, ...pay }).expect(201);
    requestIds.push(made.body.id);
    const res = await request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('hr')).expect(201);
    createdStaffIds.push(res.body.staff.id);
    expect(res.body).toMatchObject({ paySet: false, payPending: true });
    expect(await prisma.staffSalary.count({ where: { staffId: res.body.staff.id } })).toBe(0);
  });

  it('HR cannot make a CEO or HR account, an intern or an owner account, through the staff service either', async () => {
    const staff = app.get(StaffService);
    const base = { name: `Not Allowed ${stamp}`, email: '' };
    await expect(staff.createStaff({ ...base, role: 'ceo' }, hrCaller())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(staff.createStaff({ ...base, role: 'hr', reportsToId: people.ceo.id }, hrCaller())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(staff.createStaff({ ...base, role: 'call_agent', reportsToId: people.team_lead.id, ownerAccount: true }, hrCaller())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(staff.createStaff({ ...base, role: 'call_agent', reportsToId: people.team_lead.id, intern: true }, hrCaller())).rejects.toBeInstanceOf(ForbiddenException);
    const finance: JwtPayload = { sub: people.finance.id, role: 'finance', email: null, code: people.finance.code };
    await expect(staff.createStaff({ ...base, role: 'call_agent', reportsToId: people.team_lead.id }, finance)).rejects.toBeInstanceOf(ForbiddenException);
    // POST /staff is unchanged: the CEO and Manager only.
    await request(server()).post('/staff').set(as('hr')).send({ ...base, role: 'call_agent', reportsToId: people.team_lead.id }).expect(403);
  });

  it('a candidate who accepted the offer becomes joined; a used email puts the request back', async () => {
    const candidate = await prisma.hrCandidate.create({ data: { name: `Sita Devi ${stamp}`, role: 'field_agent', source: 'walk_in', stage: 'offer_accepted', createdByStaffId: people.hr.id } });
    candidateIds.push(candidate.id);
    const notReady = await prisma.hrCandidate.create({ data: { name: `Early ${stamp}`, role: 'field_agent', source: 'walk_in', stage: 'selected', createdByStaffId: people.hr.id } });
    candidateIds.push(notReady.id);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ candidateId: notReady.id, reportsToId: people.team_lead.id, joinedOn: '2026-12-15' }).expect(409);
    const taken = await request(server()).post('/hr/joiners').set(as('hr')).send({ candidateId: candidate.id, teamLeadId: people.team_lead.id, joinedOn: '2026-12-15', email: people.agent.email, ...pay }).expect(201);
    requestIds.push(taken.body.id);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ candidateId: candidate.id, reportsToId: people.team_lead.id, joinedOn: '2026-12-15' }).expect(409);
    await request(server()).post(`/hr/joiners/${taken.body.id}/create-login`).set(as('hr')).expect(409);
    expect((await prisma.hrJoinerRequest.findUniqueOrThrow({ where: { id: taken.body.id } })).status).toBe('approved');
    // Cancel the clashing request and ask again without the email.
    await request(server()).post(`/hr/joiners/${taken.body.id}/cancel`).set(as('hr')).expect(201);
    const again = await request(server()).post('/hr/joiners').set(as('hr')).send({ candidateId: candidate.id, reportsToId: people.team_lead.id, joinedOn: '2026-12-15', ...pay }).expect(201);
    requestIds.push(again.body.id);
    const res = await request(server()).post(`/hr/joiners/${again.body.id}/create-login`).set(as('hr')).expect(201);
    createdStaffIds.push(res.body.staff.id);
    const after = await prisma.hrCandidate.findUniqueOrThrow({ where: { id: candidate.id } });
    expect(after).toMatchObject({ stage: 'joined', joinedStaffId: res.body.staff.id });
  });

  it('a call agent candidate keeps the interview track on the new profile', async () => {
    const candidate = await prisma.hrCandidate.create({ data: { name: `Track Keeper ${stamp}`, role: 'call_agent', source: 'walk_in', track: 'business', stage: 'offer_accepted', createdByStaffId: people.hr.id } });
    candidateIds.push(candidate.id);
    const made = await request(server()).post('/hr/joiners').set(as('hr')).send({ candidateId: candidate.id, reportsToId: people.team_lead.id, joinedOn: '2026-12-15' }).expect(201);
    requestIds.push(made.body.id);
    await request(server()).post(`/hr/joiners/${made.body.id}/approve`).set(as('ceo')).send({ probationPaise: 1000000, confirmedPaise: 1500000 }).expect(201);
    const res = await request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('hr')).expect(201);
    createdStaffIds.push(res.body.staff.id);
    const profile = await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: res.body.staff.id } });
    expect(profile.callTrack).toBe('business');
  });

  it('only the CEO turns a request down; the CEO can make a login too', async () => {
    const made = await request(server()).post('/hr/joiners').set(as('hr')).send({ name: `Turned Down ${stamp}`, role: 'team_lead', reportsToId: people.manager.id, joinedOn: '2026-12-20' }).expect(201);
    requestIds.push(made.body.id);
    await request(server()).post(`/hr/joiners/${made.body.id}/reject`).set(as('hr')).expect(403);
    await request(server()).post(`/hr/joiners/${made.body.id}/reject`).set(as('ceo')).expect(201);
    await request(server()).post(`/hr/joiners/${made.body.id}/approve`).set(as('ceo')).send(pay).expect(409);
    const byCeo = await request(server()).post('/hr/joiners').set(as('ceo')).send({ name: `Ceo Made ${stamp}`, role: 'field_agent', reportsToId: people.team_lead.id, joinedOn: '2026-12-20', ...pay }).expect(201);
    requestIds.push(byCeo.body.id);
    const res = await request(server()).post(`/hr/joiners/${byCeo.body.id}/create-login`).set(as('ceo')).expect(201);
    createdStaffIds.push(res.body.staff.id);
    expect(await prisma.staffSalary.findFirst({ where: { staffId: res.body.staff.id } })).toMatchObject({ setByStaffId: people.ceo.id });
  });

  /** The onboarding list of one person; the due-date calendar needs a pricing policy, which a fresh test database may not have. */
  async function onboardingOf(staffId: string) {
    const spy = jest.spyOn(app.get(PricingService), 'current').mockResolvedValue({ weeklyOffDays: [0] } as never);
    try {
      return await app.get(HrChecklistService).forPerson(staffId, 'onboarding', new Date());
    } finally {
      spy.mockRestore();
    }
  }

  it('an accepted HR candidate: HR is refused everywhere, the CEO makes the login from the candidate, the candidate becomes Joined and "Offer accepted" ticks itself', async () => {
    const candidate = await prisma.hrCandidate.create({ data: { name: `Hira Devi ${stamp}`, role: 'hr', source: 'walk_in', stage: 'offer_accepted', createdByStaffId: people.hr.id } });
    candidateIds.push(candidate.id);
    const hrBody = { candidateId: candidate.id, reportsToId: people.ceo.id, joinedOn: '2026-12-15' };
    // HR may not make an HR login: refused at the request and at the boss picker (policy unchanged).
    await request(server()).post('/hr/joiners').set(as('hr')).send(hrBody).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ name: `Hira Typed ${stamp}`, role: 'hr', reportsToId: people.ceo.id, joinedOn: '2026-12-15' }).expect(400);
    await request(server()).get('/hr/joiners/bosses?role=hr').set(as('hr')).expect(400);
    await request(server()).post('/hr/joiners').set(as('hr')).send({ ...hrBody, role: 'ceo' }).expect(400);
    // Nobody else may use the CEO's way in either.
    for (const key of ['finance', 'manager', 'team_lead', 'agent']) await request(server()).post('/hr/joiners').set(as(key)).send(hrBody).expect(403);
    expect(await prisma.hrJoinerRequest.count({ where: { candidateId: candidate.id } })).toBe(0);

    // The CEO can: the boss picker offers the CEO, the request is saved (an HR login has no pay on the salary sheet).
    const bosses = await request(server()).get('/hr/joiners/bosses?role=hr').set(as('ceo')).expect(200);
    expect(bosses.body.bossRole).toBe('ceo');
    expect(bosses.body.rows.map((r: { id: string }) => r.id)).toContain(people.ceo.id);
    await request(server()).post('/hr/joiners').set(as('ceo')).send({ ...hrBody, reportsToId: people.manager.id }).expect(400);
    await request(server()).post('/hr/joiners').set(as('ceo')).send({ ...hrBody, ...pay }).expect(400);
    const made = await request(server()).post('/hr/joiners').set(as('ceo')).send(hrBody).expect(201);
    requestIds.push(made.body.id);
    expect(made.body).toMatchObject({ role: 'hr', status: 'requested', needsPay: false, candidateId: candidate.id, reportsToId: people.ceo.id });
    // HR may look at the list but cannot close the request or make its login; nothing changes.
    await request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('hr')).expect(403);
    await request(server()).post(`/hr/joiners/${made.body.id}/cancel`).set(as('hr')).expect(403);
    expect((await prisma.hrJoinerRequest.findUniqueOrThrow({ where: { id: made.body.id } })).status).toBe('requested');
    expect(await prisma.staff.count({ where: { name: `Hira Devi ${stamp}` } })).toBe(0);

    const res = await request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('ceo')).expect(201);
    createdStaffIds.push(res.body.staff.id);
    expect(res.body).toMatchObject({ payPending: false, staff: { role: 'hr' } });
    const staff = await prisma.staff.findUniqueOrThrow({ where: { id: res.body.staff.id } });
    expect(staff).toMatchObject({ role: 'hr', reportsToId: people.ceo.id, tempPasswordIssuedByStaffId: people.ceo.id });
    expect(await prisma.staffSalary.count({ where: { staffId: staff.id } })).toBe(0);
    expect(await prisma.hrCandidate.findUniqueOrThrow({ where: { id: candidate.id } })).toMatchObject({ stage: 'joined', joinedStaffId: staff.id });
    // The picker no longer lists the candidate, and a second login is refused.
    await request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('ceo')).expect(409);
    await request(server()).post('/hr/joiners').set(as('ceo')).send(hrBody).expect(409);
    // Bug 7: the onboarding step "Offer accepted" ticks itself for a person who came from a candidate.
    const view = await onboardingOf(staff.id);
    expect(view.steps.find((st) => st.key === 'offer_accepted')?.state).toBe('done');
    const nextOpen = view.steps.find((st) => st.required && st.state === 'open');
    expect(nextOpen?.key).not.toBe('offer_accepted');
  });

  it('a login already made on Team & Access for the same name is only shown as a hint on the candidate: nothing is linked by itself', async () => {
    const other = await makeStaff('call_agent', 'dupname');
    const candidate = await prisma.hrCandidate.create({ data: { name: ` ${other.name.toUpperCase()} `, role: 'call_agent', source: 'walk_in', stage: 'offer_accepted', createdByStaffId: people.hr.id } });
    const differentRole = await prisma.hrCandidate.create({ data: { name: other.name, role: 'field_agent', source: 'walk_in', stage: 'offer_accepted', createdByStaffId: people.hr.id } });
    const earlier = await prisma.hrCandidate.create({ data: { name: other.name, role: 'call_agent', source: 'walk_in', stage: 'interview', createdByStaffId: people.hr.id } });
    candidateIds.push(candidate.id, differentRole.id, earlier.id);
    // Extra spaces inside a name, on either side, do not hide the match.
    const spaced = await makeStaff('call_agent', 'dupspace');
    await prisma.staff.update({ where: { id: spaced.id }, data: { name: `HRJ    dupspace   ${stamp}` } });
    const spacedCandidate = await prisma.hrCandidate.create({ data: { name: `hrj dupspace ${stamp}`, role: 'call_agent', source: 'walk_in', stage: 'offer_accepted', createdByStaffId: people.hr.id } });
    const doubleCandidate = await prisma.hrCandidate.create({ data: { name: other.name.replace(' ', '   '), role: 'call_agent', source: 'walk_in', stage: 'offer_accepted', createdByStaffId: people.hr.id } });
    candidateIds.push(spacedCandidate.id, doubleCandidate.id);
    const list = await request(server()).get('/hr/hiring/candidates?stage=offer_accepted').set(as('hr')).expect(200);
    const find = (id: string) => list.body.rows.find((r: { id: string }) => r.id === id);
    expect(find(candidate.id).possibleLogin).toEqual({ id: other.id, code: other.code });
    expect(find(differentRole.id).possibleLogin).toBeNull();
    expect(find(spacedCandidate.id).possibleLogin).toEqual({ id: spaced.id, code: spaced.code });
    expect(find(doubleCandidate.id).possibleLogin).toEqual({ id: other.id, code: other.code });
    const all = await request(server()).get('/hr/hiring/candidates').set(as('hr')).expect(200);
    expect(all.body.rows.find((r: { id: string }) => r.id === earlier.id).possibleLogin).toBeNull();
    // Never linked by itself.
    expect(await prisma.hrCandidate.findUniqueOrThrow({ where: { id: candidate.id } })).toMatchObject({ stage: 'offer_accepted', joinedStaffId: null });
    const view = await onboardingOf(other.id);
    expect(view.steps.find((st) => st.key === 'offer_accepted')?.state).toBe('open');
  });

  async function joinerWithLogin(label: string) {
    const made = await request(server()).post('/hr/joiners').set(as('hr')).send({ name: `${label} ${stamp}`, role: 'call_agent', reportsToId: people.team_lead.id, joinedOn: '2026-12-14', ...pay }).expect(201);
    requestIds.push(made.body.id);
    const res = await request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('hr')).expect(201);
    createdStaffIds.push(res.body.staff.id);
    return { id: made.body.id as string, staffId: res.body.staff.id as string };
  }

  it('the person page names the joiner request and says the person is still waiting for the first sign-in', async () => {
    const { id, staffId } = await joinerWithLogin('Journey Login');
    const page = await request(server()).get(`/hr/people/${staffId}`).set(as('hr')).expect(200);
    expect(page.body.joiner).toEqual({ id, waitingForFirstSignIn: true });
    expect(JSON.stringify(page.body.joiner)).not.toMatch(/Paise/);
  });

  it('HR\'s own designation is kept: making the record never writes over it', async () => {
    const made = await request(server()).post('/hr/joiners').set(as('hr')).send({ name: `Kept Title ${stamp}`, role: 'call_agent', reportsToId: people.team_lead.id, joinedOn: '2026-12-14', ...pay }).expect(201);
    requestIds.push(made.body.id);
    const res = await request(server()).post(`/hr/joiners/${made.body.id}/create-login`).set(as('hr')).expect(201);
    createdStaffIds.push(res.body.staff.id);
    await request(server()).put(`/hr/people/${res.body.staff.id}/profile`).set(as('hr')).send({ designation: 'Senior Caller' }).expect(200);
    const profile = await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: res.body.staff.id } });
    expect(profile.designation).toBe('Senior Caller');
  });

  it('the CEO applies the confirmed pay once, only after probation is confirmed', async () => {
    const { id, staffId } = await joinerWithLogin('Confirmed Pay');
    const url = `/hr/joiners/${id}/apply-confirmed-pay`;
    for (const key of ['hr', 'manager', 'finance', 'team_lead', 'agent']) {
      await request(server()).post(url).set(as(key)).send({ effectiveFromMonth: '2027-01' }).expect(403);
      await request(server()).get('/hr/joiners/confirmed-pay-due').set(as(key)).expect(403);
    }
    // Not confirmed yet.
    await request(server()).post(url).set(as('ceo')).send({ effectiveFromMonth: '2027-01' }).expect(409);
    const before = await request(server()).get('/hr/joiners').set(as('hr')).expect(200);
    expect(before.body.rows.find((r: { id: string }) => r.id === id).confirmedPayWaiting).toBe(false);
    await prisma.staffProfile.upsert({ where: { staffId }, create: { staffId, confirmedOn: new Date('2027-01-13T00:00:00Z') }, update: { confirmedOn: new Date('2027-01-13T00:00:00Z') } });
    const forHr = await request(server()).get('/hr/joiners').set(as('hr')).expect(200);
    expect(forHr.body.rows.find((r: { id: string }) => r.id === id).confirmedPayWaiting).toBe(true);
    const due = await request(server()).get('/hr/joiners/confirmed-pay-due').set(as('ceo')).expect(200);
    expect(due.body.rows.find((r: { id: string }) => r.id === id)).toMatchObject({ suggestedMonth: '2027-01' });
    await request(server()).post(url).set(as('ceo')).send({ effectiveFromMonth: '2027-01' }).expect(201);
    const salary = await prisma.staffSalary.findFirstOrThrow({ where: { staffId, effectiveFromMonth: '2027-01' } });
    expect(salary.monthlyPaise).toBe(CONFIRMED);
    await request(server()).post(url).set(as('ceo')).send({ effectiveFromMonth: '2027-02' }).expect(409);
    const audits = await prisma.auditLog.findMany({ where: { entityCode: id, action: 'hr.confirmed_pay_applied' } });
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toContain(String(CONFIRMED));
  });

  it('confirmed pay: pay set earlier on the salary screen is not waiting, a fresh claim blocks, a dead claim can be retried', async () => {
    const { id, staffId } = await joinerWithLogin('Old Flow');
    await prisma.staffProfile.upsert({ where: { staffId }, create: { staffId, confirmedOn: new Date('2027-01-13T00:00:00Z') }, update: { confirmedOn: new Date('2027-01-13T00:00:00Z') } });
    await prisma.staffSalary.deleteMany({ where: { staffId } });
    const listed = async () => (await request(server()).get('/hr/joiners/confirmed-pay-due').set(as('ceo')).expect(200)).body.rows.map((r: { id: string }) => r.id);
    expect(await listed()).toContain(id);
    // A salary row at the confirmed amount (set on the salary screen) counts as applied.
    await prisma.staffSalary.create({ data: { staffId, monthlyPaise: CONFIRMED, effectiveFromMonth: '2027-01', setByStaffId: people.ceo.id } });
    expect(await listed()).not.toContain(id);
    await prisma.staffSalary.deleteMany({ where: { staffId } });
    // A claim taken a minute ago (no salary row yet) is in progress: not listed, a second apply is refused.
    await prisma.hrJoinerRequest.update({ where: { id }, data: { confirmedPayAppliedAt: new Date(Date.now() - 60_000), confirmedPayAppliedMonth: '2027-01' } });
    expect(await listed()).not.toContain(id);
    await request(server()).post(`/hr/joiners/${id}/apply-confirmed-pay`).set(as('ceo')).send({ effectiveFromMonth: '2027-01' }).expect(409);
    // A claim older than the stale window with no salary row died half way: listed again and can be applied.
    await prisma.hrJoinerRequest.update({ where: { id }, data: { confirmedPayAppliedAt: new Date(Date.now() - 20 * 60_000) } });
    expect(await listed()).toContain(id);
    await request(server()).post(`/hr/joiners/${id}/apply-confirmed-pay`).set(as('ceo')).send({ effectiveFromMonth: '2027-01' }).expect(201);
    expect((await prisma.staffSalary.findFirstOrThrow({ where: { staffId } })).monthlyPaise).toBe(CONFIRMED);
    expect(await listed()).not.toContain(id);
  });

  describe('a new temporary password from HR, for a joiner who has not signed in yet (owner, 15 Dec 2026)', () => {
    let joinerId: string;
    let staffId: string;
    let firstHash: string | null;

    beforeAll(async () => {
      const made = await request(server()).post('/hr/joiners').set(as('hr')).send({ name: `Lost Password ${stamp}`, role: 'field_agent', reportsToId: people.team_lead.id, joinedOn: '2026-12-16', ...pay }).expect(201);
      joinerId = made.body.id;
      requestIds.push(joinerId);
    });

    it('is refused before the login is made, and for anyone but HR and the CEO', async () => {
      await request(server()).post(`/hr/joiners/${joinerId}/new-temp-password`).set(as('hr')).expect(409);
      for (const key of ['finance', 'manager', 'team_lead', 'agent']) await request(server()).post(`/hr/joiners/${joinerId}/new-temp-password`).set(as(key)).expect(403);
      await request(server()).post(`/hr/joiners/${NO_SUCH_ID}/new-temp-password`).set(as('hr')).expect(404);
    });

    it('lets HR give a new one while the person is still "Not signed in yet": shown once, never cached, the old one stops working', async () => {
      const created = await request(server()).post(`/hr/joiners/${joinerId}/create-login`).set(as('hr')).expect(201);
      staffId = created.body.staff.id;
      createdStaffIds.push(staffId);
      expect(created.headers['cache-control']).toBe('no-store');
      // Owner decision 15 Dec 2026: "Make employee record" gives no password, shows none and leaves none that works.
      expect(created.body.recordMade).toBe(true);
      expect(created.body).not.toHaveProperty('tempPassword');
      expect(created.body).not.toHaveProperty('tempPasswordExpiresAt');
      firstHash = (await prisma.staff.findUniqueOrThrow({ where: { id: staffId } })).tempPasswordHash;
      expect(firstHash).toBeNull();
      const row = (await request(server()).get('/hr/joiners').set(as('hr')).expect(200)).body.rows.find((r: { id: string }) => r.id === joinerId);
      expect(row.waitingForFirstSignIn).toBe(true);

      const again = await request(server()).post(`/hr/joiners/${joinerId}/new-temp-password`).set(as('hr')).expect(201);
      expect(again.headers['cache-control']).toBe('no-store');
      expect(again.body.staff).toMatchObject({ id: staffId, role: 'field_agent' });
      expect(again.body.tempPassword).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      expect(JSON.stringify(again.body)).not.toMatch(/Paise|1200000|1800000/);
      const staff = await prisma.staff.findUniqueOrThrow({ where: { id: staffId } });
      expect(staff.tempPasswordHash).not.toBe(firstHash);
      expect(await bcrypt.compare(String(again.body.tempPassword).replace('-', ''), staff.tempPasswordHash as string)).toBe(true);
      expect(staff).toMatchObject({ status: 'pending_invite', tempPasswordIssuedByStaffId: people.hr.id });
      const audits = await prisma.auditLog.findMany({ where: { OR: [{ entityCode: joinerId, action: 'hr.joiner_temp_password' }, { entityCode: staff.code, action: 'staff.temp_password_issued' }] } });
      expect(audits.map((a) => a.action).sort()).toEqual(['hr.joiner_temp_password', 'staff.temp_password_issued']);
      expect(audits.every((a) => a.actorId === people.hr.id)).toBe(true);
      expect(JSON.stringify(audits)).not.toContain(again.body.tempPassword);
      // The CEO can do the same from the same page.
      await request(server()).post(`/hr/joiners/${joinerId}/new-temp-password`).set(as('ceo')).expect(201);
    });

    it('stops once the person has signed in: a reset then stays with the Team Lead, Manager or CEO', async () => {
      await prisma.staff.update({ where: { id: staffId }, data: { status: 'active' } });
      const refused = await request(server()).post(`/hr/joiners/${joinerId}/new-temp-password`).set(as('hr')).expect(409);
      expect(String(refused.body.message)).toMatch(/already signed in/);
      const row = (await request(server()).get('/hr/joiners').set(as('hr')).expect(200)).body.rows.find((r: { id: string }) => r.id === joinerId);
      expect(row.waitingForFirstSignIn).toBe(false);
      // A sign-in a senior reset (back to "Not signed in yet" with a reset waiting) is not HR's either.
      await request(server()).post(`/staff/${staffId}/temp-password`).set(as('ceo')).expect(200);
      await prisma.staff.update({ where: { id: staffId }, data: { status: 'pending_invite' } });
      await request(server()).post(`/hr/joiners/${joinerId}/new-temp-password`).set(as('hr')).expect(409);
      await prisma.staffPasswordReset.deleteMany({ where: { staffId } });
    });

    it("never for an HR or CEO account's joiner (the CEO's logins), and never for oneself", async () => {
      const service = app.get(StaffService);
      await expect(service.issueNewJoinerTempPassword(people.hr.id, hrCaller())).rejects.toBeInstanceOf(ForbiddenException);
      const hrJoiner = await prisma.hrJoinerRequest.create({ data: { name: `HR joiner ${stamp}`, role: 'hr', joinedOn: new Date('2026-12-16T00:00:00Z'), status: 'login_created', requestedByStaffId: people.ceo.id, staffId } });
      requestIds.push(hrJoiner.id);
      await request(server()).post(`/hr/joiners/${hrJoiner.id}/new-temp-password`).set(as('hr')).expect(403);
    });
  });
});
