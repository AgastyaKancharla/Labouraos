import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { enrolledLogin } from '../../test-support/enrolled-login-spec';
import { ConsentLinkService } from './consent-link.service';
import { JobSeekerFlowService } from '../job-seeker/job-seeker-flow.service';
import { renderReceiptPage } from '../payment/receipt-page';

jest.setTimeout(180000);

/**
 * Referral share, partner terms and vacancy confirmation links keep "Copy link" (23 Dec 2026). Every job seeker and business
 * consent or payment link lost it (owner, 28 Dec 2026): those copy routes answer 410. A reminder keeps the Rs 99 link kind.
 */
// Scope notes read by common/rbac/route-guard-coverage.spec.ts:
// POST /interviews/:id/resend-result-link/copy: scoped by assertCanResendResultLink
describe('Copy link: kept for partner and vacancy links, retired for consent and payment links', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let links: ConsentLinkService;
  let flow: JobSeekerFlowService;
  let agentToken: string;
  let financeToken: string;
  let agentId: string;

  const stamp = `${Date.now().toString().slice(-6)}${randomUUID().replace(/\D/g, '').slice(0, 2) || '42'}`;
  const password = 'Password123!Secure';
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  const referralIds: string[] = [];
  const vacancyIds: string[] = [];
  const seekerIds: string[] = [];
  const server = () => app.getHttpServer();
  const phone = () => `9${Math.floor(100000000 + Math.random() * 900000000)}`;
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const messages = (ids: string[]) => prisma.messageLog.count({ where: { subjectId: { in: ids } } });

  beforeAll(async () => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    links = app.get(ConsentLinkService);
    flow = app.get(JobSeekerFlowService);
    const passwordHash = await bcrypt.hash(password, 4);
    const agent = await prisma.staff.create({ data: { code: `CA-CL-${stamp}`, name: 'Copy Agent', email: `ca_cl_${stamp}@laboura.local`, passwordHash, role: 'call_agent' } });
    const finance = await prisma.staff.create({ data: { code: `FI-CL-${stamp}`, name: 'Copy Finance', email: `fi_cl_${stamp}@laboura.local`, passwordHash, role: 'finance' } });
    staffIds.push(agent.id, finance.id);
    agentId = agent.id;
    agentToken = (await enrolledLogin(server(), { email: agent.email, password }).expect(200)).body.accessToken;
    financeToken = (await enrolledLogin(server(), { email: finance.email, password }).expect(200)).body.accessToken;
  });

  afterAll(async () => {
    try {
      if (prisma) {
        const subjects = [...businessIds, ...referralIds, ...vacancyIds, ...seekerIds];
        await prisma.publicLink.deleteMany({ where: { subjectId: { in: subjects } } });
        await prisma.messageLog.deleteMany({ where: { subjectId: { in: subjects } } });
        await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
        await prisma.vacancy.deleteMany({ where: { id: { in: vacancyIds } } });
        await prisma.referral.deleteMany({ where: { id: { in: referralIds } } });
        await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
        await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
        await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
      }
    } finally {
      if (app) await app.close();
    }
  });

  async function business() {
    const b = await prisma.business.create({ data: { code: `BZ-CL-${stamp}-${businessIds.length}`, name: 'Copy Shop', phone: `+91${phone()}`, ownerName: 'Owner', leadCreatedByStaffId: agentId } });
    businessIds.push(b.id);
    return b;
  }

  it('Copy link is retired for every job seeker and business consent or payment link: 410 COPY_RETIRED, nothing made, nothing sent', async () => {
    const b = await business();
    const s = await prisma.jobSeeker.create({
      data: { code: `JS-CP-${stamp}`, name: 'Copy Payer', phone: `+91${phone()}`, trades: { create: { trade: 'Cook', isPrimary: true } }, status: 'consented', guaranteeFloorPaise: 1500000, minSalary: 1600000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '18:00' },
    });
    seekerIds.push(s.id);
    const before = await messages([b.id, s.id]);
    for (const url of [
      `/businesses/${b.id}/journey/copy`, `/businesses/${b.id}/agreement-links/copy`, `/businesses/${b.id}/first-hire/payment-request/copy`,
      '/consent/links/copy', `/job-seekers/${s.id}/resend-payment/copy`, `/job-seekers/${s.id}/payment-only-link/copy`, '/two-part-fee/balance-link/copy',
    ]) {
      const res = await request(server()).post(url).set(as(agentToken)).send({ jobSeekerId: s.id, kind: 'registration', phone: `+91${phone()}` });
      expect([url, res.status, res.body.code]).toEqual([url, 410, 'COPY_RETIRED']);
      // The same guards as before: Finance never sent these links, and nobody signed out gets an answer.
      await request(server()).post(url).expect(401);
    }
    // POST /payments/:id/resend/copy: retired, 410 and nothing is read (the guards still refuse with 403)
    await request(server()).post(`/payments/${b.id}/resend/copy`).set(as(agentToken)).expect(410);
    await request(server()).post(`/businesses/${b.id}/journey/copy`).set(as(financeToken)).expect(403);
    expect(await messages([b.id, s.id])).toBe(before);
    expect(await prisma.publicLink.count({ where: { subjectId: { in: [b.id, s.id] } } })).toBe(0);
    expect(await prisma.payment.count({ where: { OR: [{ jobSeekerId: s.id }, { businessId: b.id }] } })).toBe(0);
  });

  it('referral partner terms copy: the partner terms link, nothing sent, guarded like Send terms link', async () => {
    const r = await prisma.referral.create({ data: { code: `RF-CL-${stamp}`, name: 'Copy Partner', phone: `+91${phone()}`, registeredByStaffId: agentId } });
    referralIds.push(r.id);
    const before = await messages([r.id]);
    const res = await request(server()).post(`/referrals/${r.id}/terms-links/copy`).set(as(agentToken)).expect(201);
    expect(res.body.link).toMatch(/^https:\/\/app\.laboura\.in\/p\//);
    expect(res.body.text).toContain(res.body.link);
    expect(res.body.text).toContain(r.code);
    expect(await messages([r.id])).toBe(before);
    expect(await prisma.auditLog.count({ where: { action: 'referral.link_copied', entityCode: r.code } })).toBe(1);
    await request(server()).post(`/referrals/${r.id}/terms-links/copy`).set(as(financeToken)).expect(403);
    await request(server()).post(`/referrals/${r.id}/terms-links`).set(as(financeToken)).send({}).expect(403);
    await request(server()).post(`/referrals/${r.id}/terms-links/copy`).expect(401);
  });

  it('vacancy confirmation copy: the 48-hour link, nothing sent, only while awaiting confirmation, audited', async () => {
    const b = await business();
    const v = await prisma.vacancy.create({ data: { code: `VC-CL-${stamp}`, businessId: b.id, tradeSkill: 'Cook', headcount: 2, status: 'awaiting_confirmation' } });
    vacancyIds.push(v.id);
    const before = await messages([b.id]);
    const res = await request(server()).post(`/vacancies/${v.id}/confirmation-link/copy`).set(as(agentToken)).expect(201);
    expect(res.body.link).toMatch(/^https:\/\/app\.laboura\.in\/p\//);
    expect(res.body.text).toContain(res.body.link);
    expect(await messages([b.id])).toBe(before);
    expect(await prisma.auditLog.count({ where: { action: 'vacancy.link_copied', entityCode: v.code } })).toBe(1);
    // A copy is not a send: it never revokes the link already sent.
    await request(server()).post(`/vacancies/${v.id}/confirmation-link/copy`).set(as(agentToken)).expect(201);
    expect(await prisma.publicLink.count({ where: { purpose: 'vacancy_confirm', subjectId: v.id, revokedAt: null } })).toBe(2);
    await request(server()).post(`/vacancies/${v.id}/confirmation-link/copy`).set(as(financeToken)).expect(403);
    await prisma.vacancy.update({ where: { id: v.id }, data: { status: 'open' } });
    await request(server()).post(`/vacancies/${v.id}/confirmation-link/copy`).set(as(agentToken)).expect(400);
    await request(server()).post(`/vacancies/${v.id}/confirmation-link/copy`).expect(401);
  });

  it('a reminder keeps the Rs 99 link kind (it came back as the Rs 499 link with selfie and ID)', async () => {
    const s = await prisma.jobSeeker.create({
      data: { code: `JS-CL-${stamp}`, name: 'Copy Seeker', phone: `+91${phone()}`, trades: { create: { trade: 'Cook', isPrimary: true } }, status: 'consented', guaranteeFloorPaise: 1500000, minSalary: 1600000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '18:00' },
    });
    seekerIds.push(s.id);
    // No earlier link: the free registration link.
    expect(await links.latestLinkKind(s.id)).toEqual({ registrationOnly: true, firstPayment: false });
    await links.createPaymentLink(s.id, { sms: false, channel: 'whatsapp', firstPayment: true });
    expect(await links.latestLinkKind(s.id)).toEqual({ registrationOnly: false, firstPayment: true });
    // The software's own reminder link (private helper used by the progress reminders) keeps the flag.
    await (flow as unknown as { continueLink(id: string, issuedTo: string): Promise<string | null> }).continueLink(s.id, 'test_reminder');
    const latest = await prisma.publicLink.findFirstOrThrow({ where: { purpose: 'registration', subjectId: s.id }, orderBy: { createdAt: 'desc' } });
    expect(latest.metadata).toMatchObject({ issuedTo: 'test_reminder', firstPaymentPaise: 9900 });
    // The Rs 99 link says so on its opening page, and says it is a payment link.
    const token = (await prisma.publicLink.findFirstOrThrow({ where: { subjectId: s.id, purpose: 'registration' }, orderBy: { createdAt: 'asc' } }));
    expect(token.metadata).toMatchObject({ issuedTo: 'payment_link', firstPaymentPaise: 9900 });
    // A plain registration link stays free and unflagged.
    await prisma.publicLink.deleteMany({ where: { subjectId: s.id } });
    await links.createLink(s.id, { sms: false, registrationOnly: true });
    expect(await links.latestLinkKind(s.id)).toEqual({ registrationOnly: true, firstPayment: false });
  });

  it('the Rs 99 receipt names the amount really paid', () => {
    const base = { paymentCode: 'PAY-1', type: 'activation', status: 'succeeded', confirmedAt: new Date() };
    expect(renderReceiptPage({ ...base, amountPaise: 9900, firstPaymentPrices: [9900] })).toContain('Laboura registration · first payment ₹99 · no GST added');
    expect(renderReceiptPage({ ...base, amountPaise: 49900 })).toContain('Laboura registration · ₹499 · no GST added');
  });
});
