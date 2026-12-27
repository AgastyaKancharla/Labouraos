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
 * 23 Dec 2026: "Copy link" beside every send-link button. Each copy route gives the same link a send would make, sends
 * nothing (no message row), is guarded like its send route and writes an audit row. A reminder keeps the Rs 99 link kind.
 */
// Scope notes read by common/rbac/route-guard-coverage.spec.ts:
// POST /payments/:id/resend/copy: an agent who does not hold the account is refused (403)
// POST /interviews/:id/resend-result-link/copy: scoped by assertCanResendResultLink
// POST /field-work/businesses/:ref/agreement-link/copy: scoped by ownBusiness
describe('Copy link beside every send button (owner, 23 Dec 2026)', () => {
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

  it('business journey copy: the owner link, nothing sent, same guard as the resend, audited', async () => {
    const b = await business();
    await links.createAgreementLink(b.id, agentId, 'en', { sms: false, onboardingOnly: true });
    const before = await messages([b.id]);
    const res = await request(server()).post(`/businesses/${b.id}/journey/copy`).set(as(agentToken)).expect(201);
    expect(res.body.link).toMatch(/^https:\/\/app\.laboura\.in\/p\//);
    expect(res.body.text).toContain(res.body.link);
    expect(await messages([b.id])).toBe(before);
    // The copy keeps the kind of the owner's latest link, like the resend.
    const latest = await prisma.publicLink.findFirstOrThrow({ where: { purpose: 'business_agreement', subjectId: b.id }, orderBy: { createdAt: 'desc' } });
    expect(latest.metadata).toMatchObject({ onboardingOnly: true });
    expect(await prisma.auditLog.count({ where: { action: 'business.link_copied', entityCode: b.id } })).toBe(1);
    // Guarded like "Resend link": Finance never; nobody signed out.
    await request(server()).post(`/businesses/${b.id}/journey/copy`).set(as(financeToken)).expect(403);
    await request(server()).post(`/businesses/${b.id}/journey/resend`).set(as(financeToken)).send({}).expect(403);
    await request(server()).post(`/businesses/${b.id}/journey/copy`).expect(401);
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

  it('payment copy routes: finance and placement resend, the job seeker resend and the payment-only link send nothing', async () => {
    const b = await business();
    const code = `PY-CL-${stamp}`;
    process.env.COMPANY_UPI_VPA = process.env.COMPANY_UPI_VPA || 'laboura@test';
    process.env.COMPANY_UPI_PAYEE_NAME = process.env.COMPANY_UPI_PAYEE_NAME || 'LABOURA';
    const pay = await prisma.payment.create({
      data: { code, type: 'first_hire_fee', amount: 49900, expectedAmountPaise: 49900, status: 'pending', method: 'upi_direct', upiReference: `${code}-abcd1234`, subjectType: 'business', subjectId: b.id, businessId: b.id },
    });
    const before = await messages([b.id]);
    // Finance: same guard as POST /payments/:id/resend (Finance, call and field agents of the account).
    const res = await request(server()).post(`/payments/${pay.id}/resend/copy`).set(as(financeToken)).expect(201);
    expect(res.body.link).toMatch(/^https:\/\/app\.laboura\.in\/p\//);
    expect(res.body.text).toContain(res.body.link);
    expect(await messages([b.id])).toBe(before);
    expect(await prisma.auditLog.count({ where: { action: 'payment.link_copied', entityCode: code } })).toBe(1);
    // The call agent who holds the account may copy it; once he does not, he is refused, as for the resend.
    await request(server()).post(`/payments/${pay.id}/resend/copy`).set(as(agentToken)).expect(201);
    await prisma.business.update({ where: { id: b.id }, data: { leadCreatedByStaffId: null } });
    await request(server()).post(`/payments/${pay.id}/resend/copy`).set(as(agentToken)).expect(403);
    await request(server()).post(`/payments/${pay.id}/resend`).set(as(agentToken)).send({}).expect(403);
    await request(server()).post(`/payments/${pay.id}/resend/copy`).expect(401);
    await prisma.payment.deleteMany({ where: { id: pay.id } });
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

  it('job seeker payment copies: the resend and the payment-only link send nothing and are audited', async () => {
    process.env.COMPANY_UPI_VPA = process.env.COMPANY_UPI_VPA || 'laboura@test';
    process.env.COMPANY_UPI_PAYEE_NAME = process.env.COMPANY_UPI_PAYEE_NAME || 'LABOURA';
    const s = await prisma.jobSeeker.create({
      data: { code: `JS-CP-${stamp}`, name: 'Copy Payer', phone: `+91${phone()}`, trades: { create: { trade: 'Cook', isPrimary: true } }, status: 'consented', guaranteeFloorPaise: 1500000, minSalary: 1600000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '18:00' },
    });
    seekerIds.push(s.id);
    const before = await messages([s.id]);
    const resend = await request(server()).post(`/job-seekers/${s.id}/resend-payment/copy`).set(as(agentToken)).send({ kind: 'full_payment' }).expect(201);
    expect(resend.body.link).toMatch(/^https:\/\/app\.laboura\.in\/p\//);
    expect(resend.body.text).toContain(resend.body.link);
    // Owner, 28 Dec 2026: the copy is for this record only; a number that is not saved on it is refused.
    const unsaved = await request(server()).post(`/job-seekers/${s.id}/payment-only-link/copy`).set(as(agentToken)).send({ phone: `+91${phone()}` }).expect(400);
    expect(unsaved.body.code).toBe('SAVE_NUMBER_FIRST');
    const payer = `+91${phone()}`;
    await prisma.extraContactNumber.create({ data: { subjectType: 'job_seeker', subjectId: s.id, name: 'Payer', relation: 'family', phone: payer, createdByStaffId: agentId } });
    const other = await request(server()).post(`/job-seekers/${s.id}/payment-only-link/copy`).set(as(agentToken)).send({ phone: payer }).expect(201);
    expect(other.body.link).toMatch(/^https:\/\/app\.laboura\.in\/p\//);
    expect(other.body.text).toContain(other.body.link);
    expect(await messages([s.id])).toBe(before);
    expect(await prisma.auditLog.count({ where: { action: 'job_seeker.link_copied', entityCode: s.code } })).toBe(2);
    await request(server()).post(`/job-seekers/${s.id}/resend-payment/copy`).set(as(financeToken)).expect(403);
    await request(server()).post(`/job-seekers/${s.id}/payment-only-link/copy`).send({ phone: '9800000000' }).expect(401);
    await prisma.payment.deleteMany({ where: { jobSeekerId: s.id } });
  });

  it('every copy shows on the timeline as "Link copied by <name>", and a typed number is refused', async () => {
    const b = await business();
    await request(server()).post(`/businesses/${b.id}/journey/copy`).set(as(agentToken)).expect(201);
    const page = await request(server()).get(`/person-timeline/businesses/${b.id}`).query({ filter: 'links' }).set(as(agentToken)).expect(200);
    const copied = page.body.events.filter((e: { copied?: boolean }) => e.copied);
    expect(copied).toHaveLength(1);
    expect(copied[0]).toMatchObject({ kind: 'link', label: 'Link', staffName: expect.any(String) });
    const typed = await request(server()).post('/consent/links/copy').set(as(agentToken)).send({ jobSeekerId: seekerIds[0], kind: 'registration', phone: `+91${phone()}` });
    expect([typed.status, typed.body.code]).toEqual([400, 'SAVE_NUMBER_FIRST']);
  });

  it('the Rs 99 receipt names the amount really paid', () => {
    const base = { paymentCode: 'PAY-1', type: 'activation', status: 'succeeded', confirmedAt: new Date() };
    expect(renderReceiptPage({ ...base, amountPaise: 9900, firstPaymentPrices: [9900] })).toContain('Laboura registration · first payment ₹99 · no GST added');
    expect(renderReceiptPage({ ...base, amountPaise: 49900 })).toContain('Laboura registration · ₹499 · no GST added');
  });
});
