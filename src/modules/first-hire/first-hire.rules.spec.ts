import {
  agreementAsksFirstHirePayment,
  firstHireFee,
  firstHireRefundDue,
  guaranteeUpgradeDue,
  isFirstHirePlan,
} from './first-hire.rules';
import { businessAccessMessage, businessCandidateAccess, FIRST_HIRE_UNPAID_MESSAGE } from '../business/business-candidate-access';

/** A business's first hire (owner, 1 Dec 2026): ₹499 by default, or 15% with the guarantee. Money in paise. */
describe('First hire rules', () => {
  it('₹499 plan: the fee is the ₹499 already paid, no GST, nothing more to pay', () => {
    expect(firstHireFee({ plan: 'starter', salaryPaise: 2_000_000, feePercent: 15, gstPercent: 0, creditPaise: 49_900 }))
      .toEqual({ placementFee: 49_900, gstAmount: 0, creditPaise: 49_900, dueNow: 0 });
  });

  it('15% plan: the full fee (+ GST when on) less the ₹499 already paid', () => {
    // ₹20,000 salary → 15% = ₹3,000; the ₹499 counts toward it → ₹2,501 at selection.
    expect(firstHireFee({ plan: 'guarantee', salaryPaise: 2_000_000, feePercent: 15, gstPercent: 0, creditPaise: 49_900 }))
      .toEqual({ placementFee: 300_000, gstAmount: 0, creditPaise: 49_900, dueNow: 250_100 });
    // With GST switched on later (18%): ₹3,000 + ₹540 − ₹499 = ₹3,041.
    expect(firstHireFee({ plan: 'guarantee', salaryPaise: 2_000_000, feePercent: 15, gstPercent: 18, creditPaise: 49_900 }).dueNow).toBe(304_100);
    // Not paid yet (credit 0): the whole fee.
    expect(firstHireFee({ plan: 'guarantee', salaryPaise: 2_000_000, feePercent: 15, gstPercent: 0, creditPaise: 0 }).dueNow).toBe(300_000);
    // A tiny salary whose fee is below ₹499: nothing more to pay, never a negative amount.
    expect(firstHireFee({ plan: 'guarantee', salaryPaise: 200_000, feePercent: 15, gstPercent: 0, creditPaise: 49_900 })).toEqual({ placementFee: 30_000, gstAmount: 0, creditPaise: 30_000, dueNow: 0 });
  });

  it('adding the guarantee to a ₹499 first hire costs the 15% fee less the ₹499', () => {
    expect(guaranteeUpgradeDue({ salaryPaise: 1_500_000, feePercent: 15, gstPercent: 0, creditPaise: 49_900 })).toEqual({ placementFee: 225_000, gstAmount: 0, dueNow: 175_100 });
  });

  it('the ₹499 is refunded after 15 days with no one selected, unless 2 people were turned down', () => {
    const paidAt = new Date('2026-12-01T06:00:00Z');
    const base = { paidAt, refundDays: 15, turnDownLimit: 2, turnDowns: 0, anySelection: false };
    expect(firstHireRefundDue({ ...base, now: new Date('2026-12-15T06:00:00Z') })).toBe(false); // day 14
    expect(firstHireRefundDue({ ...base, now: new Date('2026-12-16T06:00:00Z') })).toBe(true); // day 15
    expect(firstHireRefundDue({ ...base, now: new Date('2026-12-16T06:00:00Z'), turnDowns: 1 })).toBe(true); // one turned down is fine
    expect(firstHireRefundDue({ ...base, now: new Date('2026-12-16T06:00:00Z'), turnDowns: 2 })).toBe(false);
    expect(firstHireRefundDue({ ...base, now: new Date('2026-12-31T06:00:00Z'), anySelection: true })).toBe(false);
    expect(firstHireRefundDue({ ...base, paidAt: null, now: new Date('2026-12-31T06:00:00Z') })).toBe(false);
  });

  it('agreement 1.3 and later bring the ₹499 in; 1.2 and older do not', () => {
    expect(agreementAsksFirstHirePayment('1.3')).toBe(true);
    expect(agreementAsksFirstHirePayment('1.10')).toBe(true);
    expect(agreementAsksFirstHirePayment('2.0')).toBe(true);
    expect(agreementAsksFirstHirePayment('1.2')).toBe(false);
    expect(agreementAsksFirstHirePayment('1.0')).toBe(false);
    expect(agreementAsksFirstHirePayment('x')).toBe(false);
  });

  it('plans are only "starter" (₹499) and "guarantee" (15%)', () => {
    expect(isFirstHirePlan('starter')).toBe(true);
    expect(isFirstHirePlan('guarantee')).toBe(true);
    expect(isFirstHirePlan('499')).toBe(false);
    expect(isFirstHirePlan(undefined)).toBe(false);
  });

  it('no candidates or interviews until the ₹499 is paid (agreement 1.3); earlier businesses are not asked', () => {
    const verified = { verificationStatus: 'verified' };
    expect(businessCandidateAccess({ ...verified, firstHireRequired: true, firstHirePaidAt: null })).toEqual({ allowed: false, reason: 'first_hire_unpaid' });
    expect(businessAccessMessage({ allowed: false, reason: 'first_hire_unpaid' }, 'x')).toBe(FIRST_HIRE_UNPAID_MESSAGE);
    expect(businessCandidateAccess({ ...verified, firstHireRequired: true, firstHirePaidAt: new Date() })).toEqual({ allowed: true, basis: 'verified' });
    expect(businessCandidateAccess({ ...verified, firstHireRequired: false, firstHirePaidAt: null })).toEqual({ allowed: true, basis: 'verified' });
    expect(businessCandidateAccess(verified)).toEqual({ allowed: true, basis: 'verified' });
    // Paused or suspended still wins over the payment.
    expect(businessCandidateAccess({ ...verified, pausedAt: new Date(), firstHireRequired: true, firstHirePaidAt: null })).toEqual({ allowed: false, reason: 'paused' });
  });
});
