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
