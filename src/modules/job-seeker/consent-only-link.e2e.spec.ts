import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OtpService } from '../../common/otp/otp.service';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { IdService } from '../../common/id/id.service';
import { enrolledLogin } from '../../test-support/enrolled-login-spec';
import { completeJobSeekerRegistration } from '../../test-support/job-seeker-registration';
import { withIssuedLinkToken } from '../../test-support/issued-link-token';
import { jobSeekerTermsHash } from '../../test-support/terms-hash';
import { JobSeekerFlowService } from './job-seeker-flow.service';
import { PaymentService } from '../payment/payment.service';
import { ConsentLinkService } from '../consent/consent-link.service';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { JobSeekerService } from './job-seeker.service';
import { CallScorecardMetricsService } from '../target/call-scorecard-metrics.service';

jest.setTimeout(180000);

/**
 * Owner, 21 Dec 2026: links sent from the call centre ask only for consent (no selfie, no ID check) while the CEO
 * switch registration_selfie_id is Off (its default). The payment link is a second link. Paying makes the person
 * active with the 30 days from the day he paid. People already "paid, waiting for ID" are released with their 30
 * days from their own payment day. Field agents' links, and the app, keep today's steps.
 */
describe('Consent-only call-centre links (owner, 21 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let otp: OtpService;
  let idService: IdService;
  let payments: PaymentService;
  let flow: JobSeekerFlowService;
  let links: ConsentLinkService;
  let policy: RegistrationStepsPolicy;
  let jobSeekers: JobSeekerService;
  let callAgentToken: string;
  let agentId: string;

  const stamp = `${Date.now().toString().slice(-6)}${randomUUID().replace(/\D/g, '').slice(0, 2) || '42'}`;
  const password = 'Password123!Secure';
  const seekerIds: string[] = [];
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  const purposes = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates'];
  const DAY = 24 * 60 * 60 * 1000;
  const server = () => app.getHttpServer();
  const provider = () => otp.getProvider() as MockOtpProvider;

  beforeAll(async () => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    otp = app.get(OtpService);
    idService = app.get(IdService);
    payments = app.get(PaymentService);
    flow = app.get(JobSeekerFlowService);
    links = app.get(ConsentLinkService);
    policy = app.get(RegistrationStepsPolicy);
    jobSeekers = app.get(JobSeekerService);
    const passwordHash = await bcrypt.hash(password, 4);
    const agent = await prisma.staff.create({
      data: { code: `CA-CO-${stamp}`, name: 'Consent Only Agent', email: `ca_co_${stamp}@laboura.local`, passwordHash, role: 'call_agent' },
    });
    staffIds.push(agent.id);
    agentId = agent.id;
    callAgentToken = (await enrolledLogin(server(), { email: agent.email, password }).expect(200)).body.accessToken;
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.payment.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
        await prisma.publicLink.deleteMany({ where: { subjectId: { in: [...seekerIds, ...businessIds] } } });
        await prisma.messageLog.deleteMany({ where: { subjectId: { in: [...seekerIds, ...businessIds] } } });
        await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.permanentBan.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.statusHistory.deleteMany({ where: { subjectId: { in: seekerIds } } });
        await prisma.consent.deleteMany({ where: { subjectId: { in: [...seekerIds, ...businessIds] } } });
        await prisma.identityVerification.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
        await prisma.legalAcceptance.deleteMany({ where: { subjectId: { in: [...seekerIds, ...businessIds] } } }).catch(() => undefined);
        await prisma.businessAgreement.deleteMany({ where: { businessId: { in: businessIds } } });
        await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
        await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
        await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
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
      .send(completeJobSeekerRegistration({ name: 'Consent Only Candidate', phone, otpRequestId: sent.requestId, trades: [{ trade: 'Housekeeping', yearsExperience: 2 }], minSalary: 1600000, maxSalary: 1800000, shiftPreference: 'day' }))
      .expect(201);
    seekerIds.push(created.body.id);
    return created.body.id as string;
  }

  const sendLink = (jobSeekerId: string, kind?: 'registration' | 'payment' | 'first_payment') =>
    request(server()).post('/consent/links').set('Authorization', `Bearer ${callAgentToken}`).send({ jobSeekerId, ...(kind ? { kind } : {}) });

  async function open(token: string): Promise<string> {
    const minuteAgo = new Date(Date.now() - 60_000);
    await prisma.publicOtpSend.updateMany({ where: { sentAt: { gt: minuteAgo } }, data: { sentAt: minuteAgo } });
    const sent = await request(server()).post('/consent/send-otp').send({ token }).expect(201);
    const code = provider().getCode(sent.body.requestId);
    if (!code) throw new Error('Link OTP was not stored');
    await request(server()).post(`/registration/${token}/verify-otp`).send({ requestId: sent.body.requestId, code }).expect(201);
    return sent.body.requestId as string;
  }

  async function giveConsent(token: string, requestId: string) {
    await request(server())
      .post('/consent/submit')
      .send({ token, otpRequestId: requestId, purposes, language: 'en', textHash: await jobSeekerTermsHash(app, 'en') })
      .expect(201);
  }

  const status = (token: string, requestId?: string) =>
    request(server()).get(`/registration/${token}/status`).query(requestId ? { requestId } : {}).expect(200);

  async function pay(jobSeekerId: string, confirmedAt: Date) {
    const row = await prisma.payment.create({
      data: { code: await idService.generateCode('payment'), type: 'activation', amount: 49900, expectedAmountPaise: 49900, status: 'pending', subjectType: 'job_seeker', subjectId: jobSeekerId, jobSeekerId },
    });
    await payments.onPaymentSucceeded(row.id, { confirmedAt, confirmedBy: 'bank_feed', bankUtr: `UTRCO${stamp}${Math.floor(Math.random() * 1e6)}` });
    return row;
  }

  /** A person "paid, waiting for ID" since `daysAgo`, whose latest link the call centre sent (free link) unless told otherwise. */
  async function paidWaiting(daysAgo: number, link: 'free' | 'field' | 'none' = 'free') {
    const id = await register();
    const paidAt = new Date(Date.now() - daysAgo * DAY);
    await prisma.jobSeeker.update({ where: { id }, data: { status: 'paid_waiting_id', paymentReceivedAt: paidAt, guaranteeStartsAt: null } });
    if (link !== 'none') {
      await prisma.publicLink.deleteMany({ where: { subjectId: id } });
      await links.createLink(id, { sms: false, issuedTo: link === 'field' ? 'field_agent' : undefined, registrationOnly: link === 'free' });
    }
    return { id, paidAt };
  }

  it('22 Dec 2026: someone else pays from the call centre — an open ₹499 request becomes the ₹99 one; a payer who gave a bank reference keeps his', async () => {
    const id = await register();
    const { token } = await withIssuedLinkToken(app, () => sendLink(id, 'payment').expect(201));
    const requestId = await open(token);
    await giveConsent(token, requestId);
    await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(201);
    // Owner, 28 Dec 2026: the payer's number is saved on his record first; a typed number that is not saved is refused.
    const payerPhones = [1, 2].map((n) => `98${String(Date.now()).slice(-7)}${n}`);
    for (const [i, phone] of payerPhones.entries()) {
      await prisma.extraContactNumber.create({ data: { subjectType: 'job_seeker', subjectId: id, name: `Payer ${i + 1}`, relation: 'family', phone: `+91${phone}`, createdByStaffId: agentId } });
    }
    const payerLink = (n: number) => request(server()).post(`/job-seekers/${id}/payment-only-link`).set('Authorization', `Bearer ${callAgentToken}`).send({ phone: payerPhones[n - 1] });
    const pending = () => prisma.payment.findMany({ where: { jobSeekerId: id, type: 'activation', status: 'pending' } });

    await prisma.payment.updateMany({ where: { jobSeekerId: id }, data: { payerUtrHint: '612345678901' } });
    await payerLink(1).expect(201);
    expect((await pending()).map((p) => p.expectedAmountPaise)).toEqual([49900]);

    await prisma.payment.updateMany({ where: { jobSeekerId: id }, data: { payerUtrHint: null } });
    await payerLink(2).expect(201);
    // Owner, 28 Dec 2026: the Rs 99 request is made beside the open Rs 499 one.
    expect((await pending()).map((p) => p.expectedAmountPaise).sort()).toEqual([49900, 9900].sort());
  });

  it('free link: consent only, then "thank you"; no selfie, no ID check, no payment; not matched until he pays', async () => {
    const id = await register();
    const { token } = await withIssuedLinkToken(app, () => sendLink(id).expect(201));
    expect((await status(token)).body).toMatchObject({ otpRequired: true, paymentOnLink: false, selfieIdRequired: false, registered: false });
    const requestId = await open(token);
    expect((await status(token, requestId)).body).toMatchObject({ currentStep: 'consent', selfieIdRequired: false });
    await giveConsent(token, requestId);

    const done = await status(token, requestId);
    expect(done.body).toMatchObject({ currentStep: 'complete', registered: true, selfieIdRequired: false, paidWaitingForId: false, steps: { consent: true, selfie: false, idCheck: false, payment: false } });
    // Locked view (a new tab, no code yet) says the same.
    expect((await status(token)).body).toMatchObject({ otpRequired: true, registered: true, selfieIdRequired: false });
    // The free link never takes money.
    await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(400);
    expect(await prisma.payment.count({ where: { jobSeekerId: id } })).toBe(0);

    // He is consented, NOT active, with no 30-day clock; he is not matched until he pays (owner, 22 Dec).
    const row = await prisma.jobSeeker.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'consented', paymentReceivedAt: null, guaranteeStartsAt: null });
    expect(await policy.consentOnlyMatchableIds([id])).toEqual([id]);

    // Staff view: consent is the only step asked; the stuck box points at the payment link.
    const registration = await jobSeekers.getRegistrationStatus(id);
    expect(registration).toMatchObject({ selfieIdRequired: false, paidWaitingForId: false, guaranteeStartsAt: null });
    expect(registration.steps.selfie).toMatchObject({ state: 'not_started', required: false });
    expect(registration.steps.idCheck).toMatchObject({ state: 'not_started', required: false });
  });

  it('30 Dec 2026: on the consent step the page gets the numbers of its short box, from Settings and for this link; nothing before the code or after consent', async () => {
    const policy = await prisma.pricingPolicy.findFirstOrThrow({ orderBy: { createdAt: 'desc' } });
    const numbers = { feePaise: policy.activationFeePaise, guaranteeDays: policy.jobSeekerGuaranteeDays, offerReplyHours: policy.offerReplyHours };
    const id = await register();
    const { token } = await withIssuedLinkToken(app, () => sendLink(id, 'registration').expect(201));
    expect((await status(token)).body).not.toHaveProperty('inShort');
    expect((await status(token, await open(token))).body.inShort).toMatchObject({ kind: 'consent_only', ...numbers });

    const { token: first } = await withIssuedLinkToken(app, () => sendLink(id, 'first_payment').expect(201));
    const requestId = await open(first);
    expect((await status(first, requestId)).body).toMatchObject({ currentStep: 'consent', inShort: { kind: 'first_part', ...numbers } });
    await giveConsent(first, requestId);
    expect((await status(first, requestId)).body).not.toHaveProperty('inShort');
  });

  it('payment link: terms open without a selfie; paying makes him active with the 30 days from the payment day', async () => {
    const id = await register();
    const { token: freeToken } = await withIssuedLinkToken(app, () => sendLink(id, 'registration').expect(201));
    await giveConsent(freeToken, await open(freeToken));

    const { token } = await withIssuedLinkToken(app, () => sendLink(id, 'payment').expect(201));
    const requestId = await open(token);
    expect((await status(token, requestId)).body).toMatchObject({ currentStep: 'payment', paymentOnLink: true, selfieIdRequired: false });
    // Not a selfie error: the terms page opens.
    const terms = await request(server()).get(`/registration/${token}/terms`).query({ requestId }).expect(200);
    expect(terms.body.amountPaise).toBe(49900);
    const accepted = await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(201);
    expect(accepted.body.payment.amountPaise).toBe(49900);
    // Still unpaid: not active, no clock.
    expect(await prisma.jobSeeker.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'consented', guaranteeStartsAt: null });

    const confirmedAt = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await pay(id, confirmedAt);
    const after = await prisma.jobSeeker.findUniqueOrThrow({ where: { id } });
    expect(after.status).toBe('active');
    expect(after.guaranteeStartsAt?.getTime()).toBe(confirmedAt.getTime());
    expect(after.paymentReceivedAt?.getTime()).toBe(confirmedAt.getTime());
    expect(await prisma.statusHistory.count({ where: { subjectId: id, toStatus: 'active', reason: 'activated_via_payment' } })).toBe(1);
    // The page now says done with the end date.
    expect((await status(token, requestId)).body).toMatchObject({ currentStep: 'complete', paidWaitingForId: false, payment: { state: 'confirmed' } });
  });

  it('Rs 99 link (owner, 22 Dec 2026): the page, the QR request and the terms say Rs 99; paying it starts the 30 days; the Rs 499 link after it asks Rs 499 again', async () => {
    const id = await register();
    const { token: freeToken } = await withIssuedLinkToken(app, () => sendLink(id, 'registration').expect(201));
    await giveConsent(freeToken, await open(freeToken));

    const { token } = await withIssuedLinkToken(app, () => sendLink(id, 'first_payment').expect(201));
    const requestId = await open(token);
    expect((await status(token, requestId)).body).toMatchObject({ currentStep: 'payment', paymentOnLink: true, payment: { amountPaise: 9900 } });
    const terms = await request(server()).get(`/registration/${token}/terms`).query({ requestId }).expect(200);
    expect(terms.body.amountPaise).toBe(9900);
    const accepted = await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(201);
    expect(accepted.body.payment.amountPaise).toBe(9900);
    const open99 = await prisma.payment.findFirstOrThrow({ where: { jobSeekerId: id, type: 'activation', status: 'pending' } });
    expect(open99.expectedAmountPaise).toBe(9900);

    // Owner, 28 Dec 2026: the Rs 499 link opened next asks Rs 499 and the Rs 99 request stays open beside it.
    const { token: fullToken } = await withIssuedLinkToken(app, () => sendLink(id, 'payment').expect(201));
    const fullRequest = await open(fullToken);
    // The open Rs 99 request is not shown on the Rs 499 link: Rs 499, no pay page yet, so the page asks him to agree again.
    expect((await status(fullToken, fullRequest)).body).toMatchObject({ payment: { amountPaise: 49900, state: 'not_started' }, payPageToken: null });
    const fullAccepted = await request(server()).post(`/registration/${fullToken}/terms-and-payment`).send({ requestId: fullRequest, acceptTerms: true }).expect(201);
    expect(fullAccepted.body.payment.amountPaise).toBe(49900);
    const openAmounts = await prisma.payment.findMany({ where: { jobSeekerId: id, type: 'activation', status: 'pending' }, select: { expectedAmountPaise: true } });
    expect(openAmounts.map((p) => p.expectedAmountPaise).sort()).toEqual([49900, 9900].sort());

    // And back to the Rs 99 link: its own open request is shown, and agreeing again makes no second one.
    const { token: again } = await withIssuedLinkToken(app, () => sendLink(id, 'first_payment').expect(201));
    const againRequest = await open(again);
    expect((await status(again, againRequest)).body).toMatchObject({ payment: { amountPaise: 9900 } });
    const back = await request(server()).post(`/registration/${again}/terms-and-payment`).send({ requestId: againRequest, acceptTerms: true }).expect(201);
    expect(back.body.payment.amountPaise).toBe(9900);
    expect(await prisma.payment.count({ where: { jobSeekerId: id, type: 'activation', status: 'pending' } })).toBe(2);

    // Paying the Rs 99 is the registration payment: active, the 30 days start that day, and the Rs 499 request closes.
    const confirmedAt = new Date(Date.now() - 60 * 60 * 1000);
    const row = await prisma.payment.findFirstOrThrow({ where: { jobSeekerId: id, type: 'activation', status: 'pending', expectedAmountPaise: 9900 } });
    expect(row.id).toBe(open99.id);
    const utr = `UTR99${stamp}${Math.floor(Math.random() * 1e6)}`;
    await payments.onPaymentSucceeded(row.id, { confirmedAt, confirmedBy: 'bank_feed', bankUtr: utr });
    // A repeated webhook changes nothing.
    await payments.onPaymentSucceeded(row.id, { confirmedAt, confirmedBy: 'bank_feed', bankUtr: utr });
    const after = await prisma.jobSeeker.findUniqueOrThrow({ where: { id } });
    expect(after.status).toBe('active');
    expect(after.guaranteeStartsAt?.getTime()).toBe(confirmedAt.getTime());
    const closed = await prisma.payment.findFirstOrThrow({ where: { jobSeekerId: id, type: 'activation', expectedAmountPaise: 49900 } });
    expect(closed.status).toBe('failed');
    expect(await prisma.statusHistory.count({ where: { subjectType: 'payment', subjectId: closed.id, reason: 'closed_other_paid' } })).toBe(1);
    // The closed request never hides the payment he made: the page and the staff panel both say paid.
    expect((await status(again, againRequest)).body).toMatchObject({ currentStep: 'complete', payment: { state: 'confirmed' } });
    expect((await jobSeekers.getRegistrationStatus(id)).steps.payment.state).toBe('done');
  });

  it('owner, 29 Dec 2026: "registration done" goes at once on the free link, and after 7 quiet minutes on a payment link; a payer is never told his ID is verified', async () => {
    const sentTo = (id: string, template: string) => prisma.messageLog.count({ where: { subjectId: id, template, channel: 'whatsapp', status: { notIn: ['failed', 'blocked'] } } });
    const free = await register();
    const { token: freeToken } = await withIssuedLinkToken(app, () => sendLink(free, 'registration').expect(201));
    await giveConsent(freeToken, await open(freeToken));
    expect(await sentTo(free, 'registration_successful')).toBe(1);

    const later = await register();
    const { token } = await withIssuedLinkToken(app, () => sendLink(later, 'first_payment').expect(201));
    await giveConsent(token, await open(token));
    // The pay page is next: not interrupted.
    expect(await sentTo(later, 'registration_successful')).toBe(0);
    // The next noon in India: inside the last day, outside the quiet hours, more than 7 minutes later.
    const noon = new Date(Date.now() + 10 * 60_000);
    while (noon.getUTCHours() !== 7) noon.setTime(noon.getTime() + 60 * 60_000);
    await flow.sendProgressReminders(noon);
    await flow.sendProgressReminders(noon);
    expect(await sentTo(later, 'registration_successful')).toBe(1);
    expect(await sentTo(free, 'registration_successful')).toBe(1);

    const { phone } = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: later }, select: { phone: true } });
    const chat = await prisma.whatsAppConversation.create({ data: { phone, lastInboundAt: new Date() } });
    try {
      await pay(later, new Date());
      expect(await sentTo(later, 'js_days_started')).toBe(1);
      expect(await sentTo(later, 'guarantee_started')).toBe(0);
    } finally {
      await prisma.whatsAppConversation.delete({ where: { id: chat.id } });
    }
  });

  it('a standing under-18 stop keeps a payer at "paid, waiting for ID"', async () => {
    const id = await register();
    const { token } = await withIssuedLinkToken(app, () => sendLink(id, 'payment').expect(201));
    await giveConsent(token, await open(token));
    await prisma.identityVerification.create({ data: { jobSeekerId: id, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', status: 'failed', isAdult: false, nameMatches: true } });
    await pay(id, new Date());
    expect(await prisma.jobSeeker.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'paid_waiting_id', guaranteeStartsAt: null });
    expect(await policy.consentOnlyMatchableIds([id])).toEqual([]);
  });

  it('the 5-minute release: "paid, waiting for ID" on a call-centre link becomes active, 30 days from the day he paid', async () => {
    const released = await paidWaiting(10);
    const field = await paidWaiting(10, 'field');
    const noLink = await paidWaiting(10, 'none');
    const stopped = await paidWaiting(10);
    await prisma.identityVerification.create({ data: { jobSeekerId: stopped.id, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', status: 'failed', isAdult: false, nameMatches: true } });
    const suspect = await paidWaiting(10);
    await prisma.reviewFlag.create({ data: { code: `RF-CO-${stamp}-1`, kind: 'registration_suspect', subjectType: 'job_seeker', subjectId: suspect.id, status: 'open', ownerRole: 'manager' } });
    const banned = await paidWaiting(10);
    await prisma.permanentBan.create({
      data: { subjectType: 'job_seeker', subjectId: banned.id, category: 'forged_id', reason: 'test', phoneHash: `co-${stamp}`, bannedByStaffId: agentId, bannedAt: new Date() },
    });
    const noDate = await paidWaiting(10);
    await prisma.jobSeeker.update({ where: { id: noDate.id }, data: { paymentReceivedAt: null } });

    const result = await flow.releasePaidWaitingId(new Date());
    expect(result.released).toBeGreaterThanOrEqual(1);
    expect(result.missingPaymentDate).toBeGreaterThanOrEqual(1);

    const one = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: released.id } });
    expect(one.status).toBe('active');
    // Not the release time, not now: his own payment day.
    expect(one.guaranteeStartsAt?.getTime()).toBe(released.paidAt.getTime());
    expect(await prisma.statusHistory.count({ where: { subjectId: released.id, reason: 'guarantee_started_id_not_required' } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { entityCode: one.code, action: 'job_seeker.guarantee_started' } })).toBe(1);

    for (const left of [field, noLink, stopped, suspect, banned, noDate]) {
      expect(await prisma.jobSeeker.findUniqueOrThrow({ where: { id: left.id } })).toMatchObject({ status: 'paid_waiting_id', guaranteeStartsAt: null });
    }
    // Run it again: nothing changes (idempotent).
    await flow.releasePaidWaitingId(new Date());
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: released.id } })).guaranteeStartsAt?.getTime()).toBe(released.paidAt.getTime());
    expect(await prisma.statusHistory.count({ where: { subjectId: released.id, reason: 'guarantee_started_id_not_required' } })).toBe(1);
  });

  it('agent scorecard: a consent-only job seeker counts as onboarded on the day of consent (owner, Q2)', async () => {
    const metrics = app.get(CallScorecardMetricsService);
    const range = { start: new Date(Date.now() - DAY), end: new Date(Date.now() + DAY) };
    const ctx = { now: new Date(), off: () => false, shiftOf: () => ({ startMinutes: 540, endMinutes: 1140 }) } as never;
    const before = (await metrics.compute([agentId], range, ctx)).get(agentId)?.jobSeekersOnboarded ?? 0;
    const id = await register();
    await prisma.jobSeeker.update({ where: { id }, data: { registeredByStaffId: agentId } });
    const { token } = await withIssuedLinkToken(app, () => sendLink(id).expect(201));
    await giveConsent(token, await open(token));
    const field = await register();
    await prisma.jobSeeker.update({ where: { id: field }, data: { registeredByStaffId: agentId } });
    const fieldLink = await links.createLink(field, { sms: false, issuedTo: 'field_agent' });
    await giveConsent(fieldLink.token as string, await open(fieldLink.token as string));

    const after = (await metrics.compute([agentId], range, ctx)).get(agentId)?.jobSeekersOnboarded ?? 0;
    // The consent-only person counts; the field-link person (selfie and ID still to do) does not.
    expect(after - before).toBe(1);
  });

  it('a field agent\'s link (and the app) still asks for the selfie and the ID check', async () => {
    const id = await register();
    const issued = await links.createLink(id, { sms: false, issuedTo: 'field_agent' });
    const token = issued.token as string;
    expect((await status(token)).body).toMatchObject({ otpRequired: true, paymentOnLink: true, selfieIdRequired: true });
    const requestId = await open(token);
    await giveConsent(token, requestId);
    expect((await status(token, requestId)).body).toMatchObject({ currentStep: 'selfie', selfieIdRequired: true, registered: false });
    expect(await policy.requiredForSeeker(id)).toBe(true);
    expect(await policy.consentOnlyMatchableIds([id])).toEqual([]);
    // The selfie is still needed before the payment terms on this link.
    await request(server()).get(`/registration/${token}/terms`).query({ requestId }).expect(400);
  });

  it('business: a call-centre agreement link signs without owner photos; a full link still needs them', async () => {
    const phone = `+9198${String(Date.now()).slice(-4)}${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`;
    const business = await prisma.business.create({
      data: { code: `BZ-CO-${stamp}`, name: `Consent Only Business ${stamp}`, phone, phoneVerified: true, ownerName: 'Owner Test', contactRole: 'manager', leadCreatedByStaffId: agentId, leadChannel: 'phone_call', verificationStatus: 'lead' },
    });
    businessIds.push(business.id);

    const full = await links.createAgreementLink(business.id, agentId, 'en', { sms: false });
    const fullPage = await request(server()).get(`/consent/${full.token}`).set('Accept', 'application/json').expect(200);
    expect(fullPage.body.ownerPhotosRequired).toBe(true);
    expect(fullPage.body.ownerPhotos).toMatchObject({ selfie: false, shop: false });

    const onboarding = await links.createAgreementLink(business.id, agentId, 'en', { sms: false, onboardingOnly: true });
    const page = await request(server()).get(`/consent/${onboarding.token}`).set('Accept', 'application/json').expect(200);
    expect(page.body.ownerPhotosRequired).toBe(false);
    expect(page.body.ownerPhotos).toBeNull();

    const sent = await request(server()).post('/consent/send-otp').send({ token: onboarding.token }).expect(201);
    const code = provider().getCode(sent.body.requestId);
    const signed = await request(server())
      .post('/consent/submit')
      .send({ token: onboarding.token, otpRequestId: sent.body.requestId, otpCode: code, signedName: 'Owner Test', purposes: ['agreement_terms', 'agreement_authority', 'call_recording'] })
      .expect(201);
    expect(signed.body.agreementId).toBeTruthy();
  });
  it('Copy link (owner, 22 Dec 2026): makes a consent link and gives the text to paste, sending nothing', async () => {
    const id = await register();
    const before = await prisma.messageLog.count({ where: { subjectId: id } });
    const res = await request(server()).post('/consent/links/copy').set('Authorization', `Bearer ${callAgentToken}`).send({ jobSeekerId: id, kind: 'registration' }).expect(201);
    expect(res.body.link).toMatch(/^https:\/\/app\.laboura\.in\/p\//);
    expect(res.body.text).toContain(res.body.link);
    expect(await prisma.messageLog.count({ where: { subjectId: id } })).toBe(before);
    expect(res.body.text).toContain('registration link');
    // The payment copy has its own words, a different link, and still sends nothing.
    const pay = await request(server()).post('/consent/links/copy').set('Authorization', `Bearer ${callAgentToken}`).send({ jobSeekerId: id, kind: 'payment' }).expect(201);
    expect(pay.body.text).toContain(pay.body.link);
    expect(pay.body.text).toContain('payment link');
    expect(pay.body.text).not.toContain('registration link');
    expect(pay.body.link).not.toBe(res.body.link);
    const first = await request(server()).post('/consent/links/copy').set('Authorization', `Bearer ${callAgentToken}`).send({ jobSeekerId: id, kind: 'first_payment' }).expect(201);
    expect(first.body.text).toContain(first.body.link);
    expect(first.body.text).toContain('Rs 99');
    expect(await prisma.messageLog.count({ where: { subjectId: id } })).toBe(before);
    await request(server()).post('/consent/links/copy').set('Authorization', `Bearer ${callAgentToken}`).send({ jobSeekerId: id, kind: 'other' }).expect(400);
    await request(server()).post('/consent/links/copy').send({ jobSeekerId: id, kind: 'registration' }).expect(401);
  });

  it('owner, 22 Dec 2026: a link sent with a button shows in the person\'s chat with the sender, and gets its ticks', async () => {
    const id = await register();
    const { phone } = await prisma.jobSeeker.findUniqueOrThrow({ where: { id }, select: { phone: true } });
    const send = () => request(server()).post('/consent/links').set('Authorization', `Bearer ${callAgentToken}`).send({ jobSeekerId: id, kind: 'registration' }).expect(201);
    // No chat yet: nothing is made up.
    await send();
    expect(await prisma.whatsAppConversation.count({ where: { phone } })).toBe(0);
    const chat = await prisma.whatsAppConversation.create({ data: { phone, subjectType: 'job_seeker', subjectId: id, assignedStaffId: agentId } });
    await send();
    const lines = await prisma.whatsAppMessage.findMany({ where: { conversationId: chat.id } });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ direction: 'out', kind: 'template', templateName: 'consent_link', body: 'Registration link sent', status: 'sent', sentByStaffId: agentId });
    // Never the link itself; Meta's id is the same as the message log's, so "delivered" and "read" reach this line.
    expect(lines[0].body).not.toContain('http');
    const log = await prisma.messageLog.findFirstOrThrow({ where: { subjectId: id, channel: 'whatsapp' }, orderBy: { createdAt: 'desc' } });
    expect(lines[0].providerMessageId).toBe(log.providerMessageId);
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chat.id } })).lastMessagePreview).toBe('Registration link sent');
    // Who made the link is kept on it.
    expect((await prisma.publicLink.findFirstOrThrow({ where: { subjectId: id }, orderBy: { createdAt: 'desc' } })).createdByStaffId).toBe(agentId);
    await prisma.whatsAppConversation.delete({ where: { id: chat.id } });
  });

  it("owner, 22 Dec 2026: Copy link for a business gives the owner's link to paste, sends nothing and never uses up the sending limit", async () => {
    const business = await prisma.business.create({ data: { code: `BZ-CP-${stamp}`, name: 'Copy Link Shop', phone: `+919${Math.floor(100000000 + Math.random() * 900000000)}`, ownerName: 'Owner', leadCreatedByStaffId: agentId } });
    businessIds.push(business.id);
    const copy = () => request(server()).post(`/businesses/${business.id}/agreement-links/copy`).set('Authorization', `Bearer ${callAgentToken}`);
    for (let i = 0; i < 4; i += 1) {
      const res = await copy().expect(201);
      expect(res.body.link).toMatch(/^https:\/\/app\.laboura\.in\/p\//);
      expect(res.body.text).toContain(res.body.link);
    }
    expect(await prisma.messageLog.count({ where: { subjectId: business.id } })).toBe(0);
    await links.assertAgreementLinkAllowed(business.id);
    expect(await prisma.auditLog.count({ where: { action: 'business.link_copied', entityCode: business.id } })).toBe(4);
    await request(server()).post(`/businesses/${business.id}/agreement-links/copy`).expect(401);
  });
});
