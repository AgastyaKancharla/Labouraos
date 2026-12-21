import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OtpService } from '../../common/otp/otp.service';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { withIssuedLinkToken } from '../../test-support/issued-link-token';
import { seedOwnerPhotos } from '../../test-support/owner-photos';

/** Owner, 20 Dec 2026: the office's business link is sign-up only; the payment link goes separately. */
describe('business link from the office: onboarding only, payment link separate', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let otp: OtpService;
  const suffix = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const phoneDigits = `${String(Date.now()).slice(-4)}${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`;
  const ownerPhone = `+9197${phoneDigits}`;
  const staffIds: string[] = [];
  let callAgentId: string;
  let callToken: string;
  let businessId: string;
  const server = () => app.getHttpServer();
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const ageLinks = () => prisma.publicLink.updateMany({ where: { purpose: 'business_agreement', subjectId: businessId }, data: { createdAt: new Date(Date.now() - 25 * 3600 * 1000) } });
  const mkStaff = async (role: string, tag: string) => {
    const staff = await prisma.staff.create({
      data: { code: `${tag}-JS-${suffix}`, name: `Journey ${role}`, email: `journeysplit_${tag.toLowerCase()}_${suffix.toLowerCase()}@laboura.local`, passwordHash: await bcrypt.hash('Journey-Test-Password-1', 4), role: role as 'call_agent', status: 'active', city: 'Bengaluru' },
    });
    staffIds.push(staff.id);
    return { id: staff.id, token: jwt.sign({ sub: staff.id, role: staff.role, code: staff.code, email: staff.email }) };
  };

  beforeAll(async () => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    otp = app.get(OtpService);
    const agent = await mkStaff('call_agent', 'CA');
    callAgentId = agent.id;
    callToken = agent.token;
    const business = await prisma.business.create({
      data: {
        code: `BZ-JS-${suffix}`, name: `Journey Business ${suffix}`, phone: ownerPhone, phoneVerified: true, ownerName: 'Journey Owner',
        contactRole: 'owner', leadCreatedByStaffId: callAgentId, leadChannel: 'phone_call', verificationStatus: 'lead', journeyStartedAt: new Date(),
      },
    });
    businessId = business.id;
    await prisma.vacancy.create({ data: {
      code: `VC-JS-${suffix}`, businessId, capturedByStaffId: callAgentId, tradeSkill: 'Cook', headcount: 2,
      salaryMinPaise: 2500000, salaryMaxPaise: 3000000, salaryPeriod: 'monthly', shift: '9 AM - 6 PM',
      startDate: new Date('2026-12-28T00:00:00.000Z'), status: 'awaiting_confirmation',
    } });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: [`BZ-JS-${suffix}`, `VC-JS-${suffix}`] } }] } });
    await prisma.payment.deleteMany({ where: { businessId } });
    await prisma.consent.deleteMany({ where: { subjectType: 'business', subjectId: businessId } });
    await prisma.legalAcceptance.deleteMany({ where: { subjectType: 'business', subjectId: businessId } });
    await prisma.businessAgreement.deleteMany({ where: { businessId } });
    await prisma.businessOwnerCheck.deleteMany({ where: { businessId } });
    await prisma.businessOwnerPhoto.deleteMany({ where: { businessId } });
    await prisma.messageLog.deleteMany({ where: { subjectType: 'business', subjectId: businessId } });
    await prisma.statusHistory.deleteMany({ where: { subjectType: 'vacancy' } }).catch(() => undefined);
    await prisma.vacancy.deleteMany({ where: { businessId } });
    await prisma.publicLink.deleteMany({ where: { subjectId: businessId } });
    await prisma.business.deleteMany({ where: { id: businessId } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('the call agent\'s link has no payment step: 3 steps, the page refuses money, and after signing the agent sends the payment link', async () => {
    const { token } = await withIssuedLinkToken(app, () => request(server()).post(`/businesses/${businessId}/agreement-links`).set(auth(callToken)).send({}).expect(201));
    const link = await prisma.publicLink.findFirst({ where: { purpose: 'business_agreement', subjectId: businessId }, orderBy: { createdAt: 'desc' } });
    expect(link?.metadata).toMatchObject({ onboardingOnly: true });
    const page = await request(server()).get(`/consent/${token}/journey`).expect(200);
    expect(page.body.steps.map((s: { key: string }) => s.key)).toEqual(['sign', 'proofs', 'vacancies']);
    expect(page.body).toMatchObject({ current: 'sign', index: 1, total: 3 });
    const before = await request(server()).get(`/businesses/${businessId}/journey`).set(auth(callToken)).expect(200);
    expect(before.body).toMatchObject({ onboardingOnly: true, hidesFirstHireLink: false, paymentLink: { separate: true, canSend: false, paid: false } });
    // The page never asks for money.
    await request(server()).post(`/consent/${token}/journey/payment`).expect(409);

    await seedOwnerPhotos(prisma, businessId);
    const sent = await request(server()).post('/consent/send-otp').send({ token }).expect(201);
    const code = (otp.getProvider() as MockOtpProvider).getCode(sent.body.requestId);
    await request(server()).post('/consent/submit')
      .send({ token, otpRequestId: sent.body.requestId, otpCode: code, signedName: 'Journey Owner', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] })
      .expect(201);
    const after = await request(server()).get(`/businesses/${businessId}/journey`).set(auth(callToken)).expect(200);
    expect(after.body.paymentLink).toMatchObject({ separate: true, canSend: true, paid: false });
    // The payment link is the first-hire request the agent sends by hand.
    const pay = await request(server()).post(`/businesses/${businessId}/first-hire/payment-request`).set(auth(callToken)).send({ channel: 'sms' }).expect(201);
    expect(pay.body.amountPaise).toBeGreaterThanOrEqual(49900); // ₹499 (+ GST at the agreement's rate once registered)

    // A resend keeps the kind: still onboarding only.
    await ageLinks();
    await request(server()).post(`/businesses/${businessId}/journey/resend`).set(auth(callToken)).send({}).expect(201);
    const latest = await prisma.publicLink.findFirst({ where: { purpose: 'business_agreement', subjectId: businessId }, orderBy: { createdAt: 'desc' } });
    expect(latest?.metadata).toMatchObject({ onboardingOnly: true });
  });

  it('on the "15% at selection" plan nothing is asked now: no payment link, no pay step on the owner\'s page, the payment routes answer 409', async () => {
    // The plan is the agent's (owner, 20 Dec 2026); the business is already signed (first test), so a ₹499 would be due on the other plans.
    await prisma.business.update({ where: { id: businessId }, data: { firstHirePlan: 'full_at_selection', firstHireRequired: true, firstHirePaidAt: null } });
    const office = await request(server()).get(`/businesses/${businessId}/journey`).set(auth(callToken)).expect(200);
    expect(office.body).toMatchObject({ firstHirePlan: 'full_at_selection', payAtSelection: true, paymentLink: { separate: true, canSend: false, paid: false } });
    const refused = await request(server()).post(`/businesses/${businessId}/first-hire/payment-request`).set(auth(callToken)).send({ channel: 'sms' }).expect(409);
    expect(refused.body.code).toBe('NO_UPFRONT_PAYMENT');

    // A field agent's link (payment inside the link on the other plans) has no pay step either, and the page refuses money.
    await ageLinks();
    const { token } = await withIssuedLinkToken(app, () => request(server()).post(`/businesses/${businessId}/journey/resend`).set(auth(callToken)).send({}).expect(201));
    await prisma.publicLink.updateMany({ where: { purpose: 'business_agreement', subjectId: businessId }, data: { metadata: {} } });
    const page = await request(server()).get(`/consent/${token}/journey`).expect(200);
    expect(page.body.steps.map((s: { key: string }) => s.key)).not.toContain('pay');
    await request(server()).post(`/consent/${token}/journey/payment`).expect(409);
    expect(await prisma.payment.count({ where: { businessId, type: 'first_hire_fee', status: 'pending' } })).toBe(1); // only the earlier test's request; none made now

    // Back on the ₹499 plan the pay step and the payment link return.
    await prisma.business.update({ where: { id: businessId }, data: { firstHirePlan: 'starter' } });
    const back = await request(server()).get(`/consent/${token}/journey`).expect(200);
    expect(back.body.steps.map((s: { key: string }) => s.key)).toContain('pay');
    expect((await request(server()).get(`/businesses/${businessId}/journey`).set(auth(callToken)).expect(200)).body).toMatchObject({ firstHirePlan: 'starter', payAtSelection: false });
  });
});
