import { createHmac, randomUUID } from 'crypto';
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
import { payPageTokenFor } from './pay-page-token';
import { PAYER_SAYS_PAID_WINDOW_MS } from './payer-says-paid';

/**
 * 21 Dec 2026 (job seeker scenario test, problems 5 and 6).
 * 5: he paid in his UPI app and closed Laboura without typing the 12-digit reference; Home, Payments and the bot
 *    sent him back to pay. His "I have paid" tap is now saved (`POST /payments/request/:token/said-paid`) and reads
 *    as "confirming" for 24 hours. Never proof: nothing about the money changes.
 * 6: his UPI app dropped Laboura's note, so the bank line was not matched even though its UTR is the reference he
 *    typed. It is now matched when the bank's UTR equals his typed reference AND the amount is exactly the amount
 *    asked AND only his request carries that reference. A repeat of the same bank line is a no-op.
 */
describe('He says he paid: "checking", and a bank line matched by his typed UPI reference (21 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let otp: OtpService;
  let callAgentToken: string;

  const stamp = `${Date.now().toString().slice(-6)}${randomUUID().replace(/\D/g, '').slice(0, 2) || '42'}`;
  const password = 'Password123!Secure';
  const seekerIds: string[] = [];
  const staffIds: string[] = [];
  const utrs: string[] = [];
  const purposes = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates'];
  const server = () => app.getHttpServer();
  const provider = () => otp.getProvider() as MockOtpProvider;
  let utrSeq = 0;
  /** A fresh 12-digit UPI reference (bankUtr is unique). */
  const newUtr = () => {
    utrSeq += 1;
    const utr = `5${stamp}${String(utrSeq).padStart(3, '0')}`.slice(0, 12).padEnd(12, '0');
    utrs.push(utr);
    return utr;
  };

  beforeAll(async () => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    otp = app.get(OtpService);
    const passwordHash = await bcrypt.hash(password, 4);
    const agent = await prisma.staff.create({
      data: { code: `CA-PSP-${stamp}`, name: 'Says Paid Agent', email: `ca_saidpaid_${stamp}@laboura.local`, passwordHash, role: 'call_agent' },
    });
    staffIds.push(agent.id);
    callAgentToken = (await enrolledLogin(server(), { email: agent.email, password }).expect(200)).body.accessToken;
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.reviewFlag.deleteMany({ where: { subjectType: 'bank_credit', subjectId: { in: (await prisma.bankCredit.findMany({ where: { bankUtr: { in: utrs } }, select: { id: true } })).map((c) => c.id) } } });
        await prisma.bankCredit.deleteMany({ where: { bankUtr: { in: utrs } } });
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

  /** Registered, consent and selfie, terms ticked: his ₹499 request is open (QR shown). */
  async function seekerAtPayment() {
    const phone = `9${Math.floor(100000000 + Math.random() * 900000000)}`;
    const sent = await otp.sendOtp(phone);
    await otp.verifyOtp(sent.requestId, provider().getCode(sent.requestId)!);
    const created = await request(server())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({ name: 'Lokesh Reddy', phone, otpRequestId: sent.requestId, trades: [{ trade: 'Housekeeping', yearsExperience: 2 }], minSalary: 1600000, maxSalary: 1800000, shiftPreference: 'day' }))
      .expect(201);
    const id = created.body.id as string;
    seekerIds.push(id);
    const { token } = await withIssuedLinkToken(app, () => request(server()).post('/consent/links').set('Authorization', `Bearer ${callAgentToken}`).send({ jobSeekerId: id, kind: 'payment' }).expect(201));
    const requestId = await open(token);
    await request(server()).post('/consent/submit').send({ token, otpRequestId: requestId, purposes, language: 'en', textHash: await jobSeekerTermsHash(app, 'en') }).expect(201);
    await request(server()).post(`/registration/${token}/selfie`).field('requestId', requestId).field('captureSource', 'live_camera')
      .attach('photo', Buffer.from('camera-frame'), { filename: 'selfie.jpg', contentType: 'image/jpeg' }).expect(201);
    await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(201);
    const payment = await prisma.payment.findFirstOrThrow({ where: { jobSeekerId: id, status: 'pending' } });
    return { id, token, requestId, payment, payPageToken: payPageTokenFor(payment.id) };
  }

  const status = (token: string, requestId: string) => request(server()).get(`/registration/${token}/status`).query({ requestId }).expect(200);

  function bankLine(body: { bankUtr: string; amountPaise: number; remark: string }) {
    const secret = process.env.BANK_FEED_WEBHOOK_SECRET;
    if (!secret) throw new Error('BANK_FEED_WEBHOOK_SECRET is not set');
    const raw = JSON.stringify({ ...body, receivedAt: new Date().toISOString(), payerName: 'LOKESH R' });
    return request(server())
      .post('/payments/bank-feed/webhook')
      .set('Content-Type', 'application/json')
      .set('x-bank-signature', createHmac('sha256', secret).update(raw).digest('hex'))
      .send(raw);
  }

  describe('problem 5: "I have paid" is saved and reads as "checking" for 24 hours', () => {
    it('saved on his pending request; the link says confirming; nothing about the money changes', async () => {
      const s = await seekerAtPayment();
      expect((await status(s.token, s.requestId)).body.payment.state).toBe('pending');
      const saved = await request(server()).post(`/payments/request/${s.payPageToken}/said-paid`).expect(200);
      expect(saved.body).toEqual({ saved: true, status: 'pending' });
      expect((await status(s.token, s.requestId)).body).toMatchObject({ currentStep: 'payment', steps: { payment: false }, payment: { state: 'confirming' } });
      const summary = await request(server()).get(`/payments/request/${s.payPageToken}/summary`).expect(200);
      expect(summary.body.state).toBe('confirming');
      const row = await prisma.payment.findUniqueOrThrow({ where: { id: s.payment.id } });
      expect(row).toMatchObject({ status: 'pending', confirmedAt: null, payerUtrHint: null });
      expect(row.payerSaidPaidAt).toBeInstanceOf(Date);
      const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: s.id } });
      expect(seeker.paymentReceivedAt).toBeNull();
    });

    it('after 24 hours with no bank line it asks him to pay again; tapping again opens a new 24 hours', async () => {
      const s = await seekerAtPayment();
      await request(server()).post(`/payments/request/${s.payPageToken}/said-paid`).expect(200);
      await prisma.payment.update({ where: { id: s.payment.id }, data: { payerSaidPaidAt: new Date(Date.now() - PAYER_SAYS_PAID_WINDOW_MS - 60_000) } });
      expect((await status(s.token, s.requestId)).body.payment.state).toBe('pending');
      await request(server()).post(`/payments/request/${s.payPageToken}/said-paid`).expect(200);
      expect((await status(s.token, s.requestId)).body.payment.state).toBe('confirming');
    });

    it('refused for an unknown page and once the request is no longer pending', async () => {
      await request(server()).post('/payments/request/not-a-real-page-token-123456/said-paid').expect(404);
      const s = await seekerAtPayment();
      await prisma.payment.update({ where: { id: s.payment.id }, data: { status: 'failed' } });
      await request(server()).post(`/payments/request/${s.payPageToken}/said-paid`).expect(404);
    });
  });

  describe('problem 6: a bank line without the note, matched by the UTR he typed', () => {
    it('his typed reference equals the bank UTR and the amount is exact: confirmed, audited; the same line again is a no-op', async () => {
      const s = await seekerAtPayment();
      const utr = newUtr();
      await request(server()).post(`/payments/request/${s.payPageToken}/utr-hint`).send({ utr }).expect(200);
      const line = { bankUtr: utr, amountPaise: 49900, remark: `UPI/${utr}/Payment from PhonePe` };
      const first = await bankLine(line).expect(200);
      expect(first.body).toMatchObject({ received: true, status: 'succeeded', reason: 'matched_by_payer_utr', paymentId: s.payment.id });
      const paid = await prisma.payment.findUniqueOrThrow({ where: { id: s.payment.id } });
      expect(paid).toMatchObject({ status: 'succeeded', bankUtr: utr, confirmedBy: 'bank_feed' });
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: s.id } })).paymentReceivedAt).toBeInstanceOf(Date);
      const credit = await prisma.bankCredit.findUniqueOrThrow({ where: { bankUtr: utr } });
      expect(credit).toMatchObject({ status: 'matched', matchedPaymentId: s.payment.id });
      const audit = await prisma.auditLog.findMany({ where: { action: 'bank_credit.matched_by_payer_utr', entityCode: utr } });
      expect(audit).toHaveLength(1);
      expect(audit[0]!.after).toMatchObject({ paymentCode: s.payment.code, by: 'payer_utr_hint' });

      // The bank feed delivers the same line again: nothing more happens.
      const again = await bankLine(line).expect(200);
      expect(again.body).toMatchObject({ received: true, alreadyProcessed: true, bankCreditId: credit.id });
      expect(await prisma.bankCredit.count({ where: { bankUtr: utr } })).toBe(1);
      expect(await prisma.payment.count({ where: { jobSeekerId: s.id, type: { in: ['activation', 'duplicate_refund'] } } })).toBe(1);
      expect(await prisma.auditLog.count({ where: { action: 'bank_credit.matched_by_payer_utr', entityCode: utr } })).toBe(1);
    });

    it('a note naming no request (unknown reference) is matched the same way', async () => {
      const s = await seekerAtPayment();
      const utr = newUtr();
      await request(server()).post(`/payments/request/${s.payPageToken}/utr-hint`).send({ utr }).expect(200);
      const res = await bankLine({ bankUtr: utr, amountPaise: 49900, remark: 'Sent via Paytm' }).expect(200);
      expect(res.body).toMatchObject({ status: 'succeeded', reason: 'matched_by_payer_utr', paymentId: s.payment.id });
    });

    it('not matched when the amount is not exactly the amount asked', async () => {
      const s = await seekerAtPayment();
      const utr = newUtr();
      await request(server()).post(`/payments/request/${s.payPageToken}/utr-hint`).send({ utr }).expect(200);
      const res = await bankLine({ bankUtr: utr, amountPaise: 49800, remark: `UPI/${utr}/PhonePe` }).expect(200);
      expect(res.body).toMatchObject({ status: 'unmatched', reason: 'unknown_reference' });
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: s.payment.id } })).status).toBe('pending');
      expect((await prisma.bankCredit.findUniqueOrThrow({ where: { bankUtr: utr } })).status).toBe('unmatched');
    });

    it('not matched when two requests carry the same typed reference (Finance decides)', async () => {
      const a = await seekerAtPayment();
      const b = await seekerAtPayment();
      const utr = newUtr();
      await request(server()).post(`/payments/request/${a.payPageToken}/utr-hint`).send({ utr }).expect(200);
      await request(server()).post(`/payments/request/${b.payPageToken}/utr-hint`).send({ utr }).expect(200);
      const res = await bankLine({ bankUtr: utr, amountPaise: 49900, remark: `UPI/${utr}/GPay` }).expect(200);
      expect(res.body.status).toBe('unmatched');
      expect(await prisma.payment.count({ where: { id: { in: [a.payment.id, b.payment.id] }, status: 'pending' } })).toBe(2);
    });

    it('a note with his payment reference still matches by the note, as before', async () => {
      const s = await seekerAtPayment();
      const utr = newUtr();
      const res = await bankLine({ bankUtr: utr, amountPaise: 49900, remark: `UPI/${s.payment.upiReference}/Laboura` }).expect(200);
      expect(res.body).toMatchObject({ status: 'succeeded', paymentId: s.payment.id });
      expect(res.body.reason).toBeUndefined();
    });
  });
});
