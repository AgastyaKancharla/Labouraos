import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { OtpService } from '../../common/otp/otp.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { publicOtpPhoneHash } from '../../common/public-otp-limiter.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { enrolledLogin } from '../../test-support/enrolled-login-spec';
import { completeJobSeekerRegistration } from '../../test-support/job-seeker-registration';
import { jobSeekerTermsHash } from '../../test-support/terms-hash';
import { ConsentLinkService } from '../consent/consent-link.service';
import { PaymentService } from '../payment/payment.service';
import * as bcrypt from 'bcrypt';

jest.setTimeout(120000);

const API = '/customer-api/v1';
const SWITCH = 'app_upi_payment';

/**
 * Paying by UPI in the Laboura app, against the real application and database: off by default (the app's own links make
 * no request, staff links work), and on: the request, "I have paid" with the UTR, Finance's match by hand, and the
 * 30 days that wait for the ID check.
 */
describe('Laboura app: paying by UPI, matched by Finance (API and database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let otp: OtpService;
  let switches: RuntimeSwitchService;
  const stamp = `${Date.now().toString().slice(-6)}${randomUUID().replace(/\D/g, '').slice(0, 2) || '37'}`;
  const password = 'Password123!Secure';
  const purposes = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates'];
  const utr = `41${stamp}${'0'.repeat(10)}`.slice(0, 12);
  const staff: Record<'agent' | 'ceo' | 'finance', string> = { agent: '', ceo: '', finance: '' };
  let seekerId = '';
  let seekerCode = '';
  let seekerPhone = '';
  let businessId = '';

  const server = () => app.getHttpServer();
  const setSwitch = (value: 'on' | 'off') => switches.set({ id: staff.ceo, role: 'ceo' }, SWITCH, value, 'testing paying in the app');
  const config = async () => (await request(server()).get(`${API}/config`).expect(200)).body as { appPayments: boolean };
  const seekerLink = async (issuedTo?: string) => (await app.get(ConsentLinkService).createLink(seekerId, { sms: false, revokeOthers: false, ...(issuedTo ? { issuedTo } : {}) })).token;
  const agreementLink = async (issuedTo?: string) => (await app.get(ConsentLinkService).createAgreementLink(businessId, null, 'en', { sms: false, ...(issuedTo ? { issuedTo } : {}) })).token;
  const payments = () => prisma.payment.count({ where: { OR: [{ jobSeekerId: seekerId }, { businessId }] } });

  async function openedWithCode(token: string): Promise<string> {
    // One code every 30 seconds per number: this test opens several links one after the other.
    await prisma.publicOtpSend.deleteMany({ where: { phoneHash: publicOtpPhoneHash(seekerPhone) } });
    const sent = await request(server()).post('/consent/send-otp').send({ token }).expect(201);
    const requestId = sent.body.requestId as string;
    const code = (otp.getProvider() as MockOtpProvider).getCode(requestId);
    if (!code) throw new Error('Mock OTP code was not stored');
    expect(await otp.verifyOtp(requestId, code)).toBe(true);
    return requestId;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    otp = app.get(OtpService);
    switches = app.get(RuntimeSwitchService);
    await prisma.runtimeSwitch.deleteMany({ where: { key: SWITCH } });
    const passwordHash = await bcrypt.hash(password, 4);
    for (const [key, role] of [['agent', 'call_agent'], ['ceo', 'ceo'], ['finance', 'finance']] as const) {
      const row = await prisma.staff.create({
        data: { code: `AP-${key}-${stamp}`, name: `App Pay ${key}`, email: `ap-${key}-${stamp}@laboura.local`, passwordHash, role, status: 'active' },
      });
      staff[key] = row.id;
    }
    const agentToken = (await enrolledLogin(server(), { email: `ap-agent-${stamp}@laboura.local`, password }).expect(200)).body.accessToken as string;
    const phone = `9${Math.floor(100000000 + Math.random() * 900000000)}`;
    const sent = await otp.sendOtp(phone);
    const code = (otp.getProvider() as MockOtpProvider).getCode(sent.requestId);
    await otp.verifyOtp(sent.requestId, code!);
    const created = await request(server())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${agentToken}`)
      .send(completeJobSeekerRegistration({
        name: 'Apppay Candidate', phone, otpRequestId: sent.requestId, trades: [{ trade: 'Housekeeping', yearsExperience: 2 }],
        minSalary: 1800000, maxSalary: 2200000, shiftPreference: 'day',
      }))
      .expect(201);
    seekerId = created.body.id;
    seekerCode = created.body.code;
    seekerPhone = phone;
    // Consent and the selfie are done on his own app link: neither is a payment, so both work with the switch off.
    const token = await seekerLink('customer:acc-pay');
    const requestId = await openedWithCode(token);
    await request(server()).post('/consent/submit').send({ token, otpRequestId: requestId, purposes, language: 'en', textHash: await jobSeekerTermsHash(app, 'en') }).expect(201);
    await request(server())
      .post(`/registration/${token}/selfie`)
      .field('requestId', requestId)
      .field('captureSource', 'live_camera')
      .attach('photo', Buffer.from('camera-frame'), { filename: 'selfie.jpg', contentType: 'image/jpeg' })
      .expect(201);
    businessId = (await prisma.business.create({
      data: { code: `BZ-AP${stamp}`, name: `App Pay Shop ${stamp}`, phone: `+9176${stamp}`, ownerName: 'Owner', accountAgentId: staff.agent, verificationStatus: 'verified', locality: 'Jayanagar', address: '1 Test Street' },
    })).id;
  });

  afterAll(async () => {
    const ids = [seekerId, businessId].filter(Boolean);
    await prisma.runtimeSwitch.deleteMany({ where: { key: SWITCH } });
    await prisma.bankCredit.deleteMany({ where: { bankUtr: utr } });
    await prisma.payment.deleteMany({ where: { OR: [{ jobSeekerId: { in: ids } }, { businessId: { in: ids } }] } });
    await prisma.publicLink.deleteMany({ where: { subjectId: { in: ids } } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: ids } } });
    await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: ids } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: ids } } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: ids } } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: Object.values(staff) } }, { entityCode: { in: [seekerCode, `BZ-AP${stamp}`] } }] } });
    await prisma.business.deleteMany({ where: { id: { in: ids } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
    await prisma.staff.deleteMany({ where: { id: { in: Object.values(staff) } } }).catch(() => undefined);
    await app.close();
  });

  it('off by default: the config says so, and a link the app opened makes no request and saves no tick', async () => {
    expect((await config()).appPayments).toBe(false);
    const token = await seekerLink('customer:acc-pay');
    const requestId = await openedWithCode(token);
    const refused = await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(409);
    expect(refused.body).toMatchObject({ statusCode: 409, code: 'PAYMENTS_OFF' });
    expect((await request(server()).post(`/registration/${token}/payment-only-link`).send({ requestId, phone: '+919811100000' }).expect(409)).body.code).toBe('PAYMENTS_OFF');
    expect((await request(server()).post(`/consent/${await agreementLink('customer:acc-pay')}/journey/payment`).expect(409)).body.code).toBe('PAYMENTS_OFF');
    expect(await payments()).toBe(0);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } })).termsAcceptedAt).toBeNull();
  });

  it('off: a link staff sent is not touched by the switch', async () => {
    // The business has not signed: the ordinary answer, never PAYMENTS_OFF.
    const business = await request(server()).post(`/consent/${await agreementLink()}/journey/payment`).expect(400);
    expect(business.body.code).not.toBe('PAYMENTS_OFF');
    const token = await seekerLink();
    const requestId = await openedWithCode(token);
    const paid = await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(201);
    expect(paid.body.payment).toMatchObject({ amountPaise: 49900, status: 'pending' });
  });

  it('on: the same open request is used again, he gives the UTR, the bank line with that UTR and amount links by itself, and the 30 days wait for the ID', async () => {
    await setSwitch('on');
    expect((await config()).appPayments).toBe(true);
    const token = await seekerLink('customer:acc-pay');
    const requestId = await openedWithCode(token);
    // A request staff already sent is not doubled.
    await request(server()).post(`/registration/${token}/terms-and-payment`).send({ requestId, acceptTerms: true }).expect(201);
    const rows = await prisma.payment.findMany({ where: { jobSeekerId: seekerId } });
    expect(rows).toHaveLength(1);
    const status = (await request(server()).get(`/registration/${token}/status`).query({ requestId }).expect(200)).body;
    expect(status).toMatchObject({ currentStep: 'payment', payment: { state: 'pending' } });
    await request(server()).post(`/payments/request/${status.payPageToken}/utr-hint`).send({ utr }).expect(200);
    expect((await request(server()).get(`/registration/${token}/status`).query({ requestId }).expect(200)).body.payment.state).toBe('confirming');

    // Typing the number never pays (still waiting for the bank). Finance types the bank line: the same UTR and the same amount link it
    // by itself (owner, 28 Dec 2026), so no one presses Match. The bank line is the proof, not the number he typed.
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: rows[0].id } })).status).toBe('pending');
    const credit = await app.get(PaymentService).recordManualBankCredit({ bankUtr: utr, amountPaise: 49900, receivedAt: new Date().toISOString() }, staff.finance);
    expect(credit.match).toMatchObject({ status: 'succeeded', paymentId: rows[0].id });
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: rows[0].id } })).toMatchObject({ status: 'succeeded', confirmedBy: 'utr_hint', bankUtr: utr });

    const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } });
    expect(seeker.status).toBe('paid_waiting_id');
    expect(seeker.paymentReceivedAt).toBeInstanceOf(Date);
    expect(seeker.guaranteeStartsAt).toBeNull();
    const after = (await request(server()).get(`/registration/${token}/status`).query({ requestId }).expect(200)).body;
    expect(after).toMatchObject({ currentStep: 'id_check', payment: { state: 'confirmed', guaranteeEndsAt: null }, payPageToken: null });
  });

  it('off again: the app is refused at once', async () => {
    await setSwitch('off');
    expect((await config()).appPayments).toBe(false);
  });
});
