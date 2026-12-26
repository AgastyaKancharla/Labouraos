import { FinancePayoutsService } from './finance-payouts.service';

/**
 * FN-Payouts says why each refund is owed, with the words FN-Refunds uses (screen test 4 Dec 2026):
 * a ₹499 refund before a passed ID check, or a business ₹499 first hire nobody was selected for,
 * must not read as "30-day guarantee" or a business replacement refund.
 */
describe('FN-Payouts: why a refund is owed', () => {
  const policy = {
    financeBusinessRefundLimitPaise: 1_500_000,
    referralTdsYearlyLimitPaise: 2_000_000,
    replacementSearchDays: 15,
    jobSeekerGuaranteeDays: 30,
    firstHireRefundDays: 15,
  };
  const base = {
    status: 'pending',
    amount: 49_900,
    createdAt: new Date('2026-12-01T05:00:00Z'),
    ceoApprovalReason: null,
    outsideRules: false,
    refundKind: null,
    referralId: null,
    referral: null,
    jobSeekerId: null,
    jobSeeker: null,
    businessId: null,
    business: null,
    placement: null,
    payoutAccountId: null,
    payoutFailureReason: null,
    payoutFailedAt: null,
    subjectType: null,
  };
  const payments = [
    { ...base, id: 'p1', code: 'PAY-1', type: 'refund', subjectId: 'js1', jobSeekerId: 'js1', subjectType: 'job_seeker', jobSeeker: { id: 'js1', code: 'JS-1', name: 'A' }, refundKind: 'id_not_verified' },
    { ...base, id: 'p2', code: 'PAY-2', type: 'refund', subjectId: 'b1', businessId: 'b1', business: { id: 'b1', code: 'BZ-1', name: 'B' }, refundKind: 'first_hire_unfilled' },
    { ...base, id: 'p3', code: 'PAY-3', type: 'refund', subjectId: 'js2', jobSeekerId: 'js2', subjectType: 'job_seeker', jobSeeker: { id: 'js2', code: 'JS-2', name: 'C' } },
    { ...base, id: 'p4', code: 'PAY-4', type: 'referral_payout', amount: 15_000, subjectId: 'r1', referralId: 'r1', referral: { id: 'r1', code: 'RF-1', name: 'D' } },
  ];
  const prisma = {
    payment: { findMany: jest.fn().mockResolvedValue(payments), groupBy: jest.fn().mockResolvedValue([]) },
    payoutAccount: { findMany: jest.fn().mockResolvedValue([]) },
    reviewFlag: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const service = new FinancePayoutsService(prisma as never, {} as never, { current: jest.fn().mockResolvedValue(policy) } as never, {} as never);

  it('gives each refund row its reason and leaves payouts without one', async () => {
    const { rows } = await service.list({}, new Date('2026-12-04T06:00:00Z'));
    const why = Object.fromEntries(rows.map((r) => [r.code, r.why]));
    expect(why['PAY-1']).toBe('refund requested by the job seeker (id not verified)');
    expect(why['PAY-2']).toBe('first hire: no one selected within 15 days');
    expect(why['PAY-3']).toBe('30-day guarantee ran out');
    expect(why['PAY-4']).toBeNull();
    // A ₹499 first-hire refund is a business refund well inside Finance's limit: not with the CEO.
    expect(rows.find((r) => r.code === 'PAY-2')!.ceoReason).toBeNull();
  });
});

/** Partner test (21 Dec 2026): a referral payout held as a possible self-referral shows so on FN-Payouts. */
describe('FN-Payouts: a possible self-referral', () => {
  const policy = { financeBusinessRefundLimitPaise: 1_500_000, referralTdsYearlyLimitPaise: 2_000_000, replacementSearchDays: 15, jobSeekerGuaranteeDays: 30, firstHireRefundDays: 15 };
  const payout = (id: string) => ({
    id, code: id.toUpperCase(), type: 'referral_payout', status: 'pending', amount: 15_000, createdAt: new Date('2026-12-01T05:00:00Z'),
    ceoApprovalReason: null, outsideRules: false, refundKind: null, referralId: 'r1', referral: { id: 'r1', code: 'RF-1', name: 'Vinod' },
    jobSeekerId: 'js1', jobSeeker: null, businessId: null, business: null, placement: null, payoutAccountId: 'acc-1', payoutFailureReason: null, payoutFailedAt: null,
    subjectType: 'referral', subjectId: 'r1',
  });
  const account = { id: 'acc-1', ownerType: 'referral', ownerId: 'r1', status: 'verified', activeFrom: new Date('2026-11-01T00:00:00Z'), method: 'upi', maskedValue: 'vi••@ybl', verifiedName: null, nameMatches: null };

  function build(flags: unknown[]) {
    const prisma = {
      payment: { findMany: jest.fn().mockResolvedValue([payout('p1'), payout('p2'), payout('p3')]), groupBy: jest.fn().mockResolvedValue([]) },
      payoutAccount: { findMany: jest.fn().mockResolvedValue([account]) },
      reviewFlag: { findMany: jest.fn().mockResolvedValue(flags) },
    };
    return new FinancePayoutsService(prisma as never, {} as never, { current: jest.fn().mockResolvedValue(policy) } as never, {} as never);
  }

  it('an open flag (and one closed as fraud) holds the payout with its reason; one closed as genuine does not', async () => {
    const service = build([
      { id: 'f1', code: 'RFL-1', subjectId: 'p1', status: 'open', details: { reasons: ['same_phone'], reason: "the referred person's phone is one of the partner's numbers" } },
      { id: 'f2', code: 'RFL-2', subjectId: 'p2', status: 'resolved', details: { reasons: ['same_payout_account'], outcome: 'fraud' } },
      { id: 'f3', code: 'RFL-3', subjectId: 'p3', status: 'dismissed', details: { reasons: ['same_name'], outcome: 'genuine' } },
    ]);
    const { rows } = await service.list({}, new Date('2026-12-04T06:00:00Z'));
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId.p1).toMatchObject({ state: 'flagged', selfReferral: { flagCode: 'RFL-1', open: true, reasons: ['same_phone'] } });
    expect(byId.p1.selfReferral?.reason).toMatch(/one of the partner's numbers/);
    expect(byId.p2).toMatchObject({ state: 'flagged', selfReferral: { flagCode: 'RFL-2', open: false } });
    expect(byId.p3).toMatchObject({ state: 'ready', selfReferral: null });
  });
});
