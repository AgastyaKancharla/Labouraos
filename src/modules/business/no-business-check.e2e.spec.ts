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

import { BusinessVerificationService } from './business-verification.service';

/**
 * Owner, 27 Dec 2026: with BUSINESS_CHECK_REQUIRED off (the default) a business whose owner signed is shown candidates and booked
 * with no visit, no approval, no ₹499 and no "book anyway" tick; signing asks for no visit. The rule with it on is in
 * matches/matches-booking.e2e.spec.ts and business-field-visit-verification.e2e.spec.ts.
 */
delete process.env.BUSINESS_CHECK_REQUIRED;

describe('No business check: the signed agreement is the only gate', () => {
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

  async function sign(businessId: string) {
    const b = await prisma.business.findUniqueOrThrow({ where: { id: businessId } });
    await prisma.businessAgreement.create({
      data: {
        businessId, version: 'v1', termsHash: 'h', noBypassMonths: 12, noBypassPenaltyPercent: 25, feePercent: 50, gstPercent: 18,
        signedName: 'Owner', signedPhone: b.phone, otpRequestId: `otp-nc-${businessId}`, signedAt: new Date(), documentStoragePath: 'a/b.html',
      },
    });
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

    const tl = await staff('tl', 'team_lead');
    const agent = await staff('agent', 'call_agent', { teamLeadId: tl.id, reportsToId: tl.id });
    await staff('ceo', 'ceo');
    await shop('signed', { verificationStatus: 'pending_visit', paid: false, owner: agent.id });
    await shop('unsigned', { verificationStatus: 'pending_visit', paid: true, owner: agent.id });
    await shop('rejected', { verificationStatus: 'rejected', paid: true, owner: agent.id });
    await shop('suspended', { verificationStatus: 'lead', paid: true, owner: agent.id });
    await shop('lead', { verificationStatus: 'lead', paid: false, owner: agent.id, vacancy: false });
    for (const key of ['signed', 'rejected', 'suspended', 'lead']) await sign(ids[`${key}Biz`]);
    await prisma.business.update({ where: { id: ids.suspendedBiz }, data: { suspendedAt: new Date() } });
    await seeker('paid1', true, agent.id);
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
    await prisma.businessAgreement.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.visitAssignment.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  }, 120000);

  const book = (key: string) => api().post('/interviews').set('Authorization', bearer('ceo'))
    .send({ vacancyId: ids[key], jobSeekerId: ids.paid1, slotId: ids[`${key}Slot`], onBehalfOfStaffId: who.agent.id });

  it('/health says no check is required', async () => {
    expect((await api().get('/health').expect(200)).body.businessCheckRequired).toBe(false);
  });

  it('Matches and the vacancy board show the signed business as ready, with no field warning; the unsigned one is not', async () => {
    const rows = (await api().get('/matches/vacancies').query({ trade }).set('Authorization', bearer('ceo')).expect(200)).body.rows as Array<{ id: string; readiness: { key: string; label: string }; notFieldChecked: boolean }>;
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId[ids.signed]).toMatchObject({ readiness: { key: 'ready' }, notFieldChecked: false });
    expect(byId[ids.unsigned].readiness).toMatchObject({ key: 'business_check_left', label: 'Agreement not signed' });
    expect(byId[ids.rejected].readiness.key).toBe('business_check_left');
    const options = (await api().get(`/matches/book-options/${ids.signed}/${ids.paid1}`).set('Authorization', bearer('ceo')).expect(200)).body;
    expect(options.warning).toBeNull();
  });

  it('unsigned (although the ₹499 is paid), turned down and suspended businesses cannot be booked', async () => {
    for (const key of ['unsigned', 'rejected', 'suspended']) await book(key).expect(400);
    expect(await prisma.interview.count({ where: { jobSeekerId: ids.paid1 } })).toBe(0);
  });

  it('a signed, unpaid, unvisited business is booked without the tick, and its stored status is untouched', async () => {
    const res = await book('signed').expect(201);
    interviewIds.push(res.body.id);
    expect((await prisma.business.findUniqueOrThrow({ where: { id: ids.signedBiz } })).verificationStatus).toBe('pending_visit');
  });

  it('signing a lead asks for no visit and does not move it to pending_visit', async () => {
    await app.get(BusinessVerificationService).advanceToPendingTlCheckIfReady(ids.leadBiz, who.agent.id);
    const after = await prisma.business.findUniqueOrThrow({ where: { id: ids.leadBiz } });
    expect(after.verificationStatus).not.toBe('pending_visit');
    expect(await prisma.visitAssignment.count({ where: { businessId: ids.leadBiz } })).toBe(0);
  });

  it('a visit somebody books anyway does not move the business to "visit needed"', async () => {
    await api().post(`/businesses/${ids.leadBiz}/visit-assignments`).set('Authorization', bearer('ceo')).send({ purpose: 'verification' });
    expect((await prisma.business.findUniqueOrThrow({ where: { id: ids.leadBiz } })).verificationStatus).not.toBe('pending_visit');
  });
});
