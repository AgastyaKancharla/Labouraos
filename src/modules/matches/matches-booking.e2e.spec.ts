import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { SMS_PROVIDER, SmsProvider } from '../message/sms.provider';
import { WHATSAPP_PROVIDER, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';

// These cases follow the rule with the business check on. The rule with it off (the default since
// 27 Dec 2026) is covered in business/no-business-check*.spec.ts.
process.env.BUSINESS_CHECK_REQUIRED = 'on';

/**
 * Owner, 21 Dec 2026: a Team Lead, Manager or the CEO books an interview for an agent (decision 7); a shop that paid but is
 * not field-checked can be booked with a warning and a tick (decision 8); the "Paid, needs action" tab (decision 8 + owner
 * ask). Booking an unpaid job seeker stays refused.
 */
describe('Senior books an interview for an agent', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
  const trade = 'Electrician';
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  const vacancyIds: string[] = [];
  const slotIds: string[] = [];
  const seekerIds: string[] = [];
  const interviewIds: string[] = [];
  const who: Record<string, { id: string; role: string; code: string; email: string }> = {};
  const bearer = (key: string) => `Bearer ${jwt.sign({ sub: who[key].id, role: who[key].role, code: who[key].code, email: who[key].email })}`;
  const api = () => request(app.getHttpServer());
  const ids: Record<string, string> = {};
  let n = 0;
  const phone = () => `+918${String(100000000 + Number.parseInt(suffix.slice(-6), 16) + (n += 1)).slice(-9)}`;
  let slotStart: Date;

  async function staff(key: string, role: string, extra: { teamLeadId?: string; reportsToId?: string } = {}) {
    const row = await prisma.staff.create({
      data: {
        code: `BK-${key.toUpperCase()}-${suffix}`, name: `Book ${key}`, email: `bk-${key}-${suffix.toLowerCase()}@laboura.local`,
        passwordHash: 'not-used', role, status: 'active', city: 'Bengaluru',
        teamLeadId: extra.teamLeadId ?? null, reportsToId: extra.reportsToId ?? null,
      },
    });
    staffIds.push(row.id);
    who[key] = { id: row.id, role, code: row.code, email: row.email ?? '' };
    return row;
  }

  async function shop(key: string, data: { verificationStatus: string; paid: boolean; owner: string; vacancy?: boolean }) {
    const b = await prisma.business.create({
      data: {
        code: `BZ-BK${suffix}${businessIds.length}`, name: `${key} Shop`, phone: phone(), ownerName: 'Owner', city: 'Bengaluru',
        locality: 'Book Area', latitude: 12.9716, longitude: 77.5946, verificationStatus: data.verificationStatus,
        accountAgentId: data.owner, leadCreatedByStaffId: data.owner,
        ...(data.paid ? { firstHireRequired: true, firstHirePaidAt: new Date(), firstHirePlan: 'starter' } : {}),
      },
    });
    businessIds.push(b.id);
    ids[`${key}Biz`] = b.id;
    if (data.vacancy === false) return b;
    const v = await prisma.vacancy.create({
      data: {
        code: `VC-BK${suffix}${vacancyIds.length}`, city: 'Bengaluru', businessId: b.id, capturedByStaffId: data.owner, tradeSkill: trade,
        roleTitle: trade, headcount: 3, status: 'open', salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly',
        shift: 'day', latitude: 12.9716, longitude: 77.5946, locality: 'Book Area', languagesRequired: [], licencesRequired: [], interviewType: 'walk_in',
      },
    });
    vacancyIds.push(v.id);
    ids[key] = v.id;
    const slot = await prisma.vacancyInterviewSlot.create({ data: { vacancyId: v.id, startsAt: slotStart, endsAt: new Date(slotStart.getTime() + 3600000), capacity: 5 } });
    slotIds.push(slot.id);
    ids[`${key}Slot`] = slot.id;
    return b;
  }

  async function seeker(key: string, paid: boolean, by: string) {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-BK${suffix}${seekerIds.length}`, name: `${key} Person`, phone: phone(), phoneVerified: true, city: 'Bengaluru',
        minSalary: 1500000, maxSalary: 1800000, salaryPeriod: 'monthly', preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        status: paid ? 'active' : 'lead', dateOfBirth: new Date('1990-01-01T00:00:00.000Z'), latitude: 12.9716, longitude: 77.5946, travelDistanceKm: 20,
        shiftPreference: 'day', locality: 'Book Area', jobType: 'full_time', registeredByStaffId: by, assignedStaffId: by,
        ...(paid ? { paymentReceivedAt: new Date() } : {}),
        trades: { create: { trade, yearsExperience: 4, isPrimary: true } },
        languages: { create: { language: 'Kannada', speaks: true, reads: true, writes: true } },
      },
    });
    seekerIds.push(s.id);
    ids[key] = s.id;
    await prisma.consent.createMany({
      data: ['job_matching', 'profile_sharing', 'call_recording'].map((purpose) => ({
        subjectType: 'job_seeker', subjectId: s.id, purpose, granted: true, noticeVersion: `bk-${suffix}`, language: 'en', method: 'in_app', grantedAt: new Date(),
      })),
    });
    return s;
  }

  beforeAll(async () => {
    const sms: SmsProvider = { sendTemplate: async () => ({ messageId: `bk_sms_${randomUUID()}`, status: 'sent' }) };
    const wa: WhatsAppProvider = {
      sendTemplateMessage: async (to, templateName) => ({ messageId: `bk_wa_${randomUUID()}`, status: 'sent', phone: to, templateName, timestamp: new Date() }),
    };
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SMS_PROVIDER).useValue(sms)
      .overrideProvider(WHATSAPP_PROVIDER).useValue(wa)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    slotStart = new Date(Date.now() + 2 * 24 * 3600 * 1000);

    const mgr = await staff('mgr', 'manager');
    const tl = await staff('tl', 'team_lead', { reportsToId: mgr.id });
    const tlOther = await staff('tlOther', 'team_lead');
    const agent = await staff('agent', 'call_agent', { teamLeadId: tl.id, reportsToId: tl.id });
    await staff('agentOther', 'call_agent', { teamLeadId: tlOther.id, reportsToId: tlOther.id });
    await staff('field', 'field_agent', { teamLeadId: tl.id, reportsToId: tl.id });
    await staff('ceo', 'ceo');
    await staff('hr', 'hr');
    await shop('verified', { verificationStatus: 'verified', paid: true, owner: agent.id });
    await shop('paidUnchecked', { verificationStatus: 'pending_visit', paid: true, owner: agent.id });
    await shop('unpaidUnchecked', { verificationStatus: 'pending_visit', paid: false, owner: agent.id });
    await shop('rejectedPaid', { verificationStatus: 'rejected', paid: true, owner: agent.id });
    await shop('paidNoVacancy', { verificationStatus: 'pending_visit', paid: true, owner: agent.id, vacancy: false });
    await seeker('paid1', true, agent.id);
    await seeker('paid2', true, agent.id);
    await seeker('paid3', true, agent.id);
    await seeker('paid4', true, agent.id);
    await seeker('unpaid', false, agent.id);
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    const subjectIds = [...businessIds, ...vacancyIds, ...seekerIds, ...interviewIds];
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: subjectIds } } });
    await prisma.candidateIntroduction.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.interview.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: [...businessIds, ...seekerIds] } } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeekerLanguage.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { id: { in: slotIds } } });
    await prisma.vacancy.deleteMany({ where: { id: { in: vacancyIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  }, 120000);

  const book = (as: string, body: Record<string, unknown>) => api().post('/interviews').set('Authorization', bearer(as)).send(body);
  const proposer = async (interviewId: string) => (await prisma.interview.findUniqueOrThrow({ where: { id: interviewId } })).proposedByStaffId;

  it('the CEO books for an agent: that agent is the follow-up, the audit names the CEO', async () => {
    const res = await book('ceo', { vacancyId: ids.verified, jobSeekerId: ids.paid1, slotId: ids.verifiedSlot, onBehalfOfStaffId: who.agent.id }).expect(201);
    interviewIds.push(res.body.id);
    expect(await proposer(res.body.id)).toBe(who.agent.id);
    const intro = await prisma.candidateIntroduction.findFirstOrThrow({ where: { jobSeekerId: ids.paid1 } });
    expect(intro.shownByStaffId).toBe(who.agent.id);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'interview.booked_for_agent', actorId: who.ceo.id } });
    expect(audit.after).toMatchObject({ bookedBy: who.ceo.id, followUpAgentId: who.agent.id });
  });

  it('without an agent named, a senior is the one who follows up (as before)', async () => {
    const res = await book('tl', { vacancyId: ids.verified, jobSeekerId: ids.paid2, slotId: ids.verifiedSlot }).expect(201);
    interviewIds.push(res.body.id);
    expect(await proposer(res.body.id)).toBe(who.tl.id);
  });

  it('a Team Lead cannot name an agent outside his team; an agent cannot name anyone; HR cannot book', async () => {
    await book('tl', { vacancyId: ids.verified, jobSeekerId: ids.paid3, slotId: ids.verifiedSlot, onBehalfOfStaffId: who.agentOther.id }).expect(400);
    await book('agent', { vacancyId: ids.verified, jobSeekerId: ids.paid3, slotId: ids.verifiedSlot, onBehalfOfStaffId: who.field.id }).expect(403);
    await book('hr', { vacancyId: ids.verified, jobSeekerId: ids.paid3, slotId: ids.verifiedSlot }).expect(403);
    await book('ceo', { vacancyId: ids.verified, jobSeekerId: ids.paid3, slotId: ids.verifiedSlot, onBehalfOfStaffId: who.tl.id }).expect(400);
  });

  it('a Manager books for an agent in his tree', async () => {
    const res = await book('mgr', { vacancyId: ids.verified, jobSeekerId: ids.paid3, slotId: ids.verifiedSlot, onBehalfOfStaffId: who.agent.id }).expect(201);
    interviewIds.push(res.body.id);
    expect(await proposer(res.body.id)).toBe(who.agent.id);
    // An agent outside his tree is refused.
    await book('mgr', { vacancyId: ids.verified, jobSeekerId: ids.paid4, slotId: ids.verifiedSlot, onBehalfOfStaffId: who.agentOther.id }).expect(400);
  });

  it('an unpaid job seeker still cannot be booked', async () => {
    const res = await book('ceo', { vacancyId: ids.verified, jobSeekerId: ids.unpaid, slotId: ids.verifiedSlot, onBehalfOfStaffId: who.agent.id });
    expect(res.status).toBe(400);
  });

  it('a shop that paid but is not field-checked needs the tick, then it books and is audited', async () => {
    const without = await book('ceo', { vacancyId: ids.paidUnchecked, jobSeekerId: ids.paid4, slotId: ids.paidUncheckedSlot, onBehalfOfStaffId: who.agent.id }).expect(400);
    expect(without.body.code).toBe('NOT_FIELD_CHECKED_CONFIRM_REQUIRED');
    expect(await prisma.interview.count({ where: { jobSeekerId: ids.paid4 } })).toBe(0);
    const res = await book('ceo', { vacancyId: ids.paidUnchecked, jobSeekerId: ids.paid4, slotId: ids.paidUncheckedSlot, onBehalfOfStaffId: who.agent.id, acknowledgeNotFieldChecked: true }).expect(201);
    interviewIds.push(res.body.id);
    expect(await proposer(res.body.id)).toBe(who.agent.id);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'interview.booked_not_field_checked', actorId: who.ceo.id } });
    expect(audit.after).toMatchObject({ businessId: ids.paidUncheckedBiz, acknowledged: true });
  });

  it('a shop that has not paid, or was rejected, still cannot be booked', async () => {
    for (const key of ['unpaidUnchecked', 'rejectedPaid']) {
      await book('ceo', { vacancyId: ids[key], jobSeekerId: ids.paid1, slotId: ids[`${key}Slot`], acknowledgeNotFieldChecked: true }).expect(400);
    }
  });

  it('book options: slots, walk-in hours, the warning, and the agent list by role', async () => {
    const warned = (await api().get(`/matches/book-options/${ids.paidUnchecked}/${ids.paid1}`).set('Authorization', bearer('ceo')).expect(200)).body;
    expect(warned.warning.code).toBe('NOT_FIELD_CHECKED');
    expect(warned.slots).toHaveLength(1);
    expect(warned.walkIn.start).toMatch(/^\d\d:\d\d$/);
    expect(warned.canPickAgent).toBe(true);
    const clean = (await api().get(`/matches/book-options/${ids.verified}/${ids.paid1}`).set('Authorization', bearer('agent')).expect(200)).body;
    expect(clean.warning).toBeNull();
    expect(clean.canPickAgent).toBe(false);
    const ceoAgents = (await api().get('/matches/follow-up-agents').set('Authorization', bearer('ceo')).expect(200)).body as Array<{ id: string }>;
    expect(ceoAgents.map((a) => a.id)).toEqual(expect.arrayContaining([who.agent.id, who.agentOther.id, who.field.id]));
    const tlAgents = (await api().get('/matches/follow-up-agents').set('Authorization', bearer('tl')).expect(200)).body as Array<{ id: string }>;
    expect(tlAgents.map((a) => a.id)).toEqual(expect.arrayContaining([who.agent.id, who.field.id]));
    expect(tlAgents.map((a) => a.id)).not.toContain(who.agentOther.id);
    expect((await api().get('/matches/follow-up-agents').set('Authorization', bearer('agent')).expect(200)).body).toEqual([]);
    await api().get('/matches/follow-up-agents').set('Authorization', bearer('hr')).expect(403);
  });

  it("book options stay inside the viewer's team", async () => {
    // book options: another team's vacancy or job seeker is 404 for a Team Lead
    await api().get(`/matches/book-options/${ids.verified}/${ids.paid1}`).set('Authorization', bearer('tlOther')).expect(404);
    await api().get(`/matches/book-options/${ids.verified}/${ids.paid1}`).set('Authorization', bearer('tl')).expect(200);
  });

  it('Matches treats the paid, unchecked shop as Ready with a warning flag; unpaid stays "check left"', async () => {
    const rows = (await api().get('/matches/vacancies').query({ trade }).set('Authorization', bearer('ceo')).expect(200)).body.rows as Array<{ id: string; readiness: { key: string }; notFieldChecked: boolean }>;
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId[ids.paidUnchecked]).toMatchObject({ readiness: { key: 'ready' }, notFieldChecked: true });
    expect(byId[ids.verified]).toMatchObject({ readiness: { key: 'ready' }, notFieldChecked: false });
    expect(byId[ids.unpaidUnchecked].readiness.key).toBe('business_check_left');
    expect(byId[ids.rejectedPaid].readiness.key).toBe('business_check_left');
  });

  it('Paid, needs action: a paid shop with no vacancy and a paid job seeker with a gap are listed; Team Lead scope and HR refusal hold', async () => {
    const gap = await prisma.jobSeeker.create({
      data: {
        code: `JS-BK${suffix}G`, name: `Gap Person`, phone: phone(), phoneVerified: true, city: 'Bengaluru', minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        status: 'active', paymentReceivedAt: new Date(), registeredByStaffId: who.agent.id, assignedStaffId: who.agent.id,
      },
    });
    seekerIds.push(gap.id);
    const ceo = (await api().get('/matches/needs-action').set('Authorization', bearer('ceo')).expect(200)).body;
    const biz = ceo.businesses.find((b: { id: string }) => b.id === ids.paidNoVacancyBiz);
    expect(biz).toMatchObject({ needs: ['No vacancy yet'], nextStep: 'Add vacancy' });
    expect(ceo.businesses.map((b: { id: string }) => b.id)).not.toContain(ids.verifiedBiz);
    expect(ceo.businesses.map((b: { id: string }) => b.id)).not.toContain(ids.unpaidUncheckedBiz);
    const person = ceo.jobSeekers.find((s: { id: string }) => s.id === gap.id);
    expect(person.needs).toEqual(expect.arrayContaining(['Trade', 'Location', 'Travel distance', 'Shift', 'Date of birth']));
    expect(JSON.stringify(ceo)).not.toMatch(/phone|paise|amount/i);
    const tlOther = (await api().get('/matches/needs-action').set('Authorization', bearer('tlOther')).expect(200)).body;
    expect(tlOther.businesses.map((b: { id: string }) => b.id)).not.toContain(ids.paidNoVacancyBiz);
    const tl = (await api().get('/matches/needs-action').set('Authorization', bearer('tl')).expect(200)).body;
    expect(tl.businesses.map((b: { id: string }) => b.id)).toContain(ids.paidNoVacancyBiz);
    await api().get('/matches/needs-action').set('Authorization', bearer('hr')).expect(403);
  });
});
