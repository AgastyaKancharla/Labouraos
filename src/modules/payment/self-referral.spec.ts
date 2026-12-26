import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PaymentService } from './payment.service';
import { FinancePayoutsService } from '../finance/finance-payouts.service';
import { hashPayoutValue, normalizePayoutValue } from '../payout-account/payout-account-key';
import { selfReferralReasons } from './self-referral';

/**
 * "You never earn for referring yourself" (partner terms 3.4). Partner test, 21 Dec 2026: a partner's
 * second SIM (even the WhatsApp number on his partner record) registered with his own code and was
 * paid. Now every number we know for the partner, his payout details and his full name are compared;
 * a match raises the `payout_self_referral` flag and the payout is neither approved nor paid until
 * Finance closes it as genuine. Nothing is cancelled and no amount changes.
 */
describe('selfReferralReasons (pure)', () => {
  const partner = { name: 'Vinod Kumar', phones: ['+919800000001', '98000 00002', null], payoutHashes: ['h-partner'] };

  it('any of his numbers, in any format', () => {
    expect(selfReferralReasons(partner, { name: 'Ravi S', phones: ['+919800000002'], payoutHashes: [] })).toEqual(['same_phone']);
    expect(selfReferralReasons(partner, { name: 'Ravi S', phones: ['+919811111111', '09800000001'], payoutHashes: [] })).toEqual(['same_phone']);
  });

  it('the same payout details, and the same full name (one first name alone is too common)', () => {
    expect(selfReferralReasons(partner, { name: 'Ravi S', phones: ['+919811111111'], payoutHashes: ['h-partner'] })).toEqual(['same_payout_account']);
    expect(selfReferralReasons(partner, { name: 'vinod  KUMAR', phones: ['+919811111111'], payoutHashes: [] })).toEqual(['same_name']);
    expect(selfReferralReasons({ ...partner, name: 'Vinod' }, { name: 'Vinod', phones: ['+919811111111'], payoutHashes: [] })).toEqual([]);
  });

  it('a different person with other numbers and details: nothing (a second SIM in another name is not caught)', () => {
    expect(selfReferralReasons(partner, { name: 'Ravi S', phones: ['+919811111111'], payoutHashes: ['h-other'] })).toEqual([]);
  });
});

