import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { PlacementService } from '../placement/placement.service';
import { PaymentService } from '../payment/payment.service';
import { PricingService } from '../pricing/pricing.service';
import { enrolledLogin } from '../../test-support/enrolled-login-spec';
import { FIRST_HIRE_NO_GUARANTEE_MESSAGE } from './first-hire.rules';
import { FirstHireService } from './first-hire.service';
import { unusedLaterAdvances } from './later-vacancy';
import { RECEIVED_PAYMENT_SELECT, summariseReceived } from '../ceo-portal/ceo-money.service';
import { MoneyUnderGuaranteeService } from '../growth/money-under-guarantee.service';
import { businessCandidateAccess } from '../business/business-candidate-access';

/**
 * A business's first hire (owner, 1 Dec 2026): on agreement 1.3 the business pays ₹499 right after
 * signing; the first person on the ₹499 plan is confirmed at once with no guarantee (claims refused),
 * and can take the guarantee while still in the job; the 15% plan owes the fee less the ₹499; every
 * later hire is the usual fee; the ₹499 is refunded after 15 days with no one selected.
 */
// These tests are for the earlier rules (the business is checked). The rule with no check: no-business-check*.spec.ts.
process.env.BUSINESS_CHECK_REQUIRED = 'on';

describe('First hire: ₹499 or 15% (owner, 1 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ids: IdService;
  let placements: PlacementService;
  let payments: PaymentService;
  let policyFee: number;

  const stamp = Date.now();
  const password = 'Password123!Secure';
  const tag = `FH${String(stamp).slice(-6)}`;
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  const seekerIds: string[] = [];

  let fieldId: string;
  let fieldToken: string;
  let otherFieldToken: string;
  let financeToken: string;
  let callToken: string;
  let ceoId: string;

  const AGREED_SALARY = 2_000_000; // ₹20,000 a month
  const FEE_PERCENT = 15;

  async function staff(role: string, label: string) {
    const row = await prisma.staff.create({
      data: {
        code: `${label}-${tag}`,
        name: `${label} ${tag}`,
        email: `${label.toLowerCase()}_${tag}@laboura.local`,
        passwordHash: await bcrypt.hash(password, 10),
        role,
        city: 'Bengaluru',
      },
    });
    staffIds.push(row.id);
    return row;
  }

  async function businessOnV13(label: string, plan: 'starter' | 'guarantee' | 'full_at_selection', paidAt: Date | null) {
    const business = await prisma.business.create({
      data: {
        code: `BZ-${tag}-${label}`,
        name: `First Hire ${label}`,
        locality: `Area-${tag}`,
        accountAgentId: fieldId,
        city: 'Bengaluru',
        phone: `91${String(stamp).slice(-7)}${businessIds.length}`,
        phoneVerified: true,
        verificationStatus: 'verified',
        firstHireRequired: true,
        firstHirePlan: plan,
        firstHirePaidAt: paidAt,
      },
    });
    businessIds.push(business.id);
    await prisma.businessAgreement.create({
      data: {
        businessId: business.id,
        version: '1.3',
        termsHash: `terms-${tag}-${label}`,
        noBypassMonths: 12,
        noBypassPenaltyPercent: 15,
        feePercent: FEE_PERCENT,
        gstPercent: 0,
        signedName: 'Owner',
        signedPhone: '******0000',
        otpRequestId: `otp-${tag}-${label}`,
        signedAt: new Date(),
        documentStoragePath: `agreements/${tag}-${label}.html`,
      },
    });
    const vacancy = await prisma.vacancy.create({
      data: { code: `VC-${tag}-${label}`, businessId: business.id, tradeSkill: 'Electrician', salaryMinPaise: AGREED_SALARY, headcount: 3, status: 'open' },
    });
    return { business, vacancy };
  }

  async function selected(vacancyId: string, businessId: string, label: string, result: 'selected' | 'not_selected' = 'selected', at = new Date()) {
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-${tag}-${label}`,
        name: `Candidate ${label}`,
        phone: `93${String(stamp).slice(-7)}${seekerIds.length}`,
        trades: { create: { trade: 'Electrician', isPrimary: true } },
        minSalary: 1_800_000,
        maxSalary: 2_400_000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '18:00',
        status: 'active',
      },
    });
    seekerIds.push(seeker.id);
    const slot = await prisma.vacancyInterviewSlot.create({
      data: { vacancyId, startsAt: new Date(at.getTime() - 3 * 60 * 60 * 1000), endsAt: new Date(at.getTime() - 2 * 60 * 60 * 1000), capacity: 5 },
    });
    const interview = await prisma.interview.create({
      data: {
        code: await ids.generateCode('interview'),
        vacancyId,
        businessId,
        jobSeekerId: seeker.id,
        vacancyInterviewSlotId: slot.id,
        slotStartsAt: slot.startsAt,
        slotEndsAt: slot.endsAt,
        proposedByStaffId: fieldId,
        suitabilitySnapshot: { trade: { passed: true } },
        status: 'completed',
        offerSentAt: at,
        replyDueAt: at,
        resultDueAt: at,
        result,
        resultOtpRequestId: `otp-result-${tag}-${label}`,
        resultRecordedAt: at,
        selectedSalaryPaise: result === 'selected' ? AGREED_SALARY : null,
        selectedJoiningDate: result === 'selected' ? new Date(at.getTime() + 24 * 60 * 60 * 1000) : null,
      },
    });
    return interview;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    ids = app.get(IdService);
    placements = app.get(PlacementService);
    payments = app.get(PaymentService);
    policyFee = (await app.get(PricingService).current()).firstHireFeePaise;

    const field = await staff('field_agent', 'FA');
    const otherField = await staff('field_agent', 'FB');
    const finance = await staff('finance', 'FI');
    const ceo = await staff('ceo', 'CEO');
    const call = await staff('call_agent', 'CA');
    fieldId = field.id;
    ceoId = ceo.id;
    const server = app.getHttpServer();
    const login = async (email: string | null) => (await enrolledLogin(server, { email, password })).body.accessToken as string;
    fieldToken = await login(field.email);
    otherFieldToken = await login(otherField.email);
    financeToken = await login(finance.email);
    callToken = await login(call.email);
  });

  afterAll(async () => {
    const placementRows = await prisma.placement.findMany({ where: { businessId: { in: businessIds } }, select: { id: true } });
    const placementIds = placementRows.map((p) => p.id);
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: [...placementIds, ...seekerIds] } } });
    await prisma.payment.deleteMany({ where: { OR: [{ businessId: { in: businessIds } }, { placementId: { in: placementIds } }] } });
    await prisma.placement.deleteMany({ where: { id: { in: placementIds } } });
    await prisma.interview.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { vacancy: { businessId: { in: businessIds } } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.businessAgreement.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await app.close();
  });

  it('₹499 plan: pay after signing, first person confirmed at once with no guarantee; guarantee added later; second hire is the usual 15%', async () => {
    const { business, vacancy } = await businessOnV13('S', 'starter', null);
    const server = app.getHttpServer();

    const before = await request(server).get(`/businesses/${business.id}/first-hire`).set('Authorization', `Bearer ${fieldToken}`).expect(200);
    expect(before.body).toMatchObject({ required: true, plan: 'starter', paid: false, planLocked: false, firstHireFeePaise: policyFee });

    // The ₹499 request, with a QR for the agent's phone.
    // 23 Dec 2026: Copy link gives the same request and link, sends nothing, is guarded like the send and is audited.
    const msgs = () => prisma.messageLog.count({ where: { subjectType: 'business', subjectId: business.id } });
    const m0 = await msgs();
    const copied = await request(server).post(`/businesses/${business.id}/first-hire/payment-request/copy`).set('Authorization', `Bearer ${fieldToken}`).expect(201);
    expect(copied.body.link).toContain('/p/');
    expect(copied.body.text).toContain(copied.body.link);
    expect(copied.body.amountPaise).toBe(policyFee);
    expect(await msgs()).toBe(m0);
    expect(await prisma.auditLog.count({ where: { action: 'business.link_copied', entityCode: business.code } })).toBe(1);
    await request(server).post(`/businesses/${business.id}/first-hire/payment-request/copy`).set('Authorization', `Bearer ${otherFieldToken}`).expect(403);
    await request(server).post(`/businesses/${business.id}/first-hire/payment-request/copy`).set('Authorization', `Bearer ${financeToken}`).expect(403);
    const asked = await request(server).post(`/businesses/${business.id}/first-hire/payment-request`).set('Authorization', `Bearer ${fieldToken}`).send({}).expect(201);
    expect(asked.body).toMatchObject({ amountPaise: policyFee });
    expect(asked.body.qrSvg).toContain('<svg');
    const firstHirePayment = await prisma.payment.findFirstOrThrow({ where: { businessId: business.id, type: 'first_hire_fee' } });
    expect(firstHirePayment).toMatchObject({ status: 'pending', expectedAmountPaise: policyFee });

    // The bank confirms it (twice: a repeat is a no-op).
    await payments.onPaymentSucceeded(firstHirePayment.id, { confirmedAt: new Date(), confirmedBy: 'finance_manual' });
    await payments.onPaymentSucceeded(firstHirePayment.id, { confirmedAt: new Date(), confirmedBy: 'finance_manual' });
    expect((await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).firstHirePaidAt).not.toBeNull();
    // Owner, 4 Dec 2026: the ₹499 is its own invoice in the month paid (one, though confirmed twice).
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: firstHirePayment.id } })).invoiceCode).toMatch(/^INV-/);
    // Item 24 (3 Dec 2026): one receipt for the ₹499, even though the bank confirmed it twice.
    expect(await prisma.messageLog.count({ where: { template: 'payment_receipt', subjectType: 'business', subjectId: business.id, relatedId: firstHirePayment.id } })).toBe(1);
    await request(server).post(`/businesses/${business.id}/first-hire/payment-request`).set('Authorization', `Bearer ${fieldToken}`).send({}).expect(409);

    // First selection: the ₹499 covers it, confirmed through the usual fee-paid path.
    const first = await selected(vacancy.id, business.id, 'S1');
    const placement = await placements.createAwaitingPaymentFromInterview(first.id, new Date());
    const stored = await prisma.placement.findUniqueOrThrow({ where: { id: placement.id } });
    expect(stored).toMatchObject({ firstHirePlan: 'starter', placementFee: policyFee, gstAmount: 0, firstHireCreditPaise: policyFee, status: 'confirmed' });
    expect(stored.paidAt).not.toBeNull();
    const covered = await prisma.payment.findFirstOrThrow({ where: { placementId: placement.id, type: 'placement_fee' } });
    expect(covered).toMatchObject({ amount: 0, status: 'succeeded', confirmedBy: 'first_hire_credit' });
    // The ₹499 invoice covers it: no second invoice for the same ₹499 on the placement.
    expect((await prisma.placement.findUniqueOrThrow({ where: { id: placement.id } })).invoiceCode).toBeNull();

    // No replacement on the ₹499 plan.
    await prisma.placement.update({ where: { id: placement.id }, data: { status: 'active', joinedDate: new Date() } });
    await expect(placements.reportClaim(placement.id, { workerLeftOn: new Date().toISOString().slice(0, 10), reason: 'resigned', callRecordId: 'none' }, fieldId))
      .rejects.toThrow(FIRST_HIRE_NO_GUARANTEE_MESSAGE);

    // The plan is fixed once the first person is selected.
    await request(server).post(`/businesses/${business.id}/first-hire/plan`).set('Authorization', `Bearer ${fieldToken}`).send({ plan: 'guarantee' }).expect(409);

    // Adding the guarantee while the worker is still there: 15% of ₹20,000 = ₹3,000, less the ₹499.
    const status = await request(server).get(`/businesses/${business.id}/first-hire`).set('Authorization', `Bearer ${fieldToken}`).expect(200);
    expect(status.body.firstPlacement).toMatchObject({ plan: 'starter', canUpgrade: true, upgradeDuePaise: 300_000 - policyFee });
    const copiedUp = await request(server).post(`/placements/${placement.id}/guarantee-upgrade/copy`).set('Authorization', `Bearer ${fieldToken}`).expect(201);
    expect(copiedUp.body.link).toContain('/p/');
    expect(copiedUp.body.amountPaise).toBe(300_000 - policyFee);
    await request(server).post(`/placements/${placement.id}/guarantee-upgrade/copy`).set('Authorization', `Bearer ${otherFieldToken}`).expect(403);
    expect(await prisma.auditLog.count({ where: { action: 'placement.link_copied', entityCode: placement.code } })).toBe(1);
    await request(server).post(`/placements/${placement.id}/guarantee-upgrade`).set('Authorization', `Bearer ${fieldToken}`).send({}).expect(201);
    const upgrade = await prisma.payment.findFirstOrThrow({ where: { placementId: placement.id, type: 'guarantee_upgrade' } });
    expect(upgrade).toMatchObject({ status: 'pending', expectedAmountPaise: 300_000 - policyFee });
    await payments.onPaymentSucceeded(upgrade.id, { confirmedAt: new Date(), confirmedBy: 'finance_manual' });
    expect(await prisma.placement.findUniqueOrThrow({ where: { id: placement.id } })).toMatchObject({ firstHirePlan: 'guarantee', placementFee: 300_000, gstAmount: 0 });
    // The guarantee is its own invoice, dated in the month paid; no placement invoice is rewritten.
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: upgrade.id } })).toMatchObject({ invoiceFeePaise: 300_000 - policyFee, invoiceGstPaise: 0, invoiceCode: expect.stringMatching(/^INV-/) });
    expect((await prisma.placement.findUniqueOrThrow({ where: { id: placement.id } })).invoiceCode).toBeNull();
    expect((await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).firstHirePlan).toBe('guarantee');

    // Second hire: the usual 15%, waiting for payment.
    const second = await selected(vacancy.id, business.id, 'S2');
    const next = await placements.createAwaitingPaymentFromInterview(second.id, new Date());
    expect(next).toMatchObject({ status: 'awaiting_payment', firstHirePlan: null, placementFee: 300_000, gstAmount: 0, firstHireCreditPaise: 0 });
    expect(next.payment).toMatchObject({ status: 'pending', amount: 300_000 });
  });

  // Owner, 31 Dec 2026: the first vacancy is ₹499; from the second it is 15%, with ₹499 of it upfront.
  it('later vacancy: its upfront ₹499 comes off that hire\'s 15%, once, and a cancelled hire gives it back', async () => {
    const { business, vacancy } = await businessOnV13('NV', 'starter', new Date());
    const fee = (data: { laterVacancy?: boolean }, at: Date) => ids.generateCode('payment').then((code) => prisma.payment.create({
      data: {
        code, type: 'first_hire_fee', amount: policyFee, expectedAmountPaise: policyFee, status: 'succeeded', method: 'upi_direct', confirmedBy: 'finance_manual', confirmedAt: at,
        subjectType: 'business', subjectId: business.id, businessId: business.id, laterVacancy: data.laterVacancy ?? false,
      },
    }));
    await fee({}, new Date(Date.now() - 2000));
    const advance = await fee({ laterVacancy: true }, new Date());

    // The first hire still uses the first ₹499 only.
    const first = await placements.createAwaitingPaymentFromInterview((await selected(vacancy.id, business.id, 'NV1')).id, new Date());
    expect(await prisma.placement.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({ firstHirePlan: 'starter', placementFee: policyFee, firstHireCreditPaise: policyFee, status: 'confirmed' });

    // The second owes ₹3,000 less the ₹499 paid upfront, and has the usual guarantee (no first-hire plan).
    const second = await placements.createAwaitingPaymentFromInterview((await selected(vacancy.id, business.id, 'NV2')).id, new Date());
    expect(second).toMatchObject({ status: 'awaiting_payment', firstHirePlan: null, placementFee: 300_000, firstHireCreditPaise: policyFee });
    expect(second.payment).toMatchObject({ amount: 300_000 - policyFee });

    // Used once: the third owes the whole fee. When the second is cancelled, its ₹499 is free again.
    expect(await unusedLaterAdvances(prisma, business.id)).toEqual([]);
    const third = await placements.createAwaitingPaymentFromInterview((await selected(vacancy.id, business.id, 'NV3')).id, new Date());
    expect(third).toMatchObject({ firstHirePlan: null, firstHireCreditPaise: 0 });
    await prisma.placement.update({ where: { id: second.id }, data: { status: 'cancelled' } });
    expect(await unusedLaterAdvances(prisma, business.id)).toEqual([{ id: advance.id, amount: policyFee }]);
    await prisma.placement.update({ where: { id: second.id }, data: { status: 'awaiting_payment' } });

    // Paid: the invoice says the rest only, and the money received counts every rupee once.
    await payments.onPaymentSucceeded(second.payment!.id, { confirmedAt: new Date(), confirmedBy: 'finance_manual' });
    expect(await prisma.placement.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ status: 'confirmed', invoiceFeePaise: 300_000 - policyFee, invoiceGstPaise: 0 });
    const received = await prisma.payment.findMany({ where: { businessId: business.id, status: 'succeeded' }, select: RECEIVED_PAYMENT_SELECT });
    expect(summariseReceived(received, [])).toMatchObject({ placementFeePaise: policyFee + 300_000, gstPaise: 0 });
    const report = await app.get(MoneyUnderGuaranteeService).report({ includeRows: true });
    expect(report.rows!.find((r) => r.paymentCode === advance.code)).toMatchObject({ amountPaise: policyFee, state: 'under_guarantee' });
  });

  it('later vacancy: its ₹499 is not sent back by the 15-day job for the first hire', async () => {
    const { business } = await businessOnV13('LR', 'starter', new Date());
    const code = await ids.generateCode('payment');
    await prisma.payment.create({
      data: {
        code, type: 'first_hire_fee', amount: policyFee, status: 'succeeded', confirmedBy: 'finance_manual', confirmedAt: new Date(Date.now() - 20 * 86_400_000),
        subjectType: 'business', subjectId: business.id, businessId: business.id, laterVacancy: true,
      },
    });
    await placements.queueFirstHireRefunds(new Date());
    expect(await prisma.payment.count({ where: { type: 'refund', businessId: business.id } })).toBe(0);
  });

  it('15% plan for the first hire: the fee less the ₹499 at selection', async () => {
    const { business, vacancy } = await businessOnV13('G', 'starter', new Date());
    const server = app.getHttpServer();
    await request(server).post(`/businesses/${business.id}/first-hire/plan`).set('Authorization', `Bearer ${fieldToken}`).send({ plan: 'guarantee' }).expect(201);
    await request(server).post(`/businesses/${business.id}/first-hire/plan`).set('Authorization', `Bearer ${fieldToken}`).send({ plan: 'free' }).expect(400);
    const first = await selected(vacancy.id, business.id, 'G1');
    const placement = await placements.createAwaitingPaymentFromInterview(first.id, new Date());
    expect(placement).toMatchObject({ status: 'awaiting_payment', firstHirePlan: 'guarantee', placementFee: 300_000, gstAmount: 0, firstHireCreditPaise: policyFee });
    expect(placement.payment).toMatchObject({ status: 'pending', amount: 300_000 - policyFee });
  });

  it('only the account agent acts; Finance or the CEO records a ₹499 paid outside the software', async () => {
    const { business } = await businessOnV13('O', 'starter', null);
    const server = app.getHttpServer();
    // Another field agent may not act on a business that is not his (RbacGuard, own account).
    await request(server).post(`/businesses/${business.id}/first-hire/plan`).set('Authorization', `Bearer ${otherFieldToken}`).send({ plan: 'guarantee' }).expect(403);
    await request(server).post(`/businesses/${business.id}/first-hire/payment-request`).set('Authorization', `Bearer ${otherFieldToken}`).send({}).expect(403);
    // A call agent sends the ₹499 link to any business by phone (like a vacancy confirmation link).
    await request(server).post(`/businesses/${business.id}/first-hire/payment-request`).set('Authorization', `Bearer ${callToken}`).send({ channel: 'sms' }).expect(201);
    await request(server).post(`/businesses/${business.id}/first-hire/paid-outside`).set('Authorization', `Bearer ${callToken}`).send({ note: 'cash' }).expect(403);
    await request(server).post(`/businesses/${business.id}/first-hire/paid-outside`).set('Authorization', `Bearer ${fieldToken}`).send({ note: 'cash' }).expect(403);
    await request(server).post(`/businesses/${business.id}/first-hire/paid-outside`).set('Authorization', `Bearer ${financeToken}`).send({}).expect(400);
    await request(server).post(`/businesses/${business.id}/first-hire/paid-outside`).set('Authorization', `Bearer ${financeToken}`).send({ note: 'Cash at the shop', method: 'card' }).expect(400);
    const done = await request(server).post(`/businesses/${business.id}/first-hire/paid-outside`).set('Authorization', `Bearer ${financeToken}`).send({ note: 'Cash to Sanket, 26 Nov', method: 'cash' }).expect(201);
    expect(done.body).toMatchObject({ paid: true, paidOutside: true, required: true });
    // The ₹499 request the call agent sent is closed, so the owner cannot pay twice.
    expect(await prisma.payment.findFirstOrThrow({ where: { businessId: business.id, type: 'first_hire_fee', confirmedBy: null } })).toMatchObject({ status: 'failed' });
    // Owner, 4 Dec 2026: recorded as a payment (how it was paid, its own invoice), so it reaches the totals once.
    const recorded = await prisma.payment.findMany({ where: { businessId: business.id, type: 'first_hire_fee', status: 'succeeded' } });
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ amount: policyFee, method: 'cash', confirmedBy: 'recorded_outside', invoiceFeePaise: policyFee, invoiceGstPaise: 0 });
    expect(recorded[0].invoiceCode).toMatch(/^INV-/);
    await request(server).post(`/businesses/${business.id}/first-hire/paid-outside`).set('Authorization', `Bearer ${financeToken}`).send({ note: 'again' }).expect(409);
    expect(await prisma.payment.count({ where: { businessId: business.id, type: 'first_hire_fee', status: 'succeeded' } })).toBe(1);
  });

  it('a business on the earlier agreement is never asked for the ₹499', async () => {
    const { business } = await businessOnV13('E', 'starter', null);
    await prisma.business.update({ where: { id: business.id }, data: { firstHireRequired: false } });
    await prisma.businessAgreement.updateMany({ where: { businessId: business.id }, data: { version: '1.2' } });
    await request(app.getHttpServer()).post(`/businesses/${business.id}/first-hire/payment-request`).set('Authorization', `Bearer ${fieldToken}`).send({}).expect(409);
    expect(await prisma.payment.count({ where: { businessId: business.id, type: 'first_hire_fee' } })).toBe(0);
  });

  it('a guarantee paid after the worker left is not added; Finance gets a flag to refund it', async () => {
    const { business, vacancy } = await businessOnV13('L', 'starter', new Date());
    const first = await selected(vacancy.id, business.id, 'L1');
    const placement = await placements.createAwaitingPaymentFromInterview(first.id, new Date());
    await prisma.placement.update({ where: { id: placement.id }, data: { status: 'active', joinedDate: new Date() } });
    await request(app.getHttpServer()).post(`/placements/${placement.id}/guarantee-upgrade`).set('Authorization', `Bearer ${fieldToken}`).send({}).expect(201);
    const upgrade = await prisma.payment.findFirstOrThrow({ where: { placementId: placement.id, type: 'guarantee_upgrade' } });
    // The worker leaves before the owner pays.
    await prisma.placement.update({ where: { id: placement.id }, data: { status: 'dropped_out' } });
    await payments.onPaymentSucceeded(upgrade.id, { confirmedAt: new Date(), confirmedBy: 'finance_manual' });
    expect((await prisma.placement.findUniqueOrThrow({ where: { id: placement.id } })).firstHirePlan).toBe('starter');
    const flag = await prisma.reviewFlag.findFirstOrThrow({ where: { kind: 'payment_mismatch', subjectType: 'payment', subjectId: upgrade.id } });
    expect(flag.details).toMatchObject({ reason: 'guarantee_paid_after_worker_left' });
    await prisma.reviewFlag.deleteMany({ where: { subjectId: upgrade.id } });
  });

  it('the ₹499 is refunded after 15 days with no one selected, once; not after 2 people were turned down', async () => {
    const paidAt = new Date(Date.now() - 16 * 24 * 60 * 60 * 1000);
    const { business: unfilled } = await businessOnV13('R', 'starter', paidAt);
    const { business: choosy, vacancy: choosyVacancy } = await businessOnV13('T', 'starter', paidAt);
    for (const b of [unfilled, choosy]) {
      await prisma.payment.create({
        data: {
          code: await ids.generateCode('payment'),
          city: 'Bengaluru',
          type: 'first_hire_fee',
          amount: policyFee,
          expectedAmountPaise: policyFee,
          status: 'succeeded',
          confirmedAt: paidAt,
          confirmedBy: 'finance_manual',
          subjectType: 'business',
          subjectId: b.id,
          businessId: b.id,
        },
      });
    }
    const turnedDownAt = new Date(paidAt.getTime() + 24 * 60 * 60 * 1000);
    await selected(choosyVacancy.id, choosy.id, 'T1', 'not_selected', turnedDownAt);
    await selected(choosyVacancy.id, choosy.id, 'T2', 'not_selected', turnedDownAt);

    await placements.queueFirstHireRefunds(new Date());
    await placements.queueFirstHireRefunds(new Date());
    const refunds = await prisma.payment.findMany({ where: { type: 'refund', refundKind: 'first_hire_unfilled', businessId: { in: [unfilled.id, choosy.id] } } });
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({ businessId: unfilled.id, amount: policyFee, status: 'pending' });
    expect(ceoId).toBeTruthy();
  });

  /**
   * Owner, 20 Dec 2026: the third plan, "15% at selection (nothing now)". No ₹499 anywhere; candidates are shown and
   * interviews booked without it; at selection the full 15% (+GST) is asked automatically.
   */
  describe('plan 3: 15% at selection (nothing now)', () => {
    it('the agent sets it (audited); nothing is asked now; candidates show; selection asks the full 15% once; the guarantee applies', async () => {
      const { business, vacancy } = await businessOnV13('P3', 'starter', null);
      const server = app.getHttpServer();

      // Finance has no say in the plan (denied); the customer app can never pick it.
      await request(server).post(`/businesses/${business.id}/first-hire/plan`).set('Authorization', `Bearer ${financeToken}`).send({ plan: 'full_at_selection' }).expect(403);
      await expect(app.get(FirstHireService).choosePlan(business.id, 'full_at_selection', { id: 'customer:acct', role: 'customer' }))
        .rejects.toMatchObject({ status: 409 });
      expect((await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).firstHirePlan).toBe('starter');

      // Before the plan: ₹499 is due and no candidate shows.
      const beforeRow = await prisma.business.findUniqueOrThrow({ where: { id: business.id } });
      expect(businessCandidateAccess({ agreements: [], ...beforeRow })).toEqual({ allowed: false, reason: 'first_hire_unpaid' });

      const chosen = await request(server).post(`/businesses/${business.id}/first-hire/plan`).set('Authorization', `Bearer ${fieldToken}`).send({ plan: 'full_at_selection' }).expect(201);
      expect(chosen.body).toMatchObject({ plan: 'full_at_selection', upfrontDue: false, required: true, paid: false, planLocked: false, planChosen: true });
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'business.first_hire_plan_chosen', entityCode: business.code } });
      expect(audit.after).toMatchObject({ firstHirePlan: 'full_at_selection' });

      // No ₹499 request, from an agent or from the owner's page: 409 NO_UPFRONT_PAYMENT, and no payment row.
      const refused = await request(server).post(`/businesses/${business.id}/first-hire/payment-request`).set('Authorization', `Bearer ${fieldToken}`).send({}).expect(409);
      expect(refused.body.code).toBe('NO_UPFRONT_PAYMENT');
      await expect(app.get(FirstHireService).requestPaymentOnJourney(business.id, 'link-1')).rejects.toMatchObject({ status: 409 });
      expect(await prisma.payment.count({ where: { businessId: business.id, type: 'first_hire_fee' } })).toBe(0);

      // Candidates show with nothing paid.
      const afterRow = await prisma.business.findUniqueOrThrow({ where: { id: business.id } });
      expect(businessCandidateAccess({ agreements: [], ...afterRow })).toEqual({ allowed: true, basis: 'verified' });

      // Selection: the full 15% of ₹20,000 asked automatically, once, with no credit.
      const first = await selected(vacancy.id, business.id, 'P31');
      const placement = await placements.createAwaitingPaymentFromInterview(first.id, new Date());
      expect(placement).toMatchObject({ status: 'awaiting_payment', firstHirePlan: 'full_at_selection', placementFee: 300_000, gstAmount: 0, firstHireCreditPaise: 0 });
      expect(placement.payment).toMatchObject({ status: 'pending', amount: 300_000 });
      expect(await prisma.payment.count({ where: { placementId: placement.id, type: 'placement_fee' } })).toBe(1);
      // The same interview selected again makes no second placement or request.
      await placements.createAwaitingPaymentFromInterview(first.id, new Date());
      expect(await prisma.payment.count({ where: { placementId: placement.id, type: 'placement_fee' } })).toBe(1);

      // The bank confirms twice: confirmed once, one invoice.
      const fee = await prisma.payment.findFirstOrThrow({ where: { placementId: placement.id, type: 'placement_fee' } });
      await payments.onPaymentSucceeded(fee.id, { confirmedAt: new Date(), confirmedBy: 'finance_manual' });
      await payments.onPaymentSucceeded(fee.id, { confirmedAt: new Date(), confirmedBy: 'finance_manual' });
      const paid = await prisma.placement.findUniqueOrThrow({ where: { id: placement.id } });
      expect(paid).toMatchObject({ status: 'confirmed', firstHirePlan: 'full_at_selection', placementFee: 300_000 });
      expect(paid.invoiceCode).toMatch(/^INV-/);
      expect(await prisma.payment.count({ where: { placementId: placement.id, type: 'placement_fee', status: 'succeeded' } })).toBe(1);

      // The plan is fixed once the first person is selected; "Add the guarantee" is refused (it already has it).
      await request(server).post(`/businesses/${business.id}/first-hire/plan`).set('Authorization', `Bearer ${fieldToken}`).send({ plan: 'starter' }).expect(409);
      await request(server).post(`/placements/${placement.id}/guarantee-upgrade`).set('Authorization', `Bearer ${fieldToken}`).send({}).expect(409);
      const status = await request(server).get(`/businesses/${business.id}/first-hire`).set('Authorization', `Bearer ${fieldToken}`).expect(200);
      expect(status.body).toMatchObject({ plan: 'full_at_selection', planLocked: true, upfrontDue: false });
      expect(status.body.firstPlacement).toMatchObject({ plan: 'full_at_selection', canUpgrade: false });

      // Guarantee: a worker-left claim is NOT refused for the ₹499-plan reason.
      await prisma.placement.update({ where: { id: placement.id }, data: { status: 'active', joinedDate: new Date() } });
      const claim = await placements.reportClaim(placement.id, { workerLeftOn: new Date().toISOString().slice(0, 10), reason: 'resigned', callRecordId: 'none' }, fieldId).then(() => null, (e: Error) => e);
      if (claim) expect(claim.message).not.toBe(FIRST_HIRE_NO_GUARANTEE_MESSAGE);

      // Second hire: the usual 15%, no first-hire plan.
      const second = await selected(vacancy.id, business.id, 'P32');
      const next = await placements.createAwaitingPaymentFromInterview(second.id, new Date());
      expect(next).toMatchObject({ firstHirePlan: null, placementFee: 300_000, firstHireCreditPaise: 0 });
    });

    it('switching before the first selection works both ways; a ₹499 already paid counts toward the 15% (never twice)', async () => {
      const { business, vacancy } = await businessOnV13('P3S', 'starter', new Date());
      const server = app.getHttpServer();
      const plan = (p: string) => request(server).post(`/businesses/${business.id}/first-hire/plan`).set('Authorization', `Bearer ${fieldToken}`).send({ plan: p });
      await plan('full_at_selection').expect(201);
      await plan('guarantee').expect(201);
      await plan('starter').expect(201);
      await plan('full_at_selection').expect(201);
      expect((await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).firstHirePlan).toBe('full_at_selection');
      const first = await selected(vacancy.id, business.id, 'P3S1');
      const placement = await placements.createAwaitingPaymentFromInterview(first.id, new Date());
      expect(placement).toMatchObject({ firstHirePlan: 'full_at_selection', placementFee: 300_000, firstHireCreditPaise: policyFee });
      expect(placement.payment).toMatchObject({ status: 'pending', amount: 300_000 - policyFee });
    });

    it('with 18% GST the request at selection is the 15% plus GST', async () => {
      const { business, vacancy } = await businessOnV13('P3G', 'full_at_selection', null);
      await prisma.businessAgreement.updateMany({ where: { businessId: business.id }, data: { gstPercent: 18 } });
      const first = await selected(vacancy.id, business.id, 'P3G1');
      const placement = await placements.createAwaitingPaymentFromInterview(first.id, new Date());
      expect(placement).toMatchObject({ firstHirePlan: 'full_at_selection', placementFee: 300_000, gstAmount: 54_000, firstHireCreditPaise: 0 });
      expect(placement.payment).toMatchObject({ status: 'pending', amount: 354_000 });
    });

    it('FEE_PLAN_AT_SELECTION=off: the server refuses the plan with 409 and /health says so; the other plans still work', async () => {
      const { business } = await businessOnV13('P3O', 'starter', null);
      const server = app.getHttpServer();
      const before = process.env.FEE_PLAN_AT_SELECTION;
      try {
        expect((await request(server).get('/health').expect(200)).body.feePlanAtSelection).toBeUndefined();
        process.env.FEE_PLAN_AT_SELECTION = 'off';
        expect((await request(server).get('/health').expect(200)).body.feePlanAtSelection).toBe(false);
        await request(server).post(`/businesses/${business.id}/first-hire/plan`).set('Authorization', `Bearer ${fieldToken}`).send({ plan: 'full_at_selection' }).expect(409);
        expect((await prisma.business.findUniqueOrThrow({ where: { id: business.id } })).firstHirePlan).toBe('starter');
        await request(server).post(`/businesses/${business.id}/first-hire/plan`).set('Authorization', `Bearer ${fieldToken}`).send({ plan: 'guarantee' }).expect(201);
        process.env.FEE_PLAN_AT_SELECTION = 'on';
        expect((await request(server).get('/health').expect(200)).body.feePlanAtSelection).toBeUndefined();
        await request(server).post(`/businesses/${business.id}/first-hire/plan`).set('Authorization', `Bearer ${fieldToken}`).send({ plan: 'full_at_selection' }).expect(201);
      } finally {
        if (before === undefined) delete process.env.FEE_PLAN_AT_SELECTION;
        else process.env.FEE_PLAN_AT_SELECTION = before;
      }
    });
  });
});
