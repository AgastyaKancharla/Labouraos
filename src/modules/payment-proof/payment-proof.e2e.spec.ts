import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { payPageTokenFor, payPageTokenHash } from '../payment/pay-page-token';
import { WhatsAppInboxService } from '../whatsapp-inbox/whatsapp-inbox.service';

/**
 * Payment proof and the automatic link by UTR (owner, 27 Dec 2026, money build 1), against a real database.
 *
 * The AU bank line carries only a 12-digit UTR, never a payer or a note. So what a customer or an agent says about a payment
 * (the UTR) is saved as a HINT, and the software links a bank credit to a payment by itself only when the UTR and the amount are
 * the same, in either order. A screenshot or a typed number never marks anyone paid.
 */
describe('payment proof and the automatic link by UTR (money build 1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = String(Date.now());
  const six = stamp.slice(-6);
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const paymentIds: string[] = [];
  const creditUtrs: string[] = [];
  const phones: string[] = [];
  const people: Record<string, { id: string; token: string }> = {};
  let n = 0;
  /** A 12-digit UTR unique to this run. */
  const utr = (k: number) => `8${six}${String(k).padStart(5, '0')}`;
  const phone = () => {
    const p = `+9172${six}${String((n += 1)).padStart(2, '0')}`;
    phones.push(p);
    return p;
  };
  const server = () => app.getHttpServer();
  const as = (who: string) => ({ Authorization: `Bearer ${people[who].token}` });

  async function mkStaff(key: string, role: string, extra: Record<string, unknown> = {}) {
    const staff = await prisma.staff.create({
      data: { code: `PP-${key}-${six}`, name: `Proof ${key}`, email: `pp_${key}_${six}@laboura.local`, role, passwordHash: 'hash', status: 'active', ...extra },
    });
    staffIds.push(staff.id);
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '15m' }) };
    return staff;
  }

  async function mkSeeker(key: string, owner: string, extra: Record<string, unknown> = {}) {
    const row = await prisma.jobSeeker.create({
      data: {
        code: `JS-PP-${six}-${key}`, name: `Proof Seeker ${key}`, phone: phone(), status: 'lead', city: 'Bengaluru', phoneVerified: true,
        minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: owner, ...extra,
      },
    });
    seekerIds.push(row.id);
    return row;
  }

  async function mkBusiness(key: string, owner: string) {
    const row = await prisma.business.create({ data: { code: `BZ-PP-${six}-${key}`, name: `Proof Shop ${key}`, phone: phone(), ownerName: 'Owner', accountAgentId: owner, verificationStatus: 'verified' } });
    businessIds.push(row.id);
    return row;
  }

  async function mkPayment(key: string, who: { seekerId?: string; businessId?: string }, amount: number, extra: Record<string, unknown> = {}) {
    const code = `PAY-9${six}${key}`;
    const row = await prisma.payment.create({
      data: {
        code, type: who.businessId ? 'first_hire_fee' : 'activation', status: 'pending', amount, expectedAmountPaise: amount, method: 'upi_direct',
        upiReference: `${code}-abcd1234`,
        subjectType: who.businessId ? 'business' : 'job_seeker', subjectId: (who.businessId ?? who.seekerId)!,
        jobSeekerId: who.seekerId ?? null, businessId: who.businessId ?? null, createdAt: new Date(Date.now() - 20 * 60_000),
        ...extra,
      },
    });
    paymentIds.push(row.id);
    return row;
  }

  /** Finance types a bank credit in from the statement (a plain UPI line: a UTR, an amount, and no note). */
  function addCredit(bankUtr: string, amountPaise: number, extra: Record<string, unknown> = {}) {
    creditUtrs.push(bankUtr);
    return request(server()).post('/payments/bank-credits').set(as('finance')).send({ bankUtr, amountPaise, receivedAt: new Date().toISOString(), payerName: 'LABOURA', ...extra });
  }

  const proofs = (seekerId: string) => prisma.paymentProof.findMany({ where: { subjectType: 'job_seeker', subjectId: seekerId }, orderBy: { createdAt: 'asc' } });
  const saveProof = (who: string, seekerId: string, body: Record<string, unknown>) => request(server()).post(`/job-seekers/${seekerId}/payment-proofs`).set(as(who)).send(body);

  let caA: { id: string };
  let caB: { id: string };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const ceo = await mkStaff('ceo', 'ceo');
    await mkStaff('finance', 'finance');
    const mgr = await mkStaff('mgr', 'manager', { reportsToId: ceo.id });
    const mgrB = await mkStaff('mgrB', 'manager', { reportsToId: ceo.id, city: 'Mysuru' });
    const tlA = await mkStaff('tlA', 'team_lead', { reportsToId: mgr.id });
    const tlB = await mkStaff('tlB', 'team_lead', { reportsToId: mgrB.id, city: 'Mysuru' });
    caA = await mkStaff('caA', 'call_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
    caB = await mkStaff('caB', 'call_agent', { teamLeadId: tlB.id, reportsToId: tlB.id, city: 'Mysuru' });
    await mkStaff('faA', 'field_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
  }, 120000);

  afterAll(async () => {
    try {
      if (prisma) {
        const subjects = [...seekerIds, ...businessIds];
        const credits = await prisma.bankCredit.findMany({ where: { bankUtr: { in: creditUtrs } }, select: { id: true } });
        await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: [...subjects, ...paymentIds, ...credits.map((c) => c.id), ...creditUtrs] } } });
        await prisma.paymentProof.deleteMany({ where: { subjectId: { in: subjects } } });
        await prisma.bankCredit.updateMany({ where: { bankUtr: { in: creditUtrs } }, data: { matchedPaymentId: null } });
        await prisma.statusHistory.deleteMany({ where: { subjectId: { in: [...subjects, ...paymentIds] } } });
        await prisma.bankCredit.deleteMany({ where: { bankUtr: { in: creditUtrs } } });
        await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { contains: six } }, { entityCode: { in: creditUtrs } }] } });
        await prisma.messageLog.deleteMany({ where: { subjectId: { in: subjects } } });
        await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
        const conversations = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
        await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: conversations.map((c) => c.id) } } });
        await prisma.whatsAppConversation.deleteMany({ where: { id: { in: conversations.map((c) => c.id) } } });
        await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
        await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
        await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
        await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { teamLeadId: null, reportsToId: null } });
        await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
      }
    } finally {
      if (app) await app.close();
    }
  });

  describe('UTR first, then the bank credit', () => {
    it('an agent saves the UTR as a hint (the payment stays waiting); the credit arriving later links it by itself', async () => {
      const seeker = await mkSeeker('a1', caA.id);
      const payment = await mkPayment('1', { seekerId: seeker.id }, 9900);
      const U = utr(1);

      const saved = await saveProof('caA', seeker.id, { utr: U, payerNameShown: 'RAVI K', amountPaise: 9900 }).expect(201);
      expect(saved.body.proof).toMatchObject({ status: 'hint', utr: U, utrLast4: U.slice(-4), amountPaise: 9900, source: 'agent_form' });
      expect(saved.body.message).toMatch(/Waiting for the bank/);
      expect(saved.body.alreadySaved).toBe(false);
      // Nothing is paid by a typed number.
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'pending', confirmedBy: null, bankUtr: null });

      const credit = await addCredit(U, 9900).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'succeeded', paymentId: payment.id });
      const paid = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
      expect(paid).toMatchObject({ status: 'succeeded', confirmedBy: 'utr_hint', confirmedByStaffId: null, bankUtr: U });
      expect(await prisma.bankCredit.findUniqueOrThrow({ where: { bankUtr: U } })).toMatchObject({ status: 'matched', matchedPaymentId: payment.id });
      const [proof] = await proofs(seeker.id);
      expect(proof).toMatchObject({ status: 'linked', linkedBankCreditId: credit.body.id });
      // The audit log keeps the last 4 digits only, and nobody is recorded as the confirmer.
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'payment.confirmed_by_utr', entityCode: payment.code } });
      expect(audit.actorId).toBe('system');
      expect(JSON.stringify(audit.after)).toContain(U.slice(-4));
      expect(JSON.stringify(audit.after)).not.toContain(U);
      const saveAudit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'payment_proof.saved', actorId: caA.id, entityCode: seeker.code } });
      expect(JSON.stringify(saveAudit.after)).not.toContain(U);
    });

    it('a credit that comes in with a statement upload links the same way', async () => {
      const seeker = await mkSeeker('a0', caA.id);
      const payment = await mkPayment('0', { seekerId: seeker.id }, 9900);
      const U = utr(26);
      creditUtrs.push(U);
      await saveProof('caA', seeker.id, { utr: U }).expect(201);
      const today = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' });
      const csv = ['Txn Date,Description,Chq/Ref No,Withdrawal Amt,Deposit Amt,Balance', `${today},"UPI/CR/${U}/LABOURA/AUBL/1234567890/Paid via PhonePe",${U},,99.00,1000.00`].join('\n');
      const res = await request(server()).post('/payments/bank-credits/statement/import').set(as('finance')).send({ csv }).expect(200);
      expect(res.body).toMatchObject({ added: 1, matched: 1, failed: 0 });
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'succeeded', confirmedBy: 'utr_hint' });
    });

    it('a business: the CEO saves the UTR on its page and the credit links its ₹499', async () => {
      const business = await mkBusiness('b1', caA.id);
      const payment = await mkPayment('B', { businessId: business.id }, 49900);
      const U = utr(2);
      const saved = await request(server()).post(`/businesses/${business.id}/payment-proofs`).set(as('ceo')).send({ utr: U, payerNameShown: 'SHOP OWNER' }).expect(201);
      expect(saved.body.proof).toMatchObject({ status: 'hint', utr: U });
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'pending' });
      const credit = await addCredit(U, 49900).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'succeeded', paymentId: payment.id });
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'succeeded', confirmedBy: 'utr_hint' });
      const list = await request(server()).get(`/businesses/${business.id}/payment-proofs`).set(as('finance')).expect(200);
      expect(list.body.proofs).toHaveLength(1);
      expect(list.body.proofs[0]).toMatchObject({ status: 'linked', utr: U });
    });
  });

  describe('bank credit first, then the UTR', () => {
    it('the credit is in the books and unlinked; the UTR typed afterwards links it at once and the agent sees "Found in the bank"', async () => {
      const seeker = await mkSeeker('a2', caA.id);
      const payment = await mkPayment('2', { seekerId: seeker.id }, 9900);
      const U = utr(3);
      const credit = await addCredit(U, 9900).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'unmatched' });
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'pending' });

      const saved = await saveProof('caA', seeker.id, { utr: U }).expect(201);
      expect(saved.body.proof.status).toBe('linked');
      expect(saved.body.message).toBe('Found in the bank. Paid.');
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'succeeded', confirmedBy: 'utr_hint', bankUtr: U });
      expect(await prisma.bankCredit.findUniqueOrThrow({ where: { bankUtr: U } })).toMatchObject({ status: 'matched', matchedPaymentId: payment.id });
      // The same number saved again changes nothing and says so.
      const again = await saveProof('caA', seeker.id, { utr: U }).expect(201);
      expect(again.body).toMatchObject({ alreadySaved: true });
      expect(again.body.proof.status).toBe('linked');
      expect(await proofs(seeker.id)).toHaveLength(1);
    });
  });

  describe('what is never linked by itself', () => {
    it('the wrong amount: a ₹99 credit against a ₹499 request stays unlinked and Finance gets a flag (nothing is invented)', async () => {
      const seeker = await mkSeeker('a3', caA.id);
      const payment = await mkPayment('3', { seekerId: seeker.id }, 49900);
      const U = utr(4);
      await saveProof('caA', seeker.id, { utr: U }).expect(201);
      const credit = await addCredit(U, 9900).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'unmatched' });
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'pending', confirmedBy: null });
      expect(await prisma.bankCredit.findUniqueOrThrow({ where: { bankUtr: U } })).toMatchObject({ status: 'unmatched', matchedPaymentId: null });
      const flag = await prisma.reviewFlag.findFirstOrThrow({ where: { kind: 'payment_mismatch', status: 'open', subjectType: 'payment', subjectId: payment.id } });
      expect(flag.details).toMatchObject({ reason: 'amount_mismatch', by: 'utr', expectedAmountPaise: 49900, receivedAmountPaise: 9900 });
      expect((await proofs(seeker.id))[0]).toMatchObject({ status: 'conflict', conflictReason: 'utr_amount_differs' });
    });

    it('an amount typed from the screenshot that differs from the bank line is not linked either', async () => {
      const seeker = await mkSeeker('a4', caA.id);
      const payment = await mkPayment('4', { seekerId: seeker.id }, 9900);
      const U = utr(5);
      await addCredit(U, 9900).expect(201);
      const saved = await saveProof('caA', seeker.id, { utr: U, amountPaise: 49900 }).expect(201);
      expect(saved.body.proof.status).toBe('conflict');
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'pending' });
      expect(await prisma.bankCredit.findUniqueOrThrow({ where: { bankUtr: U } })).toMatchObject({ status: 'unmatched' });
    });

    it('the same UTR on two people is a conflict: both proofs are marked, Finance gets one flag, and the bank credit is linked to neither', async () => {
      const first = await mkSeeker('a5', caA.id);
      const second = await mkSeeker('a6', caA.id);
      const p1 = await mkPayment('5', { seekerId: first.id }, 9900);
      const p2 = await mkPayment('6', { seekerId: second.id }, 9900);
      const U = utr(6);
      expect((await saveProof('caA', first.id, { utr: U }).expect(201)).body.proof.status).toBe('hint');
      const clash = await saveProof('caA', second.id, { utr: U }).expect(201);
      expect(clash.body.proof.status).toBe('conflict');
      expect(clash.body.message).toMatch(/Finance/);
      expect((await proofs(first.id))[0]).toMatchObject({ status: 'conflict', conflictReason: 'utr_two_people' });
      expect((await proofs(second.id))[0]).toMatchObject({ status: 'conflict', conflictReason: 'utr_two_people' });
      expect(await prisma.reviewFlag.count({ where: { kind: 'payment_mismatch', status: 'open', subjectType: 'payment_proof', subjectId: U } })).toBe(1);

      const credit = await addCredit(U, 9900).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'unmatched', reason: expect.any(String) });
      for (const p of [p1, p2]) expect(await prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ status: 'pending' });
      expect(await prisma.bankCredit.findUniqueOrThrow({ where: { bankUtr: U } })).toMatchObject({ status: 'unmatched', matchedPaymentId: null });
      const flag = await prisma.reviewFlag.findFirstOrThrow({ where: { kind: 'payment_mismatch', status: 'open', subjectType: 'bank_credit', subjectId: credit.body.id } });
      expect(flag.details).toMatchObject({ reason: 'utr_two_people' });
    });

    it('when Finance decides a conflict by hand, the proof of the person Finance linked becomes linked and the other stays a conflict', async () => {
      const first = await mkSeeker('f1', caA.id);
      const second = await mkSeeker('f2', caA.id);
      const p1 = await mkPayment('H1', { seekerId: first.id }, 9900);
      await mkPayment('H2', { seekerId: second.id }, 9900);
      const U = utr(25);
      await saveProof('caA', first.id, { utr: U }).expect(201);
      await saveProof('caA', second.id, { utr: U }).expect(201);
      const credit = await addCredit(U, 9900).expect(201);
      expect(credit.body.match.status).toBe('unmatched');
      await request(server()).post(`/payments/${p1.id}/confirm`).set(as('finance')).send({ bankCreditId: credit.body.id }).expect(201);
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: p1.id } })).toMatchObject({ status: 'succeeded', confirmedBy: 'finance_manual' });
      expect((await proofs(first.id))[0]).toMatchObject({ status: 'linked', linkedBankCreditId: credit.body.id });
      expect((await proofs(second.id))[0].status).toBe('conflict');
    });

    it('a UTR that is already used cannot be used again: on another person it is a conflict, a second bank credit with it is refused', async () => {
      const seeker = await mkSeeker('a7', caA.id);
      const other = await mkSeeker('a8', caA.id);
      const payment = await mkPayment('7', { seekerId: seeker.id }, 9900);
      await mkPayment('8', { seekerId: other.id }, 9900);
      const U = utr(7);
      await saveProof('caA', seeker.id, { utr: U }).expect(201);
      await addCredit(U, 9900).expect(201);
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('succeeded');

      const used = await saveProof('caA', other.id, { utr: U }).expect(201);
      expect(used.body.proof).toMatchObject({ status: 'conflict' });
      expect((await proofs(other.id))[0]).toMatchObject({ status: 'conflict', conflictReason: 'utr_already_used' });
      expect((await prisma.payment.findFirstOrThrow({ where: { jobSeekerId: other.id } })).status).toBe('pending');
      // The same UTR cannot be typed in as a second bank credit.
      expect((await addCredit(U, 9900)).status).toBe(409);
    });

    it('only the last 4 digits (a screenshot read in part) and a number in a picture are never proof: the credit and the payment wait', async () => {
      const seeker = await mkSeeker('a9', caA.id);
      const payment = await mkPayment('9', { seekerId: seeker.id }, 9900);
      const U = utr(8);
      await addCredit(U, 9900).expect(201);
      const saved = await saveProof('caA', seeker.id, { utrLast4: U.slice(-4), amountPaise: 9900, payerNameShown: 'RAVI K' }).expect(201);
      expect(saved.body.proof).toMatchObject({ status: 'hint', utr: null, utrLast4: U.slice(-4) });
      expect(saved.body.message).toMatch(/last 4 digits/);
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'pending', confirmedBy: null });
      expect(await prisma.bankCredit.findUniqueOrThrow({ where: { bankUtr: U } })).toMatchObject({ status: 'unmatched' });
    });

    it('more than one open request of the same amount is not guessed: Finance gets a flag', async () => {
      const seeker = await mkSeeker('b1', caA.id);
      const one = await mkPayment('C1', { seekerId: seeker.id }, 9900);
      const two = await mkPayment('C2', { seekerId: seeker.id }, 9900, { type: 'activation_balance' });
      const U = utr(9);
      await saveProof('caA', seeker.id, { utr: U }).expect(201);
      const credit = await addCredit(U, 9900).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'unmatched' });
      for (const p of [one, two]) expect((await prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('pending');
      const flag = await prisma.reviewFlag.findFirstOrThrow({ where: { kind: 'payment_mismatch', status: 'open', subjectType: 'bank_credit', subjectId: credit.body.id } });
      expect(flag.details).toMatchObject({ reason: 'utr_more_than_one_request' });
    });

    it('a person with no open request is not linked and Finance is told (the number is in the bank, nothing is waiting for it)', async () => {
      const seeker = await mkSeeker('b2', caA.id);
      const U = utr(10);
      await saveProof('caA', seeker.id, { utr: U }).expect(201);
      const credit = await addCredit(U, 9900).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'unmatched' });
      const flag = await prisma.reviewFlag.findFirstOrThrow({ where: { kind: 'payment_mismatch', status: 'open', subjectType: 'bank_credit', subjectId: credit.body.id } });
      expect(flag.details).toMatchObject({ reason: 'utr_no_open_request' });
      expect((await proofs(seeker.id))[0].status).toBe('hint');
    });
  });

  describe('who may do what', () => {
    it('an agent cannot mark a payment paid or type a bank credit; only the CEO and Finance can', async () => {
      const seeker = await mkSeeker('c1', caA.id);
      const payment = await mkPayment('D1', { seekerId: seeker.id }, 9900);
      const U = utr(11);
      await request(server()).post(`/payments/${payment.id}/confirm`).set(as('caA')).send({ bankCreditId: 'x' }).expect(403);
      await request(server()).post('/payments/bank-credits').set(as('caA')).send({ bankUtr: U, amountPaise: 9900, receivedAt: new Date().toISOString() }).expect(403);
      await request(server()).post('/payments/bank-credits').set(as('tlA')).send({ bankUtr: U, amountPaise: 9900, receivedAt: new Date().toISOString() }).expect(403);
      // Saving a proof, even with an amount and a time, leaves the payment waiting.
      await saveProof('caA', seeker.id, { utr: U, amountPaise: 9900, paidAtShown: new Date().toISOString(), payerNameShown: 'RAVI K' }).expect(201);
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'pending', confirmedBy: null, confirmedAt: null });
    });

    it('call agent, Team Lead (own team), CEO and Finance may save and read a proof; Manager, a field agent and a stranger may not', async () => {
      const seeker = await mkSeeker('c2', caA.id);
      const body = { utrLast4: '1234' };
      for (const who of ['caA', 'tlA', 'ceo', 'finance']) {
        await saveProof(who, seeker.id, body).expect(201);
        await request(server()).get(`/job-seekers/${seeker.id}/payment-proofs`).set(as(who)).expect(200);
      }
      for (const who of ['mgr', 'faA']) {
        await saveProof(who, seeker.id, body).expect(403);
        await request(server()).get(`/job-seekers/${seeker.id}/payment-proofs`).set(as(who)).expect(403);
      }
      await request(server()).post(`/job-seekers/${seeker.id}/payment-proofs`).send(body).expect(401);
      await request(server()).get(`/job-seekers/${seeker.id}/payment-proofs`).expect(401);
    });

    it('a Team Lead reaches only their own team\'s people', async () => {
      const mine = await mkSeeker('c3', caA.id);
      const theirs = await mkSeeker('c4', caB.id);
      await saveProof('tlA', mine.id, { utrLast4: '1111' }).expect(201);
      const refused = await saveProof('tlA', theirs.id, { utrLast4: '1111' });
      expect([403, 404]).toContain(refused.status);
      const read = await request(server()).get(`/job-seekers/${theirs.id}/payment-proofs`).set(as('tlA'));
      expect([403, 404]).toContain(read.status);
      expect(await proofs(theirs.id)).toHaveLength(0);
    });

    it('refuses bad input in plain words and an unknown person with 404', async () => {
      const seeker = await mkSeeker('c5', caA.id);
      expect((await saveProof('caA', seeker.id, { utr: '12345' }).expect(400)).body.message).toMatch(/12 digits/);
      await saveProof('caA', seeker.id, {}).expect(400);
      await saveProof('caA', seeker.id, { utr: utr(12), amountPaise: -1 }).expect(400);
      await saveProof('caA', '00000000-0000-4000-8000-000000000000', { utrLast4: '1234' }).expect(404);
      expect(await proofs(seeker.id)).toHaveLength(0);
    });

    it('a picture can be attached only from this person\'s own chat', async () => {
      const seeker = await mkSeeker('c6', caA.id);
      const stranger = await mkSeeker('c7', caA.id);
      const conversation = await prisma.whatsAppConversation.create({ data: { phone: stranger.phone, subjectType: 'job_seeker', subjectId: stranger.id, status: 'open' } });
      const message = await prisma.whatsAppMessage.create({ data: { conversationId: conversation.id, direction: 'in', kind: 'other', body: '📷 Photo', mediaType: 'image', mediaId: 'm1', status: 'received', providerMessageId: `wamid.PP.${stamp}.pic` } });
      await saveProof('caA', seeker.id, { utrLast4: '4321', mediaMessageId: message.id }).expect(400);
      const ok = await saveProof('caA', stranger.id, { utrLast4: '4321', mediaMessageId: message.id }).expect(201);
      expect(ok.body.proof.status).toBe('hint');
      expect((await proofs(stranger.id))[0].mediaMessageId).toBe(message.id);
    });
  });

  describe('the number a person types', () => {
    const inbound = (from: string, body: string, k: string) =>
      app.get(WhatsAppInboxService).receive({
        messages: [{ providerMessageId: `wamid.PP.${stamp}.${k}`, phone: from, waId: from.replace('+', ''), profileName: null, receivedAt: new Date(), kind: 'text', body }],
        statuses: [],
      });

    it('on the pay page: the old field keeps working and the number joins the proofs, then links by itself', async () => {
      const seeker = await mkSeeker('d1', caA.id);
      const payment = await mkPayment('E1', { seekerId: seeker.id }, 9900);
      const token = payPageTokenFor(payment.id);
      await prisma.payment.update({ where: { id: payment.id }, data: { pageTokenHash: payPageTokenHash(token) } });
      const U = utr(13);
      await request(server()).post(`/payments/request/${token}/utr-hint`).send({ utr: U }).expect(200);
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).payerUtrHint).toBe(U);
      expect((await proofs(seeker.id))[0]).toMatchObject({ utr: U, source: 'pay_page', status: 'hint', capturedByStaffId: null });
      const credit = await addCredit(U, 9900).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'succeeded', paymentId: payment.id });
      expect((await proofs(seeker.id))[0].status).toBe('linked');
    });

    it('the old payerUtrHint alone (a number typed before this build) still links when the credit arrives', async () => {
      const seeker = await mkSeeker('d2', caA.id);
      const U = utr(14);
      const payment = await mkPayment('E2', { seekerId: seeker.id }, 9900, { payerUtrHint: U });
      const credit = await addCredit(U, 9900).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'succeeded', paymentId: payment.id });
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'succeeded', confirmedBy: 'utr_hint' });
    });

    it('in WhatsApp: 12 digits typed while a payment waits are saved as a hint for the chat\'s person (source chat_text), never as paid', async () => {
      const seeker = await mkSeeker('d3', caA.id);
      const payment = await mkPayment('F1', { seekerId: seeker.id }, 9900);
      const U = utr(15);
      await inbound(seeker.phone, `paid sir, UPI ref ${U}`, 'd3');
      const rows = await proofs(seeker.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ utr: U, source: 'chat_text', status: 'hint', capturedByStaffId: null });
      expect(rows[0].mediaMessageId).toEqual(expect.any(String));
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'pending' });
      const credit = await addCredit(U, 9900).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'succeeded', paymentId: payment.id });
    });

    it('in WhatsApp: nothing is saved without a waiting payment, for a message about an ID card, for a phone number, or for two numbers', async () => {
      const noRequest = await mkSeeker('d4', caA.id);
      await inbound(noRequest.phone, `ref ${utr(16)}`, 'd4');
      expect(await proofs(noRequest.id)).toHaveLength(0);

      const waiting = await mkSeeker('d5', caA.id);
      await mkPayment('F2', { seekerId: waiting.id }, 9900);
      await inbound(waiting.phone, `my aadhaar number ${utr(17)}`, 'd5a');
      await inbound(waiting.phone, 'call me 919876543210', 'd5b');
      await inbound(waiting.phone, `${utr(18)} and ${utr(19)}`, 'd5c');
      await inbound(waiting.phone, 'paid 99 rupees', 'd5d');
      expect(await proofs(waiting.id)).toHaveLength(0);
    });

    it('in WhatsApp: a number that belongs to a job seeker and a business is not guessed', async () => {
      const shared = phone();
      const seeker = await mkSeeker('d6', caA.id, { phone: shared });
      const business = await prisma.business.create({ data: { code: `BZ-PP-${six}-d6`, name: 'Shared Number Shop', phone: shared, ownerName: 'Owner', accountAgentId: caA.id, verificationStatus: 'verified' } });
      businessIds.push(business.id);
      await mkPayment('F3', { seekerId: seeker.id }, 9900);
      await inbound(shared, `ref ${utr(20)}`, 'd6');
      expect(await proofs(seeker.id)).toHaveLength(0);
      expect(await prisma.paymentProof.count({ where: { subjectId: business.id } })).toBe(0);
    });
  });

  describe('the payment code in the bank note (a whole word)', () => {
    it('links when the note carries the payment code (the merchant UPI link never carries the full reference), and not when the code is only part of a longer word', async () => {
      const seeker = await mkSeeker('e1', caA.id);
      const payment = await mkPayment('71', { seekerId: seeker.id }, 9900);
      const longer = await addCredit(utr(21), 9900, { remark: `UPI/${payment.code}9/PhonePe` }).expect(201);
      expect(longer.body.match).toMatchObject({ status: 'unmatched' });
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('pending');
      const whole = await addCredit(utr(22), 9900, { remark: `Paid via PhonePe ${payment.code}` }).expect(201);
      expect(whole.body.match).toMatchObject({ status: 'succeeded', paymentId: payment.id });
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'succeeded', confirmedBy: 'finance_manual' });
    });

    it('still links by the full reference with its random suffix, as before', async () => {
      const seeker = await mkSeeker('e2', caA.id);
      const payment = await mkPayment('72', { seekerId: seeker.id }, 9900);
      const credit = await addCredit(utr(23), 9900, { remark: `UPI ${payment.upiReference} thanks` }).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'succeeded', paymentId: payment.id });
    });

    it('a code with the wrong amount is not linked (the amount must be exactly equal)', async () => {
      const seeker = await mkSeeker('e3', caA.id);
      const payment = await mkPayment('73', { seekerId: seeker.id }, 49900);
      const credit = await addCredit(utr(24), 9900, { remark: `Paid ${payment.code}` }).expect(201);
      expect(credit.body.match).toMatchObject({ status: 'unmatched', reason: 'amount_mismatch' });
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('pending');
    });
  });
});