describe('Referral payout: a possible self-referral is held for Finance', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let payments: PaymentService;
  let finance: FinancePayoutsService;
  let financeId = '';
  let ceoId = '';
  let businessId = '';
  let vacancyId = '';
  const stamp = Date.now();
  let seq = 0;
  const phone = () => `+917${String(stamp).slice(-6)}${String((seq += 1)).padStart(3, '0')}`;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    payments = app.get(PaymentService);
    finance = app.get(FinancePayoutsService);
    const mk = (role: string) => prisma.staff.create({ data: { code: `${role.slice(0, 2).toUpperCase()}-SR-${stamp}`, name: `SR ${role}`, email: `sr_${role}_${stamp}@laboura.local`, passwordHash: 'x', role } });
    ceoId = (await mk('ceo')).id;
    financeId = (await mk('finance')).id;
    businessId = (await prisma.business.create({ data: { code: `BZ-SR-${stamp}`, name: 'Sri Sai Darshini', phone: phone(), verificationStatus: 'verified' } })).id;
    vacancyId = (await prisma.vacancy.create({ data: { code: `VC-SR-${stamp}`, businessId, tradeSkill: 'Housekeeping', city: 'Bengaluru' } })).id;
  });

  afterAll(async () => {
    await app?.close();
  });

  async function partner(name: string, extra: { whatsappPhone?: string; upi?: string } = {}) {
    const referral = await prisma.referral.create({ data: { code: `RF-SR-${stamp}-${(seq += 1)}`, name, phone: phone(), whatsappPhone: extra.whatsappPhone ?? null } });
    await prisma.consent.create({ data: { subjectType: 'referral', subjectId: referral.id, purpose: 'agreement_terms', granted: true, grantedAt: new Date(), method: 'otp', noticeVersion: '1.0', language: 'en' } });
    if (extra.upi) {
      const n = normalizePayoutValue('upi', extra.upi);
      await prisma.payoutAccount.create({
        data: { code: `PA-SR-${stamp}-${(seq += 1)}`, ownerType: 'referral', ownerId: referral.id, ownerNameAtEntry: name, method: 'upi', maskedValue: 'xx', valueHash: hashPayoutValue('upi', n), status: 'verified', activeFrom: new Date(Date.now() - 72 * 3_600_000) },
      });
    }
    return referral;
  }

  async function referredAndJoined(referralId: string, name: string, seekerPhone: string, upi?: string) {
    const seeker = await prisma.jobSeeker.create({ data: { code: `JS-SR-${stamp}-${(seq += 1)}`, name, phone: seekerPhone, referredById: referralId, status: 'active', minSalary: 1500000, maxSalary: 2500000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '18:00' } });
    if (upi) {
      const n = normalizePayoutValue('upi', upi);
      await prisma.payoutAccount.create({
        data: { code: `PA-SR-${stamp}-${(seq += 1)}`, ownerType: 'job_seeker', ownerId: seeker.id, ownerNameAtEntry: name, method: 'upi', maskedValue: 'xx', valueHash: hashPayoutValue('upi', n), status: 'pending_validation', activeFrom: new Date() },
      });
    }
    const placementId = randomUUID();
    await prisma.placement.create({
      data: {
        id: placementId, code: `PL-SR-${stamp}-${(seq += 1)}`, city: 'Bengaluru', vacancyId, jobSeekerId: seeker.id, businessId, createdByStaffId: ceoId,
        selectedAt: new Date(), paymentDueAt: new Date(), joiningDate: new Date(), joinedDate: new Date(), rootPlacementId: placementId, replacementNumber: 0,
        feePercentAtCreation: 15, gstPercentAtCreation: 0, agreedSalary: 1800000, placementFee: 270000, gstAmount: 0, status: 'active',
      },
    });
    const payout = (await payments.createReferralPayout(placementId, ceoId))!;
    return { seeker, payout };
  }

  const flagsFor = (paymentId: string) => prisma.reviewFlag.findMany({ where: { kind: 'payout_self_referral', subjectType: 'payment', subjectId: paymentId } });

  it('his second SIM is his WhatsApp number: the payout is flagged at once and cannot be approved', async () => {
    const secondSim = phone();
    const vinod = await partner('Vinod Rao', { whatsappPhone: secondSim });
    const { payout } = await referredAndJoined(vinod.id, 'Santosh M', secondSim);
    const flags = await flagsFor(payout.id);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ status: 'open', ownerRole: 'ceo' });
    expect((flags[0].details as { reasons: string[] }).reasons).toEqual(['same_phone']);
    // Codes and reasons only: no phone number in the flag.
    expect(JSON.stringify(flags[0].details)).not.toContain(secondSim.slice(-10));
    await expect(payments.approvePayment(payout.id, financeId)).rejects.toMatchObject({ response: { code: 'payout_self_referral' } });
    // Called twice (approve again, and the list): still one flag, nothing changed.
    await expect(payments.approvePayment(payout.id, financeId)).rejects.toMatchObject({ response: { code: 'payout_self_referral' } });
    expect(await flagsFor(payout.id)).toHaveLength(1);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payout.id } })).status).toBe('pending');
    const list = await finance.list({ who: 'referral', search: vinod.code });
    expect(list.rows.find((r) => r.id === payout.id)).toMatchObject({ state: 'flagged', selfReferral: { open: true, reasons: ['same_phone'] } });
  });

  it('the same UPI as his own: flagged; closed as genuine by Finance, it is approved and paid as usual', async () => {
    const upi = `sharedupi${String(stamp).slice(-5)}@ybl`;
    const asha = await partner('Asha Pillai', { upi });
    const { payout } = await referredAndJoined(asha.id, 'Meena K', phone(), upi);
    const [flag] = await flagsFor(payout.id);
    expect((flag.details as { reasons: string[] }).reasons).toEqual(['same_payout_account']);
    await expect(payments.approvePayment(payout.id, financeId)).rejects.toMatchObject({ response: { code: 'payout_self_referral' } });
    await expect(payments.resolvePaymentMismatchFlag(flag.id, 'Checked: her daughter, shares the family UPI', financeId)).rejects.toThrow(/outcome/);
    await payments.resolvePaymentMismatchFlag(flag.id, 'Checked: her daughter, shares the family UPI', financeId, 'genuine');
    const approved = await payments.approvePayment(payout.id, financeId);
    expect(approved.status).toBe('approved');
    // Closed as genuine is never raised again for this payout.
    expect(await payments.selfReferralHold(payout)).toBeNull();
    expect(await flagsFor(payout.id)).toHaveLength(1);
  });

  it('closed as fraud: it stays held (never approved), the amount untouched', async () => {
    const secondSim = phone();
    const ravi = await partner('Ravi Gowda', { whatsappPhone: secondSim });
    const { payout } = await referredAndJoined(ravi.id, 'Kiran B', secondSim);
    const [flag] = await flagsFor(payout.id);
    await payments.resolvePaymentMismatchFlag(flag.id, 'His own second SIM', ceoId, 'fraud');
    await expect(payments.approvePayment(payout.id, financeId)).rejects.toMatchObject({ response: { code: 'payout_self_referral' } });
    const row = await prisma.payment.findUniqueOrThrow({ where: { id: payout.id } });
    expect(row).toMatchObject({ status: 'pending', amount: payout.amount });
  });

  it('a payout approved before the match was found is not paid either (the check runs again at pay time)', async () => {
    const tara = await partner('Tara Shetty');
    const { seeker, payout } = await referredAndJoined(tara.id, 'Lokesh P', phone());
    expect(await flagsFor(payout.id)).toHaveLength(0);
    await payments.approvePayment(payout.id, financeId);
    // Later she adds the referred person's number as her WhatsApp number.
    await prisma.referral.update({ where: { id: tara.id }, data: { whatsappPhone: seeker.phone } });
    await expect(payments.recordPayout(payout.id, financeId, { bankUtr: `5${String(stamp).slice(-11)}`, receiverNameShown: 'Tara Shetty' })).rejects.toMatchObject({ response: { code: 'payout_self_referral' } });
    expect(await flagsFor(payout.id)).toHaveLength(1);
  });

  it('a genuine referral (different numbers, details and name): no flag, approved as before', async () => {
    const lakshmi = await partner('Lakshmi Devi', { upi: `lakshmi${String(stamp).slice(-5)}@oksbi` });
    const { payout } = await referredAndJoined(lakshmi.id, 'Arun Kumar', phone(), `arun${String(stamp).slice(-5)}@okaxis`);
    expect(await flagsFor(payout.id)).toHaveLength(0);
    expect((await payments.approvePayment(payout.id, financeId)).status).toBe('approved');
  });
});
