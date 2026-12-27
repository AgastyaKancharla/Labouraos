import { ConflictException, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { PaymentService } from './payment.service';
import { TwoPartFeeService } from './two-part-fee.service';
import { renderReceiptPage } from './receipt-page';
import { summariseReceived } from '../ceo-portal/ceo-money.service';
import { giveVerifiedId } from '../../test-support/verified-id';
import { recordRefundCheck } from '../../test-support/refund-check';

/**
 * Two-part fee (owner, 22 Dec 2026): Rs 99 first (the 30 days start on the day it is received), Rs 400 later when the job is
 * finalised, sent by the agent with one button. The Rs 400 never restarts the 30 days; a refund gives back only what was paid.
 */
describe('Job seeker fee in two parts: Rs 99 now, Rs 400 later (switch two_part_fee)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let idService: IdService;
  let payments: PaymentService;
  let two: TwoPartFeeService;
  let switches: RuntimeSwitchService;
  let jobSeekers: JobSeekerService;

  const stamp = String(Date.now());
  const DAY = 24 * 60 * 60 * 1000;
  let seq = 0;
  const seekerIds: string[] = [];
  let ceoId = '';
  let financeId = '';
  let agentId = '';
  let upiBefore: { vpa?: string; name?: string };

  beforeAll(async () => {
    upiBefore = { vpa: process.env.COMPANY_UPI_VPA, name: process.env.COMPANY_UPI_PAYEE_NAME };
    process.env.COMPANY_UPI_VPA = 'laboura@test';
    process.env.COMPANY_UPI_PAYEE_NAME = 'LABOURA';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    idService = app.get(IdService);
    payments = app.get(PaymentService);
    two = app.get(TwoPartFeeService);
    switches = app.get(RuntimeSwitchService);
    jobSeekers = app.get(JobSeekerService);
    const ids: Record<string, string> = {};
    for (const role of ['ceo', 'finance', 'call_agent']) {
      const staff = await prisma.staff.create({
        data: { code: `TPF-${role.toUpperCase()}-${stamp}`, name: `TPF ${role}`, email: `tpf-${role}-${stamp}@laboura.local`, passwordHash: 'x', role, city: 'Bengaluru' },
      });
      ids[role] = staff.id;
    }
    ceoId = ids.ceo!;
    financeId = ids.finance!;
    agentId = ids.call_agent!;
  }, 60000);

  afterAll(async () => {
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'two_part_fee' } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.payment.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeekerHit.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.followUpTask.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.payoutAccount.deleteMany({ where: { ownerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: [ceoId, financeId, agentId] } } });
    await prisma.staff.deleteMany({ where: { id: { in: [ceoId, financeId, agentId] } } });
    if (upiBefore.vpa === undefined) delete process.env.COMPANY_UPI_VPA; else process.env.COMPANY_UPI_VPA = upiBefore.vpa;
    if (upiBefore.name === undefined) delete process.env.COMPANY_UPI_PAYEE_NAME; else process.env.COMPANY_UPI_PAYEE_NAME = upiBefore.name;
    await app.close();
  });

  const setSwitch = (value: 'on' | 'off') => switches.set({ id: ceoId, role: 'ceo' }, 'two_part_fee', value, 'testing the two part fee');
  const agent = () => ({ id: agentId, role: 'call_agent' });

  /** An active job seeker; `firstPaid` is what he paid up front (99, 499) and how many days ago. */
  const seeker = async (opts: { firstPaid: 99 | 499 | null; daysAgo?: number }) => {
    seq += 1;
    const paidAt = new Date(Date.now() - (opts.daysAgo ?? 5) * DAY);
    const js = await prisma.jobSeeker.create({
      data: {
        code: `JS-TPF-${stamp}-${seq}`, name: `Two Part ${seq}`, phone: `+9194${stamp.slice(-6)}${String(seq).padStart(2, '0')}`, phoneVerified: true,
        status: 'active', city: 'Bengaluru', minSalary: 1500000, maxSalary: 2500000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        ...(opts.firstPaid ? { paymentReceivedAt: paidAt, guaranteeStartsAt: paidAt } : {}),
      },
    });
    seekerIds.push(js.id);
    if (opts.firstPaid) {
      await giveVerifiedId(prisma, js.id);
      await prisma.identityVerification.updateMany({ where: { jobSeekerId: js.id }, data: { verifiedAt: paidAt } });
      const amount = opts.firstPaid === 99 ? 9900 : 49900;
      await prisma.payment.create({
        data: {
          code: await idService.generateCode('payment'), type: 'activation', amount, expectedAmountPaise: amount, status: 'succeeded',
          subjectType: 'job_seeker', subjectId: js.id, jobSeekerId: js.id, confirmedAt: paidAt, createdAt: paidAt,
        },
      });
      await recordRefundCheck(prisma, js.id, 'not_working');
    }
    return js;
  };

  const balanceRows = (id: string) => prisma.payment.findMany({ where: { jobSeekerId: id, type: 'activation_balance' } });

  describe('switch off (the default): everything as today', () => {
    it('the Rs 400 is refused, nothing is made, and the person who paid the Rs 99 keeps behaving as before', async () => {
      await setSwitch('off');
      const js = await seeker({ firstPaid: 99 });
      expect(await two.state(js.id)).toMatchObject({ on: false, balanceDue: false, reason: 'switch_off' });
      await expect(two.send(js.id, agent())).rejects.toBeInstanceOf(ConflictException);
      await expect(two.copy(js.id, agent())).rejects.toBeInstanceOf(ConflictException);
      expect(await balanceRows(js.id)).toHaveLength(0);
    });

    it('a refund with the switch off is the stored activation amount, as before (Rs 499 paid, Rs 499 back; Rs 99 paid, Rs 99 back)', async () => {
      await setSwitch('off');
      const full = await seeker({ firstPaid: 499, daysAgo: 35 });
      expect((await jobSeekers.approveRefund(full.id, {}, financeId)).amount).toBe(49900);
      const small = await seeker({ firstPaid: 99, daysAgo: 35 });
      expect((await jobSeekers.approveRefund(small.id, {}, financeId)).amount).toBe(9900);
    });
  });

  describe('switch on', () => {
    beforeAll(async () => { await setSwitch('on'); });

    it('the balance link is refused when the Rs 99 is not paid, or when he paid the full Rs 499', async () => {
      const unpaid = await seeker({ firstPaid: null });
      expect(await two.state(unpaid.id)).toMatchObject({ balanceDue: false, reason: 'first_payment_not_paid' });
      await expect(two.send(unpaid.id, agent())).rejects.toMatchObject({ response: { reason: 'first_payment_not_paid' } });
      const full = await seeker({ firstPaid: 499 });
      await expect(two.send(full.id, agent())).rejects.toMatchObject({ response: { reason: 'paid_in_full' } });
      expect(await balanceRows(unpaid.id)).toHaveLength(0);
      expect(await balanceRows(full.id)).toHaveLength(0);
    });

    it('the Rs 99 payer gets one Rs 400 request (asked twice, one row); paid twice or a repeated webhook is harmless; the 30 days never move; a receipt for Rs 400 goes once', async () => {
      const js = await seeker({ firstPaid: 99, daysAgo: 6 });
      const before = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } });
      expect(await two.state(js.id)).toMatchObject({ on: true, paidFirst: true, balanceDue: true });

      const sent = await two.send(js.id, agent());
      expect(sent).toMatchObject({ success: true, amountPaise: 40000 });
      await two.send(js.id, agent());
      const rows = await balanceRows(js.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ type: 'activation_balance', amount: 40000, expectedAmountPaise: 40000, status: 'pending', jobSeekerId: js.id });
      const requestMessage = await prisma.messageLog.findFirst({ where: { template: { in: ['payment_request', 'js_pay_balance'] }, relatedId: rows[0]!.id } });
      expect(requestMessage).not.toBeNull();

      // The copy link makes (or reuses) the same request and sends nothing more.
      const copied = await two.copy(js.id, agent());
      expect(copied.text).toContain('Rs 400');
      expect(await balanceRows(js.id)).toHaveLength(1);

      const paidAt = new Date();
      await payments.onPaymentSucceeded(rows[0]!.id, { confirmedAt: paidAt, confirmedBy: 'finance_manual' });
      const again = await payments.onPaymentSucceeded(rows[0]!.id, { confirmedAt: new Date(), confirmedBy: 'bank_feed', bankUtr: `UTR${stamp}${seq}` });
      expect(again).toMatchObject({ alreadyProcessed: true });

      const after = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } });
      // The 30 days started with the Rs 99 and stay there.
      expect(after.paymentReceivedAt?.getTime()).toBe(before.paymentReceivedAt?.getTime());
      expect(after.guaranteeStartsAt?.getTime()).toBe(before.guaranteeStartsAt?.getTime());
      expect(after.status).toBe('active');
      expect(await prisma.payment.count({ where: { jobSeekerId: js.id, type: 'activation' } })).toBe(1);
      expect(await prisma.payment.findUniqueOrThrow({ where: { id: rows[0]!.id } })).toMatchObject({ status: 'succeeded' });
      // One receipt for the Rs 400 even though it was confirmed twice.
      expect(await prisma.messageLog.count({ where: { template: 'payment_receipt', relatedId: rows[0]!.id } })).toBe(1);

      expect(await two.state(js.id)).toMatchObject({ balancePaid: true, balanceDue: false, reason: 'balance_already_paid' });
      await expect(two.send(js.id, agent())).rejects.toMatchObject({ response: { reason: 'balance_already_paid' } });
      expect(await balanceRows(js.id)).toHaveLength(1);
    });

    it('a refund after the Rs 99 alone is Rs 99; after the Rs 99 and the Rs 400 it is Rs 499 (the due list is in refund-due.spec.ts)', async () => {
      const onlyFirst = await seeker({ firstPaid: 99, daysAgo: 35 });
      const small = await jobSeekers.approveRefund(onlyFirst.id, {}, financeId);
      expect(small).toMatchObject({ type: 'refund', amount: 9900 });

      const both = await seeker({ firstPaid: 99, daysAgo: 35 });
      await two.send(both.id, agent());
      const [balance] = await balanceRows(both.id);
      await payments.onPaymentSucceeded(balance!.id, { confirmedAt: new Date(Date.now() - 2 * DAY), confirmedBy: 'finance_manual' });
      // The 30 days did not restart: still the day he paid the Rs 99.
      const js = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: both.id } });
      expect(js.guaranteeStartsAt?.getTime()).toBe(both.guaranteeStartsAt?.getTime());
      const full = await jobSeekers.approveRefund(both.id, {}, financeId);
      expect(full).toMatchObject({ type: 'refund', amount: 49900 });
      // The refund names the Rs 99 payment (one live refund per guarantee), never the balance.
      const activation = await prisma.payment.findFirstOrThrow({ where: { jobSeekerId: both.id, type: 'activation' } });
      expect(full.refundsPaymentId).toBe(activation.id);
    });

    it('the balance paid after the Rs 99 was already given back is flagged for Finance and changes nothing else', async () => {
      const js = await seeker({ firstPaid: 99, daysAgo: 35 });
      await two.send(js.id, agent());
      const [balance] = await balanceRows(js.id);
      await jobSeekers.approveRefund(js.id, {}, financeId);
      await payments.onPaymentSucceeded(balance!.id, { confirmedAt: new Date(), confirmedBy: 'finance_manual' });
      const flag = await prisma.reviewFlag.findFirst({ where: { subjectType: 'payment', subjectId: balance!.id, kind: 'payment_mismatch' } });
      expect(flag).not.toBeNull();
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } })).status).toBe('refunded');
      expect((await two.state(js.id)).balanceDue).toBe(false);
    });
  });

  describe('receipts and money in', () => {
    const receipt = (type: string, amountPaise: number) => renderReceiptPage({ paymentCode: 'PAY-00001', amountPaise, status: 'succeeded', confirmedAt: new Date(), type, firstPaymentPrices: [9900] });

    it('a Rs 99 receipt says Rs 99, the balance says Rs 400, the full registration still says Rs 499', () => {
      const first = receipt('activation', 9900);
      expect(first).toContain('first payment');
      expect(first).toContain('₹99');
      expect(first).not.toContain('₹499');
      const balance = receipt('activation_balance', 40000);
      expect(balance).toContain('balance');
      expect(balance).toContain('₹400');
      expect(balance).not.toContain('₹499');
      expect(receipt('activation', 49900)).toContain('Laboura registration · ₹499 · no GST added');
    });

    it('the Rs 400 counts as registration money in (no GST), beside the Rs 99', () => {
      const totals = summariseReceived([
        { type: 'activation', amount: 9900, placement: null },
        { type: 'activation_balance', amount: 40000, placement: null },
      ], []);
      expect(totals.activationPaise).toBe(49900);
    });
  });
});
