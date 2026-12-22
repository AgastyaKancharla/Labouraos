import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OtpService } from '../../common/otp/otp.service';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { enrolledLogin } from '../../test-support/enrolled-login-spec';
import { completeJobSeekerRegistration } from '../../test-support/job-seeker-registration';
import { withIssuedLinkToken } from '../../test-support/issued-link-token';
import { jobSeekerTermsHash } from '../../test-support/terms-hash';
import { JobSeekerFlowService } from './job-seeker-flow.service';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { registrationStepsStub } from '../../test-support/registration-steps';

/**
 * Owner, 20 Dec 2026: two links instead of one.
 * - The registration link a call agent sends is free: consent → selfie → ID check, then "registration successful"
 *   (one WhatsApp message). It never asks for money.
 * - The payment link goes by hand ("Send payment link"): the same pages, opening at the ₹499 once consent and
 *   the selfie are done. Owner, 21 Dec 2026 (both links side by side): it may also go before them, and then opens
 *   at consent, then the selfie, then the ₹499 — consent always comes before any payment.
 * - A field agent's link keeps the payment inside ("don't touch the field agent application").
 *
 * Owner, 21 Dec 2026: with the CEO switch registration_selfie_id OFF (the default) call-centre links ask only for
 * consent (consent-only-link.e2e.spec.ts). This file proves the OLD order still works behind the switch: the policy
 * is stubbed to "selfie and ID check required" (the switch ON).
 */
