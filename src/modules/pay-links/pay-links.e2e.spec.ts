import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { enrolledLogin } from '../../test-support/enrolled-login-spec';
import { PaymentService } from '../payment/payment.service';
import { PricingService } from '../pricing/pricing.service';
import { TEMPLATE_FALLBACKS, whatsappTemplateFor } from '../message/template-approval';

jest.setTimeout(180000);

/** Owner, 28 Dec 2026: one button per link; the Rs 99 and Rs 499 requests side by side; links to the person's own numbers only. */
describe('Pay links: one button per link', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let payments: PaymentService;
  let agentToken: string;
  let managerToken: string;
  let financeToken: string;

  const stamp = `${Date.now().toString().slice(-6)}${randomUUID().replace(/\D/g, '').slice(0, 2) || '42'}`;
  const password = 'Password123!Secure';
  const server = () => app.getHttpServer();
  const phone = () => `9${Math.floor(100000000 + Math.random() * 900000000)}`;
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  let seq = 0;

  beforeAll(async () => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    process.env.COMPANY_UPI_VPA = process.env.COMPANY_UPI_VPA || 'laboura@test';
    process.env.COMPANY_UPI_PAYEE_NAME = process.env.COMPANY_UPI_PAYEE_NAME || 'LABOURA';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    payments = app.get(PaymentService);
    const passwordHash = await bcrypt.hash(password, 4);
    const login = async (role: 'call_agent' | 'manager' | 'finance') => {
      const staff = await prisma.staff.create({ data: { code: `${role.slice(0, 2).toUpperCase()}-PL-${stamp}`, name: `Pay links ${role}`, email: `pl_${role}_${stamp}@laboura.local`, passwordHash, role } });
      return (await enrolledLogin(server(), { email: staff.email, password }).expect(200)).body.accessToken as string;
    };
    agentToken = await login('call_agent');
    managerToken = await login('manager');
    financeToken = await login('finance');
  });

  afterAll(async () => { if (app) await app.close(); });

  async function seeker() {
    seq += 1;
    return prisma.jobSeeker.create({
      data: { code: `JS-PL-${stamp}-${seq}`, name: 'Lakshmi Devi', phone: `+91${phone()}`, trades: { create: { trade: 'Cook', isPrimary: true } }, status: 'consented', guaranteeFloorPaise: 1500000, minSalary: 1600000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '18:00' },
    });
  }
  const buttons = async (id: string, token = agentToken) => (await request(server()).get(`/job-seekers/${id}/pay-links`).set(as(token)).expect(200)).body;
  const open = (jobSeekerId: string) => prisma.payment.findMany({ where: { jobSeekerId, type: 'activation', status: 'pending' }, orderBy: { expectedAmountPaise: 'asc' } });

  it('a new job seeker: consent, Rs 99 and Rs 499 show; the balance does not; only saved numbers are offered', async () => {
    const s = await seeker();
    const body = await buttons(s.id);
    expect(body.consent).toMatchObject({ show: true, canSend: true });
    expect(body.first).toMatchObject({ show: true, canSend: true, amountPaise: 9900 });
    expect(body.full).toMatchObject({ show: true, canSend: true, amountPaise: 49900 });
    expect(body.balance.show).toBe(false);
    expect(body.otherPayer).toMatchObject({ show: true, canSend: false, reason: 'no_open_request' });
    expect(body.first.toNumbers).toEqual([{ key: 'main', label: 'Main number', last4: s.phone.slice(-4) }]);
  });

  it('a Manager sees the buttons and no amount; Finance gets nothing', async () => {
    const s = await seeker();
    const body = await buttons(s.id, managerToken);
    expect(JSON.stringify(body)).not.toContain('amountPaise');
    await request(server()).get(`/job-seekers/${s.id}/pay-links`).set(as(financeToken)).expect(403);
  });

  it('a link goes only to a saved number', async () => {
    const s = await seeker();
    const refused = await request(server()).post('/consent/links').set(as(agentToken)).send({ jobSeekerId: s.id, kind: 'first_payment', phone: phone() }).expect(400);
    expect(refused.body.code).toBe('SAVE_NUMBER_FIRST');
    await request(server()).post('/consent/links').set(as(agentToken)).send({ jobSeekerId: s.id, kind: 'first_payment', to: 'nobody' }).expect(400);
    expect(await prisma.publicLink.count({ where: { subjectId: s.id } })).toBe(0);
    await request(server()).post('/consent/links').set(as(agentToken)).send({ jobSeekerId: s.id, kind: 'full_payment', to: 'main' }).expect(201);
  });

  it('the Rs 99 and Rs 499 requests stay open together; paying one closes the other; a repeat changes nothing; then neither is offered again', async () => {
    const s = await seeker();
    await request(server()).post(`/job-seekers/${s.id}/resend-payment`).set(as(agentToken)).send({ kind: 'first_payment' }).expect(201);
    await request(server()).post(`/job-seekers/${s.id}/resend-payment`).set(as(agentToken)).send({ kind: 'full_payment' }).expect(201);
    // Without a kind, only a field agent's resend means the full fee.
    await request(server()).post(`/job-seekers/${s.id}/resend-payment`).set(as(agentToken)).send({}).expect(400);
    expect((await open(s.id)).map((p) => p.expectedAmountPaise)).toEqual([9900, 49900]);

    const [first, full] = await open(s.id);
    await payments.onPaymentSucceeded(first!.id, { confirmedAt: new Date(), confirmedBy: 'finance_manual' });
    await payments.onPaymentSucceeded(first!.id, { confirmedAt: new Date(), confirmedBy: 'finance_manual' });
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: full!.id } })).status).toBe('failed');
    expect(await prisma.statusHistory.count({ where: { subjectId: full!.id, reason: 'closed_other_paid' } })).toBe(1);

    const after = await buttons(s.id);
    expect(after.first.show).toBe(false);
    expect(after.full.show).toBe(false);
    expect(after.otherPayer.show).toBe(false);
  });

  it('changing the first payment in Settings changes the Rs 99 button and the balance', async () => {
    const s = await seeker();
    const policy = await app.get(PricingService).current();
    await prisma.pricingPolicy.update({ where: { id: policy.id }, data: { firstPaymentPaise: 14900 } });
    try {
      const body = await buttons(s.id);
      expect(body.first.amountPaise).toBe(14900);
      expect(body.balance.amountPaise).toBe(49900 - 14900);
    } finally {
      await prisma.pricingPolicy.update({ where: { id: policy.id }, data: { firstPaymentPaise: policy.firstPaymentPaise } });
    }
  });

  it('a business: the agreement button, no first hire before it is signed', async () => {
    const b = await prisma.business.create({ data: { code: `BZ-PL-${stamp}`, name: 'Pay Shop', phone: `+91${phone()}`, ownerName: 'Owner' } });
    const body = (await request(server()).get(`/businesses/${b.id}/pay-links`).set(as(agentToken)).expect(200)).body;
    expect(body.agreement).toMatchObject({ show: true, canSend: true });
    expect(body.firstHire.show).toBe(false);
    expect(body.atSelection).toEqual([]);
    expect(body.guaranteeUpgrade).toBeNull();
  });

  it('a new message template goes only once Meta approved it', () => {
    const before = process.env.WHATSAPP_APPROVED_TEMPLATES;
    try {
      process.env.WHATSAPP_APPROVED_TEMPLATES = 'js_pay_first';
      expect(whatsappTemplateFor('js_pay_first')).toBe('js_pay_first');
      for (const name of ['js_pay_full', 'js_pay_balance', 'biz_pay_link']) expect(whatsappTemplateFor(name)).toBe(TEMPLATE_FALLBACKS[name]);
    } finally {
      if (before === undefined) delete process.env.WHATSAPP_APPROVED_TEMPLATES;
      else process.env.WHATSAPP_APPROVED_TEMPLATES = before;
    }
  });

  it('28 Dec 2026: each button says Sent, Opened and the last step; a copy is not "sent"; an open pay page is seen', async () => {
    const s = await seeker();
    expect((await buttons(s.id)).progress.consent).toEqual({ sentAt: null, openedAt: null, lastSeenAt: null, done: false, here: false });
    await request(server()).post('/consent/links/copy').set(as(agentToken)).send({ jobSeekerId: s.id, kind: 'registration' }).expect(201);
    expect((await buttons(s.id)).progress.consent.sentAt).toBeNull();
    await request(server()).post('/consent/links').set(as(agentToken)).send({ jobSeekerId: s.id, kind: 'registration', to: 'main' }).expect(201);
    expect((await buttons(s.id)).progress.consent).toMatchObject({ sentAt: expect.any(String), openedAt: null, here: false });
    await prisma.publicLink.updateMany({ where: { subjectId: s.id, purpose: 'registration' }, data: { openedAt: new Date() } });
    expect((await buttons(s.id)).progress.consent).toMatchObject({ openedAt: expect.any(String), done: false, here: true });

    // Opened long ago: the tick stays, the half dot goes.
    const old = new Date(Date.now() - 10 * 60_000);
    await prisma.publicLink.updateMany({ where: { subjectId: s.id, purpose: 'registration' }, data: { openedAt: old, lastSeenAt: old } });
    expect((await buttons(s.id)).progress.consent).toMatchObject({ openedAt: expect.any(String), lastSeenAt: expect.any(String), here: false });

    await request(server()).post(`/job-seekers/${s.id}/resend-payment`).set(as(agentToken)).send({ kind: 'first_payment' }).expect(201);
    const [first] = await open(s.id);
    expect((await buttons(s.id)).progress.first).toMatchObject({ sentAt: expect.any(String), openedAt: null });
    const { payPageTokenFor } = await import('../payment/pay-page-token');
    await request(server()).get(`/payments/request/${payPageTokenFor(first.id)}/summary`).expect(200);
    await request(server()).get(`/payments/request/${payPageTokenFor(first.id)}/summary`).expect(200);
    expect(await prisma.auditLog.count({ where: { action: 'payment.page_opened', entityCode: first.code } })).toBe(1);
    expect((await buttons(s.id)).progress.first).toMatchObject({ openedAt: expect.any(String), done: false });
  });
});
