import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { VacancyService } from './vacancy.service';

/**
 * Owner, 21 Dec 2026 ("The business is not verified, but I want to add vacancies… fix this"): with
 * BUSINESS_QUICK_ONBOARDING=on a vacancy staff add from Add vacancy (web CA09, `POST /vacancies`) or
 * Laboura Field (FA17, `POST /vacancies/batch`) is open at once, like the rows typed on the business form:
 * recorded as agent_form by the agent, no code, link or recorded call. The legal minimum wage tick is still
 * required, an unusual vacancy still waits for the Team Lead, candidates still wait for a verified business,
 * a staff edit keeps an open vacancy open, and the owner's own edit in the app still asks him to confirm.
 * With the switch off everything is as before.
 */
describe('Agent-added vacancies open at once (owner, 21 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString().slice(-7);
  const digits = suffix.slice(-5);
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  let agentId = '';
  let fieldAgentId = '';
  let agentToken = '';
  let fieldToken = '';
  let businessId = '';
  const savedFlag = process.env.BUSINESS_QUICK_ONBOARDING;

  const server = () => app.getHttpServer();
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const body = (extra: Record<string, unknown> = {}) => ({
    businessId, tradeSkill: 'Cook', salaryMinPaise: 3_000_000, salaryMaxPaise: 3_400_000, salaryPeriod: 'monthly', headcount: 1, interviewType: 'walk_in', ...extra,
  });
  // The test app has no global error filter: the code is at the top here (under `details` in production).
  const detailsOf = (res: request.Response) => (res.body?.details ?? res.body) as Record<string, unknown>;
  const flag = (value: 'on' | 'off') => { process.env.BUSINESS_QUICK_ONBOARDING = value; };

  async function staff(role: string, tag: string) {
    const s = await prisma.staff.create({ data: {
      code: `AVO-${tag}-${suffix}`, name: `AVO ${tag}`, email: `avo_${tag}_${suffix}@laboura.local`, passwordHash: 'h', role, city: 'Bengaluru',
    } });
    staffIds.push(s.id);
    const token = await app.get(JwtService).signAsync({ sub: s.id, role, email: s.email, code: s.code });
    return { id: s.id, token };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    ({ id: agentId, token: agentToken } = await staff('call_agent', 'CA'));
    ({ id: fieldAgentId, token: fieldToken } = await staff('field_agent', 'FA'));
    // A business saved on a call, not verified yet (a lead), with its contact person.
    const business = await prisma.business.create({ data: {
      code: `BZ-AVO-${suffix}`, name: `Quick Lead Mess ${suffix}`, phone: `+9187${digits}321`, phoneVerified: true,
      ownerName: 'Ramesh', additionalContactName: 'Asha Rao', contactRole: 'manager', city: 'Bengaluru', locality: 'JP Nagar',
      verificationStatus: 'lead', leadChannel: 'phone_call', leadCreatedByStaffId: agentId, accountAgentId: fieldAgentId,
    } });
    businessId = business.id;
    businessIds.push(business.id);
  });

  afterEach(() => {
    if (savedFlag === undefined) delete process.env.BUSINESS_QUICK_ONBOARDING;
    else process.env.BUSINESS_QUICK_ONBOARDING = savedFlag;
  });

  afterAll(async () => {
    try {
      if (prisma) {
        const vacancies = await prisma.vacancy.findMany({ where: { businessId: { in: businessIds } }, select: { id: true } });
        const ids = vacancies.map((v) => v.id);
        await prisma.publicLink.deleteMany({ where: { subjectId: { in: ids } } }).catch(() => undefined);
        await prisma.vacancyInterviewSlot.deleteMany({ where: { vacancyId: { in: ids } } }).catch(() => undefined);
        await prisma.statusHistory.deleteMany({ where: { subjectId: { in: ids } } }).catch(() => undefined);
        await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: ids } } }).catch(() => undefined);
        await prisma.vacancy.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
        await prisma.messageLog.deleteMany({ where: { subjectId: { in: [...businessIds, ...ids] } } }).catch(() => undefined);
        await prisma.business.deleteMany({ where: { id: { in: businessIds } } }).catch(() => undefined);
        await prisma.auditLog.deleteMany({ where: { actorId: { in: [...staffIds, 'customer:avo-account'] } } }).catch(() => undefined);
        await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
      }
    } finally {
      await app?.close();
    }
  });

  it('flag on: a call agent\'s vacancy on an unverified business is open at once, recorded as agent_form, with history and audit', async () => {
    flag('on');
    const res = await request(server()).post('/vacancies').set(as(agentToken)).send(body()).expect(201);
    expect(res.body).toMatchObject({
      status: 'open', confirmationMethod: 'agent_form', confirmedByName: 'Asha Rao', confirmedByRole: 'manager',
      confirmationRecordedByStaffId: agentId, confirmation: null, belowLegalMinimum: false,
    });
    expect(res.body.confirmedAt).toBeTruthy();
    const history = await prisma.statusHistory.findMany({ where: { subjectType: 'vacancy', subjectId: res.body.id } });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ fromStatus: null, toStatus: 'open', changedByStaffId: agentId, reason: 'opened_on_agent_form' });
    const audit = await prisma.auditLog.findFirst({ where: { action: 'vacancy.opened_on_agent_form', entityCode: res.body.code } });
    expect(audit).toMatchObject({ actorId: agentId });
    expect(audit?.after).toMatchObject({ status: 'open', confirmationMethod: 'agent_form', confirmationRecordedByStaffId: agentId });
    expect(await prisma.auditLog.count({ where: { action: 'vacancy.created', entityCode: res.body.code } })).toBe(1);
    // Candidates still wait for a verified business (businessCandidateAccess is unchanged).
    const candidates = await request(server()).get(`/vacancies/${res.body.id}/candidates`).set(as(agentToken));
    expect(candidates.status).toBe(403);
  });

  it('flag on: below the legal minimum the "owner told" tick is still required by the server; with it the vacancy opens, flagged', async () => {
    flag('on');
    const refused = await request(server()).post('/vacancies').set(as(agentToken)).send(body({ salaryMinPaise: 100_000, salaryMaxPaise: 120_000 })).expect(400);
    expect(detailsOf(refused)).toMatchObject({ code: 'MINIMUM_WAGE_TICK_REQUIRED' });
    const ok = await request(server()).post('/vacancies').set(as(agentToken))
      .send(body({ salaryMinPaise: 100_000, salaryMaxPaise: 120_000, ownerToldMinimumWage: true })).expect(201);
    expect(ok.body).toMatchObject({ status: 'open', confirmationMethod: 'agent_form', belowLegalMinimum: true, ownerToldMinimumWage: true });
  });

  it('flag on: an unusual vacancy (more than 5 openings) still waits for the Team Lead\'s check, with its flag', async () => {
    flag('on');
    const res = await request(server()).post('/vacancies').set(as(agentToken)).send(body({ headcount: 8 })).expect(201);
    expect(res.body).toMatchObject({ status: 'pending_tl_check', confirmationMethod: 'agent_form', confirmation: null });
    expect(await prisma.reviewFlag.count({ where: { kind: 'vacancy_tl_check', subjectId: res.body.id, status: 'open' } })).toBe(1);
    const history = await prisma.statusHistory.findFirstOrThrow({ where: { subjectType: 'vacancy', subjectId: res.body.id } });
    expect(history).toMatchObject({ toStatus: 'pending_tl_check', reason: 'opened_on_agent_form; waits for the Team Lead: many_openings' });
  });

  it('flag on: Laboura Field\'s batch save (FA17) opens every row and sends no code', async () => {
    flag('on');
    const res = await request(server()).post('/vacancies/batch').set(as(fieldToken))
      .send({ businessId, vacancies: [{ tradeSkill: 'Cook', salaryMinPaise: 3_000_000, headcount: 1, salaryPeriod: 'monthly', interviewType: 'walk_in' }, { tradeSkill: 'Cook', salaryMinPaise: 3_100_000, headcount: 2, salaryPeriod: 'monthly', interviewType: 'walk_in' }] })
      .expect(201);
    expect(res.body.confirmation).toBeNull();
    expect(res.body.vacancies.map((v: { status: string }) => v.status)).toEqual(['open', 'open']);
    const stored = await prisma.vacancy.findMany({ where: { id: { in: res.body.vacancies.map((v: { id: string }) => v.id) } } });
    expect(stored.every((v) => v.confirmationMethod === 'agent_form' && v.confirmationRecordedByStaffId === fieldAgentId)).toBe(true);
  });

  it('flag off: as before — the vacancy waits for the owner\'s confirmation and a code is sent', async () => {
    flag('off');
    const res = await request(server()).post('/vacancies').set(as(agentToken)).send(body()).expect(201);
    expect(res.body).toMatchObject({ status: 'awaiting_confirmation', confirmationMethod: null, confirmedAt: null, confirmationRecordedByStaffId: null });
    expect(res.body.confirmation?.otpRequestId).toBeTruthy();
    const history = await prisma.statusHistory.findFirstOrThrow({ where: { subjectType: 'vacancy', subjectId: res.body.id } });
    expect(history).toMatchObject({ fromStatus: null, toStatus: 'awaiting_confirmation' });
    expect(await prisma.auditLog.count({ where: { action: 'vacancy.opened_on_agent_form', entityCode: res.body.code } })).toBe(0);
    // Unchanged too: the legal minimum tick.
    const refused = await request(server()).post('/vacancies').set(as(agentToken)).send(body({ salaryMinPaise: 100_000, salaryMaxPaise: 120_000 })).expect(400);
    expect(detailsOf(refused)).toMatchObject({ code: 'MINIMUM_WAGE_TICK_REQUIRED' });
  });

  it('flag off: the field batch still sends ONE code and the rows wait', async () => {
    flag('off');
    const res = await request(server()).post('/vacancies/batch').set(as(fieldToken))
      .send({ businessId, vacancies: [{ tradeSkill: 'Cook', salaryMinPaise: 3_000_000, headcount: 1, salaryPeriod: 'monthly', interviewType: 'walk_in' }] })
      .expect(201);
    expect(res.body.vacancies[0].status).toBe('awaiting_confirmation');
    expect(res.body.confirmation?.otpRequestId).toBeTruthy();
  });

  it('flag on: a staff edit of an open vacancy keeps it open, recorded as agent_form by the one who changed it', async () => {
    flag('on');
    const created = await request(server()).post('/vacancies').set(as(fieldToken)).send(body()).expect(201);
    // The earlier confirmation is someone else's (an OTP on a call): the edit records the editor instead.
    await prisma.vacancy.update({ where: { id: created.body.id }, data: { confirmationMethod: 'code_on_call', confirmationRecordedByStaffId: agentId } });
    const edited = await request(server()).patch(`/vacancies/${created.body.id}`).set(as(fieldToken))
      .send({ headcount: 2, reason: 'Owner wants two' });
    expect(edited.status).toBe(200);
    expect(edited.body.ownerMustConfirmAgain).toBeUndefined();
    const saved = await prisma.vacancy.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(saved).toMatchObject({ status: 'open', headcount: 2, confirmationMethod: 'agent_form', confirmationRecordedByStaffId: fieldAgentId, confirmedByName: 'Asha Rao' });
    expect(await prisma.statusHistory.count({ where: { subjectId: saved.id, toStatus: 'awaiting_confirmation' } })).toBe(0);
    const audits = await prisma.auditLog.findMany({ where: { action: 'vacancy.opened_on_agent_form', entityCode: saved.code, actorId: fieldAgentId }, orderBy: { createdAt: 'asc' } });
    expect(audits).toHaveLength(2); // the save, then the edit
    expect(audits[1].before).toMatchObject({ status: 'open', confirmationMethod: 'code_on_call' });
    expect(await prisma.auditLog.count({ where: { action: 'vacancy.confirmation_reset', entityCode: saved.code } })).toBe(0);
    // A salary change below the legal minimum still needs the tick on the edit.
    const below = await request(server()).patch(`/vacancies/${saved.id}`).set(as(fieldToken)).send({ salaryMinPaise: 100_000, salaryMaxPaise: 120_000, reason: 'Owner lowered it' });
    expect(below.status).toBe(400);
    // An edit to more than 5 openings starts the Team Lead's check.
    await request(server()).patch(`/vacancies/${saved.id}`).set(as(fieldToken)).send({ headcount: 9, reason: 'Big order' }).expect(200);
    expect((await prisma.vacancy.findUniqueOrThrow({ where: { id: saved.id } })).status).toBe('pending_tl_check');
    expect(await prisma.reviewFlag.count({ where: { kind: 'vacancy_tl_check', subjectId: saved.id, status: 'open' } })).toBe(1);
  });

  it('flag on: the owner\'s own edit in the app still sends it back to him to confirm', async () => {
    flag('on');
    const created = await request(server()).post('/vacancies').set(as(agentToken)).send(body()).expect(201);
    const answer = await app.get(VacancyService).update(created.body.id, { headcount: 3 }, 'customer:avo-account', { ownerAccountId: 'avo-account' }) as Record<string, unknown>;
    expect(answer.ownerMustConfirmAgain).toBe(true);
    const saved = await prisma.vacancy.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(saved).toMatchObject({ status: 'awaiting_confirmation', confirmationMethod: null, confirmedAt: null, headcount: 3 });
    expect(await prisma.statusHistory.count({ where: { subjectId: saved.id, toStatus: 'awaiting_confirmation', reason: 'details_changed_by_owner_in_app' } })).toBe(1);
  });

  it('flag on: a staff edit of one still waiting for the owner keeps today\'s rule (it waits)', async () => {
    flag('off');
    const waiting = await request(server()).post('/vacancies').set(as(agentToken)).send(body()).expect(201);
    flag('on');
    const edited = await request(server()).patch(`/vacancies/${waiting.body.id}`).set(as(agentToken)).send({ headcount: 2, reason: 'Owner wants two' }).expect(200);
    expect(edited.body.ownerMustConfirmAgain).toBe(true);
    expect((await prisma.vacancy.findUniqueOrThrow({ where: { id: waiting.body.id } })).status).toBe('awaiting_confirmation');
  });

  it('flag off: a staff edit of an open vacancy sends it back to the owner as before', async () => {
    flag('on');
    const created = await request(server()).post('/vacancies').set(as(agentToken)).send(body()).expect(201);
    flag('off');
    const edited = await request(server()).patch(`/vacancies/${created.body.id}`).set(as(agentToken)).send({ headcount: 2, reason: 'Owner wants two' }).expect(200);
    expect(edited.body.ownerMustConfirmAgain).toBe(true);
    expect(await prisma.vacancy.findUniqueOrThrow({ where: { id: created.body.id } })).toMatchObject({ status: 'awaiting_confirmation', confirmationMethod: null });
  });

  it('flag on: finishing a draft from the business form on Add vacancy opens it (no code)', async () => {
    flag('on');
    const draft = await prisma.vacancy.create({ data: {
      code: `VC-AVO-${suffix}`, businessId, city: 'Bengaluru', tradeSkill: 'Cook', headcount: 1, salaryMinPaise: 3_000_000, salaryMaxPaise: 3_400_000,
      salaryPeriod: 'monthly', shift: 'day', startDate: new Date('2026-12-28T00:00:00.000Z'), status: 'draft', capturedByStaffId: agentId, capturedChannel: 'phone_call',
    } });
    const res = await request(server()).post(`/vacancies/${draft.id}/submit-for-confirmation`).set(as(agentToken)).send({}).expect(201);
    expect(res.body).toMatchObject({ status: 'open', confirmationMethod: 'agent_form', confirmationRecordedByStaffId: agentId, confirmation: null });
    const history = await prisma.statusHistory.findFirstOrThrow({ where: { subjectId: draft.id } });
    expect(history).toMatchObject({ fromStatus: 'draft', toStatus: 'open', reason: 'opened_on_agent_form' });
  });
});
