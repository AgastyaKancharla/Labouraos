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
import { PaymentService } from '../payment/payment.service';
import { ConsentLinkService } from '../consent/consent-link.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { APP_UPI_PAYMENT_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';

/**
 * 21 Dec 2026 (job seeker scenario test, problem 1): after 3 hits the app's "Pay ₹499 to start again"
 * opened his registration steps, which said "complete", and the server refused the payment. §6: "3 hits →
 * deactivated, no refund. Paying ₹499 again resets the hits and the 30-day clock." His own link now opens the
 * payment step again and takes the SAME reactivation request staff send (POST /job-seekers/:id/reactivate).
 */
describe('Pay ₹499 again on his own link after 3 hits (21 Dec 2026)', () => {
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
  const DAY = 24 * 60 * 60 * 1000;
  let utrSeq = 0;
  /** A 12-digit bank reference, new each time (bankUtr is unique). */
  const utr = () => `${stamp}${String((utrSeq += 1)).padStart(4, '0')}`.slice(-12).padStart(12, '7');

  beforeAll(async () => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    otp = app.get(OtpService);
    const passwordHash = await bcrypt.hash(password, 4);
    const agent = await prisma.staff.create({
      data: { code: `CA-PAG-${stamp}`, name: 'Pay Again Agent', email: `ca_payagain_${stamp}@laboura.local`, passwordHash, role: 'call_agent' },
    });
    staffIds.push(agent.id);
    // 26 Dec 2026 (main): his own app link pays only while paying in the app is switched on (off by default).
    const ceo = await prisma.staff.create({
      data: { code: `CEO-PAG-${stamp}`, name: 'Pay Again CEO', email: `ceo_payagain_${stamp}@laboura.local`, passwordHash, role: 'ceo' },
    });
    staffIds.push(ceo.id);
    await app.get(RuntimeSwitchService).set({ id: ceo.id, role: 'ceo' }, APP_UPI_PAYMENT_SWITCH, 'on', 'testing pay again on his own link');
    callAgentToken = (await enrolledLogin(server(), { email: agent.email, password }).expect(200)).body.accessToken;
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.jobSeekerHit.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
        await prisma.payment.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
        await prisma.publicLink.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.messageLog.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.statusHistory.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.consent.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.identityVerification.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
        await prisma.legalAcceptance.deleteMany({ where: { subjectId: { in: seekerIds } } }).catch(() => undefined);
        // Also the system's audit lines about these job seekers (activation, reactivation): the seed moves the code
        // counter back to the highest code in use, so a later test may get the same JS- code again.
        const codes = (await prisma.jobSeeker.findMany({ where: { id: { in: seekerIds } }, select: { code: true } })).map((s) => s.code);
        await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: codes } }] } });
        await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
        await prisma.runtimeSwitch.deleteMany({ where: { key: APP_UPI_PAYMENT_SWITCH } }).catch(() => undefined);
        await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
      }
    } finally {
      if (app) await app.close();
    }
  });

  async function open(token: string): Promise<string> {
    const minuteAgo = new Date(Date.now() - 60_000);
    await prisma.publicOtpSend.updateMany({ where: { sentAt: { gt: minuteAgo } }, data: { sentAt: minuteAgo } });
    const sent = await request(server()).post('/consent/send-otp').send({ token }).expect(201);
    const code = provider().getCode(sent.body.requestId);
    if (!code) throw new Error('Link OTP was not stored');
    await request(server()).post(`/registration/${token}/verify-otp`).send({ requestId: sent.body.requestId, code }).expect(201);
    return sent.body.requestId as string;
  }

  /** The app's link (POST /me/profiles/:id/links, purpose registration): his own, it takes the payment. */
  async function appLink(jobSeekerId: string): Promise<string> {
    const link = await app.get(ConsentLinkService).createLink(jobSeekerId, { sms: false, issuedTo: `customer:test-${stamp}`, revokeOthers: false });
    return link.token;
  }

  const status = (token: string, requestId?: string) =>
    request(server()).get(`/registration/${token}/status`).query(requestId ? { requestId } : {}).expect(200);

  /** Registered, consent and selfie, ₹499 confirmed, ID passed, then 3 hits: deactivated (as the hit sweep leaves him). */
  async function deactivatedSeeker() {
    const phone = `9${Math.floor(100000000 + Math.random() * 900000000)}`;
    const sent = await otp.sendOtp(phone);
    await otp.verifyOtp(sent.requestId, provider().getCode(sent.requestId)!);
    const created = await request(server())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({ name: 'Girish Bhat', phone, otpRequestId: sent.requestId, trades: [{ trade: 'Housekeeping', yearsExperience: 2 }], minSalary: 1600000, maxSalary: 1800000, shiftPreference: 'day' }))
      .expect(201);
    const id = created.body.id as string;
    seekerIds.push(id);
    const { token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set('Authorization', `Bearer ${callAgentToken}`).send({ jobSeekerId: id, kind: 'payment' }).expect(201));
    const requestId = await open(token);
    await request(server()).post('/consent/submit').send({ token, otpRequestId: requestId, purposes, language: 'en', textHash: await jobSeekerTermsHash(app, 'en') }).expect(201);
    await request(server()).post(`/registration/${token}/selfie`).field('requestId', requestId).field('captureSource', 'live_camera')
      .attach('photo', Buffer.from('camera-frame'), { filename: 'selfie.jpg', contentType: 'image/jpeg' }).expect(201);
    await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(201);
    const first = await prisma.payment.findFirstOrThrow({ where: { jobSeekerId: id, status: 'pending' } });
    const firstPaidAt = new Date(Date.now() - 20 * DAY);
    await app.get(PaymentService).onPaymentSucceeded(first.id, { confirmedAt: firstPaidAt, confirmedBy: 'bank_feed', bankUtr: utr() });
    await prisma.identityVerification.create({ data: { jobSeekerId: id, method: 'aadhaar_qr', vendor: 'in_house', status: 'verified', nameMatches: true, isAdult: true, verifiedAt: firstPaidAt } });
    await prisma.jobSeekerHit.createMany({
      data: ['offer_no_reply', 'interview_no_show', 'offer_declined'].map((reason, i) => ({ jobSeekerId: id, reason, recordedBy: 'system', recordedAt: new Date(Date.now() - (10 - i) * DAY) })),
    });
    await prisma.jobSeeker.update({ where: { id }, data: { status: 'deactivated', hitCount: 3, guaranteeStartsAt: firstPaidAt } });
    return { id, firstPaymentId: first.id, firstPaidAt };
  }

  it('his own link opens the ₹499 again; the same reactivation request staff use; once, however often he taps', async () => {
    const { id, firstPaymentId } = await deactivatedSeeker();
    // The app's "Pay ₹499 to start again" asks for a fresh link (a link that takes the payment).
    const token = await appLink(id);
    const locked = await status(token);
    // Before the code: nothing says "complete" or "paid" any more.
    expect(locked.body).toMatchObject({ otpRequired: true, registrationComplete: false, paymentConfirmed: false, progress: { payment: false, idCheck: true } });

    const requestId = await open(token);
    const opened = await status(token, requestId);
    expect(opened.body).toMatchObject({ currentStep: 'payment', steps: { consent: true, selfie: true, idCheck: true, payment: false }, payment: { state: 'not_started', amountPaise: 49900 } });

    const paid = await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(201);
    expect(paid.body.payment).toMatchObject({ amountPaise: 49900, reactivation: true });
    const again = await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(201);
    expect(again.body.payment.paymentId).toBe(paid.body.payment.paymentId);
    const requests = await prisma.payment.findMany({ where: { jobSeekerId: id, status: 'pending' } });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ reactivation: true, expectedAmountPaise: 49900, type: 'activation' });
    expect(requests[0]!.id).not.toBe(firstPaymentId);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'job_seeker.reactivation_initiated', after: { path: ['paymentId'], equals: requests[0]!.id } } });
    expect(audit?.after).toMatchObject({ via: 'own_link', reactivation: true });

    // The page now shows his new request waiting (pay page, not "paid").
    const waiting = await status(token, requestId);
    expect(waiting.body).toMatchObject({ currentStep: 'payment', payment: { state: 'pending' } });
    expect(waiting.body.payPageToken).toBeTruthy();

    // The bank confirms — twice (a webhook delivered again): hits reset and a new 30 days, once.
    const confirmedAt = new Date();
    const bankUtr = utr();
    await app.get(PaymentService).onPaymentSucceeded(requests[0]!.id, { confirmedAt, confirmedBy: 'bank_feed', bankUtr });
    const repeat = await app.get(PaymentService).onPaymentSucceeded(requests[0]!.id, { confirmedAt, confirmedBy: 'bank_feed', bankUtr });
    expect(repeat).toMatchObject({ alreadyProcessed: true });
    const after = await prisma.jobSeeker.findUniqueOrThrow({ where: { id } });
    expect(after).toMatchObject({ status: 'active', hitCount: 0 });
    expect(after.guaranteeStartsAt?.getTime()).toBe(confirmedAt.getTime());
    expect(await prisma.jobSeekerHit.count({ where: { jobSeekerId: id, supersededAt: null } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 'job_seeker.reactivated', entityCode: after.code } })).toBe(1);
    const done = await status(token, requestId);
    expect(done.body).toMatchObject({ currentStep: 'complete', steps: { payment: true }, payment: { state: 'confirmed' } });
  });

  it('a reactivation paid in an earlier round does not count once he is deactivated again', async () => {
    const { id } = await deactivatedSeeker();
    const token = await appLink(id);
    const requestId = await open(token);
    await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(201);
    const round2 = await prisma.payment.findFirstOrThrow({ where: { jobSeekerId: id, status: 'pending', reactivation: true } });
    await app.get(PaymentService).onPaymentSucceeded(round2.id, { confirmedAt: new Date(), confirmedBy: 'bank_feed', bankUtr: utr() });
    // Three more hits later: deactivated again.
    await prisma.jobSeeker.update({ where: { id }, data: { status: 'deactivated', hitCount: 3 } });
    const st = await status(token, requestId);
    expect(st.body).toMatchObject({ currentStep: 'payment', steps: { payment: false }, payment: { state: 'not_started' } });
  });

  it('closed and refunded still come back only through staff (unchanged)', async () => {
    const { id } = await deactivatedSeeker();
    await prisma.jobSeeker.update({ where: { id }, data: { status: 'refunded' } });
    const token = await appLink(id);
    const requestId = await open(token);
    expect((await status(token, requestId)).body.currentStep).toBe('complete');
    const refused = await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(400);
    expect(refused.body.message).toMatch(/reactivate/);
  });
});
