import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { bankNotLinked } from '../ceo-portal/bank-not-linked';
import { firstHireRequestAmount } from '../first-hire/first-hire.rules';
import { linkAmounts, suggestForCredit } from './credit-suggest';
import { parseArgs, run } from '../../../scripts/one-time/2026-12-28-money-fixes';

/**
 * Owner, 28 Dec 2026: whose money a bank line is, linking it in one click (CEO or Finance only, never by itself), each rupee
 * counted once, and a data script that writes nothing unless told to.
 */
describe('Finance matching and rupees counted once', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let amounts: { first: number; full: number; balance: number };
  const run4 = String(Date.now() % 100_000_000).padStart(8, '0');
  const tokens: Record<string, string> = {};
  let counter = 0;

  const server = () => app.getHttpServer();
  const as = (role: string) => ({ Authorization: `Bearer ${tokens[role]}` });
  const next = () => String((counter += 1)).padStart(4, '0');

  async function makeSeeker(name: string) {
    const n = next();
    return prisma.jobSeeker.create({
      data: { code: `FM-JS-${run4}-${n}`, name, phone: `+9171${run4.slice(-4)}${n}`, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '00:00', preferredCallWindowEnd: '23:59' },
    });
  }

  async function makeRequest(jobSeekerId: string, amountPaise: number, createdAt = new Date()) {
    const id = randomUUID();
    const code = `FM-PAY-${run4}-${next()}`;
    return prisma.payment.create({
      data: {
        id, code, type: 'activation', amount: amountPaise, expectedAmountPaise: amountPaise, status: 'pending', method: 'upi_direct',
        upiReference: `${code}-aa`, subjectType: 'job_seeker', subjectId: jobSeekerId, jobSeekerId, createdAt,
      },
    });
  }

  async function makeCredit(amountPaise: number, over: { payerName?: string; dateOnly?: boolean } = {}) {
    return prisma.bankCredit.create({
      data: {
        bankUtr: `${run4}${next()}`, amountPaise, receivedAt: new Date(), payerName: over.payerName ?? null,
        source: over.dateOnly ? 'finance_manual' : 'bank_feed', receivedDateOnly: over.dateOnly ?? false, status: 'unmatched',
      },
    });
  }

  const paymentOf = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });
  const creditOf = (id: string) => prisma.bankCredit.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    amounts = linkAmounts(await app.get(PricingService).current());
    for (const role of ['finance', 'manager', 'team_lead', 'call_agent', 'field_agent']) {
      const staff = await prisma.staff.create({
        data: { code: `FM-${role}-${run4}`, name: `FM ${role}`, email: `fm-${role}-${run4}@laboura.local`, passwordHash: 'x', role, status: 'active' },
      });
      tokens[role] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    }
  }, 120000);

  // The test database is shared by the specs that run after this one, which count money and people: leave nothing behind.
  afterAll(async () => {
    if (!prisma) return;
    const mine = { startsWith: `FM-` };
    const seekerIds = (await prisma.jobSeeker.findMany({ where: { code: { contains: run4 } }, select: { id: true } })).map((x) => x.id);
    const businessIds = (await prisma.business.findMany({ where: { code: { contains: run4 } }, select: { id: true } })).map((x) => x.id);
    const paymentIds = (await prisma.payment.findMany({ where: { OR: [{ jobSeekerId: { in: seekerIds } }, { businessId: { in: businessIds } }] }, select: { id: true } })).map((x) => x.id);
    const creditIds = (await prisma.bankCredit.findMany({ where: { bankUtr: { startsWith: run4 } }, select: { id: true } })).map((x) => x.id);
    await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: [...creditIds, ...paymentIds, ...seekerIds] } } });
    await prisma.bankCredit.deleteMany({ where: { id: { in: creditIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: [...paymentIds, ...seekerIds] } } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
    await prisma.publicLink.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    const staffIds = (await prisma.staff.findMany({ where: { code: mine, email: { endsWith: `${run4}@laboura.local` } }, select: { id: true } })).map((x) => x.id);
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('puts first the person whose link was used just before a timed credit, and never links by itself', async () => {
    const likely = await makeSeeker('Zubin Rao');
    const other = await makeSeeker('Manoj Kumar');
    const likelyRequest = await makeRequest(likely.id, amounts.full, new Date(Date.now() - 10 * 60_000));
    await makeRequest(other.id, amounts.full, new Date(Date.now() - 3 * 86_400_000));
    await prisma.publicLink.create({
      data: { tokenHash: randomUUID(), purpose: 'registration', subjectType: 'job_seeker', subjectId: likely.id, expiresAt: new Date(Date.now() + 86_400_000), metadata: { firstPaymentPaise: amounts.first } },
    });
    const credit = await makeCredit(amounts.first, { payerName: 'ZUBIN R' });
    const mine = (await suggestForCredit(prisma, credit, await app.get(PricingService).current())).filter((s) => [likely.id, other.id].includes(s.subjectId));
    expect(mine.map((s) => s.subjectId)).toEqual([likely.id, other.id]);
    expect(mine[0]).toMatchObject({ kind: 'first', differsFromRequest: true, needsReason: true });
    expect(mine[0].reasons.join(' ')).toContain('Their link asked');
    expect(mine[0].reasons.join(' ')).toContain('Same first name');

    const res = await request(server()).get(`/finance/bank-credits/${credit.id}/matches`).set(as('finance')).expect(200);
    expect(res.body.suggestions.length).toBeLessThanOrEqual(3);
    expect((await creditOf(credit.id)).status).toBe('unmatched');
    expect((await paymentOf(likelyRequest.id)).status).toBe('pending');
  });

  it('a date-only credit gives a shortlist and links nothing', async () => {
    const a = await makeSeeker('Divya Shetty');
    const b = await makeSeeker('Farhan Ali');
    const requests = [await makeRequest(a.id, amounts.first), await makeRequest(b.id, amounts.first)];
    const credit = await makeCredit(amounts.first, { dateOnly: true });
    const mine = (await suggestForCredit(prisma, credit, await app.get(PricingService).current())).filter((s) => [a.id, b.id].includes(s.subjectId));
    expect(mine).toHaveLength(2);
    expect(mine.every((s) => s.needsReason && s.reasons.includes('Used their link the same day'))).toBe(true);
    for (const r of requests) expect((await paymentOf(r.id)).status).toBe('pending');
    expect((await creditOf(credit.id)).status).toBe('unmatched');
  });

  it('only the CEO and Finance may link', async () => {
    const seeker = await makeSeeker('Guru Prasad');
    const credit = await makeCredit(amounts.first);
    for (const role of ['manager', 'team_lead', 'call_agent', 'field_agent']) {
      await request(server()).post(`/finance/bank-credits/${credit.id}/link-person`).set(as(role)).send({ jobSeekerId: seeker.id, kind: 'first', reason: 'x' }).expect(403);
    }
    expect((await creditOf(credit.id)).status).toBe('unmatched');
  });

  it('a first-part credit while the full fee is asked: the first part is paid, the other request closed, once', async () => {
    const seeker = await makeSeeker('Harish Gowda');
    const full = await makeRequest(seeker.id, amounts.full);
    const credit = await makeCredit(amounts.first);
    const body = { jobSeekerId: seeker.id, kind: 'first' };
    const refused = await request(server()).post(`/finance/bank-credits/${credit.id}/link-person`).set(as('finance')).send(body).expect(400);
    expect(refused.body.reason).toBe('reason_needed');
    // The amount always comes from the credit: the same credit is never booked as the full fee.
    await request(server()).post(`/finance/bank-credits/${credit.id}/link-person`).set(as('finance')).send({ ...body, kind: 'full', reason: 'x' }).expect(400);

    const ok = await request(server()).post(`/finance/bank-credits/${credit.id}/link-person`).set(as('finance')).send({ ...body, reason: 'They sent the screenshot' }).expect(200);
    const made = await paymentOf(ok.body.paymentId);
    expect(made).toMatchObject({ status: 'succeeded', type: 'activation', amount: amounts.first, expectedAmountPaise: amounts.first, confirmedBy: 'finance_manual' });
    expect((await paymentOf(full.id)).status).toBe('failed');
    expect((await creditOf(credit.id)).matchedPaymentId).toBe(made.id);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seeker.id } })).paymentReceivedAt).not.toBeNull();
    const audit = await prisma.auditLog.findFirst({ where: { action: 'bank_credit.linked_other_amount', entityCode: credit.bankUtr } });
    expect(audit?.reason).toBe('They sent the screenshot');

    await request(server()).post(`/finance/bank-credits/${credit.id}/link-person`).set(as('finance')).send({ ...body, reason: 'again' }).expect(409);
    expect(await prisma.payment.count({ where: { jobSeekerId: seeker.id, status: 'succeeded' } })).toBe(1);

    // After the first part, only the balance is left: another first-part credit is refused.
    const second = await makeCredit(amounts.first);
    await request(server()).post(`/finance/bank-credits/${second.id}/link-person`).set(as('finance')).send({ ...body, reason: 'x' }).expect(409);
  });

  it('a second ₹499 from a business that needs another person: linked as upfront for the next vacancy, with an invoice and one receipt', async () => {
    const policy = await app.get(PricingService).current();
    const amount = firstHireRequestAmount(policy.firstHireFeePaise, policy.gstPercent).amountPaise;
    const n = next();
    const business = await prisma.business.create({ data: { code: `FM-BZ-${run4}-${n}`, name: 'FM Two Vacancies', phone: `+9172${run4.slice(-4)}${n}`, firstHirePaidAt: new Date() } });
    const vacancy = (i: number) => prisma.vacancy.create({ data: { code: `FM-VC-${run4}-${n}-${i}`, businessId: business.id, tradeSkill: 'Helper', headcount: 1, status: 'open' } });
    await vacancy(1);
    const credit = await makeCredit(amount);
    const mine = async () => (await suggestForCredit(prisma, credit, policy)).filter((s) => s.subjectId === business.id);
    const link = (creditId: string, body: object) => request(server()).post(`/finance/bank-credits/${creditId}/link-person`).set(as('finance')).send({ businessId: business.id, kind: 'next_vacancy', reason: 'Paid for two vacancies', ...body });
    // One vacancy, and its ₹499 is paid: nothing more to pay upfront.
    expect(await mine()).toEqual([]);
    await link(credit.id, {}).expect(409);

    await vacancy(2);
    expect(await mine()).toMatchObject([{ kind: 'next_vacancy', needsReason: true }]);
    await link(credit.id, { reason: undefined }).expect(400);
    const ok = await link(credit.id, {}).expect(200);
    expect(await paymentOf(ok.body.paymentId)).toMatchObject({ type: 'first_hire_fee', laterVacancy: true, status: 'succeeded', amount, invoiceCode: expect.stringMatching(/^INV-/) });
    expect((await creditOf(credit.id)).matchedPaymentId).toBe(ok.body.paymentId);
    expect(await prisma.messageLog.count({ where: { template: 'payment_receipt', relatedId: ok.body.paymentId } })).toBe(1);
    await prisma.messageLog.deleteMany({ where: { subjectId: business.id } });
  });

  it('counts each rupee once: total = linked + paid outside (line not linked) + not linked', async () => {
    const before = await bankNotLinked(prisma);
    const n = next();
    const business = await prisma.business.create({ data: { code: `FM-BZ-${run4}-${n}`, name: 'FM Shop', phone: `+9172${run4.slice(-4)}${n}` } });
    const id = randomUUID();
    const outside = await prisma.payment.create({
      data: {
        id, code: `FM-PAY-${run4}-${next()}`, type: 'first_hire_fee', amount: 49_931, expectedAmountPaise: 49_931, status: 'succeeded', method: 'bank_transfer',
        confirmedBy: 'recorded_outside', confirmedAt: new Date(), subjectType: 'business', subjectId: business.id, businessId: business.id,
      },
    });
    const credit = await makeCredit(49_931);
    const during = await bankNotLinked(prisma);
    expect(during.probablyCountedPaise - before.probablyCountedPaise).toBe(49_931);
    expect(during.totalPaise).toBe(during.linkedPaise + during.paise);
    const all = await prisma.bankCredit.aggregate({ where: { status: { in: ['matched', 'unmatched'] } }, _sum: { amountPaise: true } });
    expect(during.totalPaise).toBe(all._sum.amountPaise);
    const list = await request(server()).get('/finance/money-in').set(as('finance')).expect(200);
    expect(list.body.rows.find((r: { id: string }) => r.id === credit.id).probablyCounted).toMatchObject({ paymentId: outside.id, paymentCode: outside.code });

    await request(server()).post(`/finance/bank-credits/${credit.id}/link-paid-outside`).set(as('finance')).send({ paymentId: outside.id }).expect(200);
    const after = await bankNotLinked(prisma);
    expect(during.paise - after.paise).toBe(49_931);
    expect(after.probablyCountedPaise).toBe(before.probablyCountedPaise);
    expect(after.totalPaise).toBe(during.totalPaise);
    // The payment stays as it was: already in Revenue, not counted again.
    expect(await paymentOf(outside.id)).toMatchObject({ status: 'succeeded', amount: 49_931 });
  });

  it('the one-time script writes nothing on a dry run', async () => {
    const snapshot = async () => ({
      payments: await prisma.payment.findMany({ select: { id: true, status: true }, orderBy: { id: 'asc' } }),
      credits: await prisma.bankCredit.findMany({ select: { id: true, status: true, matchedPaymentId: true }, orderBy: { id: 'asc' } }),
      audits: await prisma.auditLog.count(),
    });
    const before = await snapshot();
    const lines: string[] = [];
    await expect(run(prisma, parseArgs([]), (line) => lines.push(line))).resolves.toEqual({ written: 0 });
    expect(lines[0]).toContain('DRY RUN');
    expect(await snapshot()).toEqual(before);
    expect(parseArgs(['--dry-run']).apply).toBe(false);
    expect(() => parseArgs(['--apply'])).toThrow();
    expect(() => parseArgs(['--apply', '--steps', '4', '--by', 'CEO-1'])).toThrow();
    expect(() => parseArgs(['--aply'])).toThrow();
  });
});