describe('Split registration and payment links, selfie and ID check switched ON (owner, 20 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let otp: OtpService;
  let callAgentToken: string;

  const stamp = `${Date.now().toString().slice(-6)}${randomUUID().replace(/\D/g, '').slice(0, 2) || '42'}`;
  const password = 'Password123!Secure';
  const seekerIds: string[] = [];
  const staffIds: string[] = [];
  const purposes = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates'];
  const server = () => app.getHttpServer();
  const provider = () => otp.getProvider() as MockOtpProvider;

  beforeAll(async () => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RegistrationStepsPolicy)
      .useValue(registrationStepsStub(true))
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    otp = app.get(OtpService);
    const passwordHash = await bcrypt.hash(password, 4);
    const agent = await prisma.staff.create({
      data: { code: `CA-SPL-${stamp}`, name: 'Split Link Agent', email: `ca_split_${stamp}@laboura.local`, passwordHash, role: 'call_agent' },
    });
    staffIds.push(agent.id);
    callAgentToken = (await enrolledLogin(server(), { email: agent.email, password }).expect(200)).body.accessToken;
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.payment.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
        await prisma.publicLink.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.messageLog.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.statusHistory.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.consent.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.identityVerification.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
        await prisma.legalAcceptance.deleteMany({ where: { subjectId: { in: seekerIds } } }).catch(() => undefined);
        await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
        await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
        await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
      }
    } finally {
      if (app) await app.close();
    }
  });

  async function register(): Promise<string> {
    const phone = `9${Math.floor(100000000 + Math.random() * 900000000)}`;
    const sent = await otp.sendOtp(phone);
    const code = provider().getCode(sent.requestId);
    if (!code) throw new Error('Mock OTP code was not stored');
    await otp.verifyOtp(sent.requestId, code);
    const created = await request(server())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({ name: 'Split Candidate', phone, otpRequestId: sent.requestId, trades: [{ trade: 'Housekeeping', yearsExperience: 2 }], minSalary: 1600000, maxSalary: 1800000, shiftPreference: 'day' }))
      .expect(201);
    seekerIds.push(created.body.id);
    return created.body.id as string;
  }

  const sendLink = (jobSeekerId: string, kind?: 'registration' | 'payment') =>
    request(server()).post('/consent/links').set('Authorization', `Bearer ${callAgentToken}`).send({ jobSeekerId, ...(kind ? { kind } : {}) });

  async function open(token: string): Promise<string> {
    // The 30-second wait between codes to one number (public-otp-limiter): in real life the payment link comes hours later.
    const minuteAgo = new Date(Date.now() - 60_000);
    await prisma.publicOtpSend.updateMany({ where: { sentAt: { gt: minuteAgo } }, data: { sentAt: minuteAgo } });
    const sent = await request(server()).post('/consent/send-otp').send({ token }).expect(201);
    const code = provider().getCode(sent.body.requestId);
    if (!code) throw new Error('Link OTP was not stored');
    await request(server()).post(`/registration/${token}/verify-otp`).send({ requestId: sent.body.requestId, code }).expect(201);
    return sent.body.requestId as string;
  }

  async function consentAndSelfie(token: string, requestId: string) {
    await request(server())
      .post('/consent/submit')
      .send({ token, otpRequestId: requestId, purposes, language: 'en', textHash: await jobSeekerTermsHash(app, 'en') })
      .expect(201);
    await request(server())
      .post(`/registration/${token}/selfie`)
      .field('requestId', requestId)
      .field('captureSource', 'live_camera')
      .attach('photo', Buffer.from('camera-frame'), { filename: 'selfie.jpg', contentType: 'image/jpeg' })
      .expect(201);
  }

  const status = (token: string, requestId?: string) =>
    request(server()).get(`/registration/${token}/status`).query(requestId ? { requestId } : {}).expect(200);

  it('the call agent\'s registration link is free: consent → selfie → ID check → done, and never asks for money', async () => {
    const id = await register();
    const { token } = await withIssuedLinkToken(app, () => sendLink(id).expect(201));
    const link = await prisma.publicLink.findFirst({ where: { subjectId: id, purpose: 'registration' }, orderBy: { createdAt: 'desc' } });
    expect(link?.metadata).toMatchObject({ registrationOnly: true });

    const locked = await status(token);
    expect(locked.body).toMatchObject({ otpRequired: true, paymentOnLink: false, registered: false });
    const requestId = await open(token);
    await consentAndSelfie(token, requestId);
    // After the selfie comes the ID check, not the payment.
    expect((await status(token, requestId)).body).toMatchObject({ currentStep: 'id_check', paymentOnLink: false });

    // The terms and the payment are refused on this link (after the page is open, never before).
    const terms = await request(server()).get(`/registration/${token}/terms`).query({ requestId }).expect(400);
    expect(terms.body.message).toContain('registration only');
    await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(400);
    await request(server()).post(`/registration/${token}/payment-only-link`).send({ requestId, phone: '9876543210' }).expect(400);

    await prisma.identityVerification.create({ data: { jobSeekerId: id, method: 'aadhaar_qr', vendor: 'in_house', status: 'verified', nameMatches: true, isAdult: true, verifiedAt: new Date() } });
    const done = await status(token, requestId);
    expect(done.body).toMatchObject({ currentStep: 'complete', registered: true, steps: { payment: false }, payment: { state: 'not_started' } });
    expect(await prisma.payment.count({ where: { jobSeekerId: id } })).toBe(0);

    // One "registration successful" message, once.
    const flow = app.get(JobSeekerFlowService);
    await flow.afterIdPassed(id, null, new Date());
    await flow.afterIdPassed(id, null, new Date());
    const rows = await prisma.messageLog.findMany({ where: { subjectId: id, template: 'registration_successful', status: { notIn: ['failed', 'blocked'] } } });
    expect(rows).toHaveLength(1);
  });

  it('the payment link goes by hand once consent and the selfie are done, and opens at the ₹499', async () => {
    const id = await register();
    const { token } = await withIssuedLinkToken(app, () => sendLink(id, 'registration').expect(201));
    const requestId = await open(token);
    await consentAndSelfie(token, requestId);

    const { token: payToken } = await withIssuedLinkToken(app, () => sendLink(id, 'payment').expect(201));
    const payLink = await prisma.publicLink.findFirst({ where: { subjectId: id, purpose: 'registration' }, orderBy: { createdAt: 'desc' } });
    expect(payLink?.metadata).toMatchObject({ issuedTo: 'payment_link' });
    expect((payLink?.metadata as { registrationOnly?: boolean }).registrationOnly).toBeUndefined();
    const payRequestId = await open(payToken);
    expect((await status(payToken, payRequestId)).body).toMatchObject({ currentStep: 'payment', paymentOnLink: true });
    const paid = await request(server()).post(`/registration/${payToken}/terms-and-payment`).send({ requestId: payRequestId, acceptTerms: true }).expect(201);
    expect(paid.body.payment.amountPaise).toBe(49900);

    // No "registration successful" message for someone whose latest link carries the payment.
    await prisma.identityVerification.create({ data: { jobSeekerId: id, method: 'aadhaar_qr', vendor: 'in_house', status: 'verified', nameMatches: true, isAdult: true, verifiedAt: new Date() } });
    await app.get(JobSeekerFlowService).afterIdPassed(id, null, new Date());
    expect(await prisma.messageLog.count({ where: { subjectId: id, template: 'registration_successful' } })).toBe(0);

    // Once he has paid, no payment link is needed.
    await prisma.jobSeeker.update({ where: { id }, data: { paymentReceivedAt: new Date() } });
    const again = await sendLink(id, 'payment').expect(409);
    expect(again.body.reason ?? again.body.message).toMatch(/already_paid|already paid/);
  });

  it('owner, 21 Dec 2026: the payment link can go before consent and the selfie, and opens at consent → selfie → ₹499 → ID check', async () => {
    const id = await register();
    const { token } = await withIssuedLinkToken(app, () => sendLink(id, 'payment').expect(201));
    const link = await prisma.publicLink.findFirst({ where: { subjectId: id, purpose: 'registration' }, orderBy: { createdAt: 'desc' } });
    expect(link?.metadata).toMatchObject({ issuedTo: 'payment_link' });
    expect((link?.metadata as { registrationOnly?: boolean }).registrationOnly).toBeUndefined();

    expect((await status(token)).body).toMatchObject({ otpRequired: true, paymentOnLink: true });
    const requestId = await open(token);
    // Consent first: nothing about money before it.
    expect((await status(token, requestId)).body).toMatchObject({ currentStep: 'consent', paymentOnLink: true, steps: { consent: false, selfie: false, payment: false } });
    await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(400);
    expect(await prisma.payment.count({ where: { jobSeekerId: id } })).toBe(0);

    await request(server())
      .post('/consent/submit')
      .send({ token, otpRequestId: requestId, purposes, language: 'en', textHash: await jobSeekerTermsHash(app, 'en') })
      .expect(201);
    // Then the selfie: still no payment.
    expect((await status(token, requestId)).body).toMatchObject({ currentStep: 'selfie', steps: { consent: true, selfie: false } });
    await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(400);
    expect(await prisma.payment.count({ where: { jobSeekerId: id } })).toBe(0);

    await request(server())
      .post(`/registration/${token}/selfie`)
      .field('requestId', requestId)
      .field('captureSource', 'live_camera')
      .attach('photo', Buffer.from('camera-frame'), { filename: 'selfie.jpg', contentType: 'image/jpeg' })
      .expect(201);
    // Then the ₹499 (terms, tick, UPI), before the ID check.
    expect((await status(token, requestId)).body).toMatchObject({ currentStep: 'payment', steps: { consent: true, selfie: true, idCheck: false } });
    const paid = await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(201);
    expect(paid.body.payment.amountPaise).toBe(49900);
    await prisma.jobSeeker.update({ where: { id }, data: { paymentReceivedAt: new Date() } });
    // The ID check comes after the payment, as before.
    expect((await status(token, requestId)).body).toMatchObject({ currentStep: 'id_check', paidWaitingForId: true });
  });

  it('owner, 21 Dec 2026: the other refusals stay — no salary floor, under 18, already paid', async () => {
    const noFloor = await register();
    await prisma.jobSeeker.update({ where: { id: noFloor }, data: { guaranteeFloorPaise: null } });
    const waiting = await sendLink(noFloor, 'payment').expect(409);
    expect(waiting.body.reason ?? waiting.body.message).toMatch(/waiting_for_trade|no salary floor/);

    const young = await register();
    const sixteen = new Date();
    sixteen.setUTCFullYear(sixteen.getUTCFullYear() - 16);
    await prisma.jobSeeker.update({ where: { id: young }, data: { dateOfBirth: sixteen } });
    const under = await sendLink(young, 'payment').expect(409);
    expect(under.body.reason ?? under.body.message).toMatch(/under_18|under 18/);

    const done = await register();
    await prisma.jobSeeker.update({ where: { id: done }, data: { paymentReceivedAt: new Date() } });
    const again = await sendLink(done, 'payment').expect(409);
    expect(again.body.reason ?? again.body.message).toMatch(/already_paid|already paid/);
    // None of them got a link.
    expect(await prisma.publicLink.count({ where: { subjectId: { in: [noFloor, young, done] }, purpose: 'registration' } })).toBe(0);
  });

  it('refuses an unknown kind of link', async () => {
    const id = await register();
    await sendLink(id, 'nonsense' as 'payment').expect(400);
  });
});
