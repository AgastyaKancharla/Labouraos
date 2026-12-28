import {
  agreementAsksFirstHirePayment,
  firstHireFee,
  firstHireRefundDue,
  guaranteeUpgradeDue,
  isFirstHirePlan,
  normaliseFirstHirePlan,
  planHasGuarantee,
  upfrontFirstHireDue,
} from './first-hire.rules';
import { calculatePlacementFee } from '../../common/money/money';
import { feePlanAtSelectionOn } from './fee-plan-switch';
import { businessAccessMessage, businessCandidateAccess, FIRST_HIRE_UNPAID_MESSAGE } from '../business/business-candidate-access';

/** A business's first hire (owner, 1 Dec 2026): ₹499 by default, or 15% with the guarantee. Money in paise. */
// These tests are for the earlier rules (the business is checked). The rule with no check: no-business-check*.spec.ts.
process.env.BUSINESS_CHECK_REQUIRED = 'on';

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

  it('plans are only "starter" (₹499), "guarantee" (15%, ₹499 now) and "full_at_selection" (15% at selection)', () => {
    expect(isFirstHirePlan('full_at_selection')).toBe(true);
    expect(isFirstHirePlan('starter')).toBe(true);
    expect(isFirstHirePlan('guarantee')).toBe(true);
    expect(isFirstHirePlan('499')).toBe(false);
    expect(isFirstHirePlan(undefined)).toBe(false);
  });

  it('no candidates or interviews until the ₹499 is paid (agreement 1.3); earlier businesses are not asked', () => {
    const verified = { verificationStatus: 'verified', firstHirePlan: 'starter' };
    expect(businessCandidateAccess({ agreements: [], ...verified, firstHireRequired: true, firstHirePaidAt: null })).toEqual({ allowed: false, reason: 'first_hire_unpaid' });
    expect(businessAccessMessage({ allowed: false, reason: 'first_hire_unpaid' }, 'x')).toBe(FIRST_HIRE_UNPAID_MESSAGE);
    expect(businessCandidateAccess({ agreements: [], ...verified, firstHireRequired: true, firstHirePaidAt: new Date() })).toEqual({ allowed: true, basis: 'verified' });
    expect(businessCandidateAccess({ agreements: [], ...verified, firstHireRequired: false, firstHirePaidAt: null })).toEqual({ allowed: true, basis: 'verified' });
    expect(businessCandidateAccess({ agreements: [], ...verified })).toEqual({ allowed: true, basis: 'verified' });
    // Owner, 20 Dec 2026: the "15% at selection" plan is shown candidates with nothing paid; the ₹499 plans still wait.
    const unpaid = { ...verified, firstHireRequired: true, firstHirePaidAt: null };
    expect(businessCandidateAccess({ agreements: [], ...unpaid, firstHirePlan: 'full_at_selection' })).toEqual({ allowed: true, basis: 'verified' });
    expect(businessCandidateAccess({ agreements: [], ...unpaid, firstHirePlan: 'starter' })).toEqual({ allowed: false, reason: 'first_hire_unpaid' });
    expect(businessCandidateAccess({ agreements: [], ...unpaid, firstHirePlan: 'guarantee' })).toEqual({ allowed: false, reason: 'first_hire_unpaid' });
    expect(businessCandidateAccess({ agreements: [], ...unpaid, firstHirePlan: null })).toEqual({ allowed: false, reason: 'first_hire_unpaid' });
    // ...but it is still not shown until verified, paused or suspended.
    expect(businessCandidateAccess({ agreements: [], ...unpaid, firstHirePlan: 'full_at_selection', verificationStatus: 'lead' })).toEqual({ allowed: false, reason: 'not_verified' });
    expect(businessCandidateAccess({ agreements: [], ...unpaid, firstHirePlan: 'full_at_selection', pausedAt: new Date() })).toEqual({ allowed: false, reason: 'paused' });
    expect(businessCandidateAccess({ agreements: [], ...unpaid, firstHirePlan: 'full_at_selection', suspendedAt: new Date('2026-12-01T00:00:00Z') })).toEqual({ allowed: false, reason: 'suspended' });
    // Paused or suspended still wins over the payment.
    expect(businessCandidateAccess({ agreements: [], ...verified, pausedAt: new Date(), firstHireRequired: true, firstHirePaidAt: null })).toEqual({ allowed: false, reason: 'paused' });
  });
});

/** The third plan (owner, 20 Dec 2026): "15% at selection (nothing now)". Money tests (AGENTS.md §9), integer paise. */
describe('First hire plan "full_at_selection" (15% at selection, nothing now)', () => {
  const plan = 'full_at_selection' as const;

  it('is a plan; unknown or empty values read as the ₹499 default', () => {
    expect(isFirstHirePlan(plan)).toBe(true);
    expect(normaliseFirstHirePlan('full_at_selection')).toBe('full_at_selection');
    expect(normaliseFirstHirePlan('guarantee')).toBe('guarantee');
    expect(normaliseFirstHirePlan('starter')).toBe('starter');
    for (const v of [null, undefined, '', 'gold', 15, {}]) expect(normaliseFirstHirePlan(v)).toBe('starter');
    expect(planHasGuarantee('starter')).toBe(false);
    expect(planHasGuarantee('guarantee')).toBe(true);
    expect(planHasGuarantee('full_at_selection')).toBe(true);
    expect(planHasGuarantee(null)).toBe(false);
  });

  it('case 1: ₹20,000, no GST, nothing paid: the whole 15% is due at selection', () => {
    expect(firstHireFee({ plan, salaryPaise: 2_000_000, feePercent: 15, gstPercent: 0, creditPaise: 0 }))
      .toEqual({ placementFee: 300_000, gstAmount: 0, creditPaise: 0, dueNow: 300_000 });
  });

  it('case 2: ₹20,000 with 18% GST: ₹3,000 + ₹540 = ₹3,540', () => {
    expect(firstHireFee({ plan, salaryPaise: 2_000_000, feePercent: 15, gstPercent: 18, creditPaise: 0 }))
      .toEqual({ placementFee: 300_000, gstAmount: 54_000, creditPaise: 0, dueNow: 354_000 });
  });

  it('case 3: a ₹499 paid before the plan was switched counts toward the 15% (never charged twice)', () => {
    expect(firstHireFee({ plan, salaryPaise: 2_000_000, feePercent: 15, gstPercent: 0, creditPaise: 49_900 }))
      .toEqual({ placementFee: 300_000, gstAmount: 0, creditPaise: 49_900, dueNow: 250_100 });
    // Same as the 15% plan with the ₹499 paid: the two plans cost the same once the ₹499 is in.
    expect(firstHireFee({ plan, salaryPaise: 2_000_000, feePercent: 15, gstPercent: 18, creditPaise: 49_900 }).dueNow)
      .toBe(firstHireFee({ plan: 'guarantee', salaryPaise: 2_000_000, feePercent: 15, gstPercent: 18, creditPaise: 49_900 }).dueNow);
    // Fee + GST paid so far plus what is due now is the whole fee and GST, exactly once.
    const r = firstHireFee({ plan, salaryPaise: 2_000_000, feePercent: 15, gstPercent: 18, creditPaise: 49_900 });
    expect(r.creditPaise + r.dueNow).toBe(r.placementFee + r.gstAmount);
  });

  it('case 4: ₹18,333 rounds exactly as calculatePlacementFee, in whole paise', () => {
    const salaryPaise = 1_833_300;
    const fee = calculatePlacementFee(salaryPaise, 15);
    const r = firstHireFee({ plan, salaryPaise, feePercent: 15, gstPercent: 0, creditPaise: 0 });
    expect(r.placementFee).toBe(fee);
    expect(Number.isInteger(r.placementFee) && Number.isInteger(r.dueNow)).toBe(true);
    expect(r.dueNow).toBe(fee);
    expect(fee).toBe(274_995);
    // With GST the total is one rounding of the GST on the already rounded fee.
    const g = firstHireFee({ plan, salaryPaise, feePercent: 15, gstPercent: 18, creditPaise: 0 });
    expect(g.dueNow).toBe(g.placementFee + g.gstAmount);
    expect(Number.isInteger(g.gstAmount)).toBe(true);
  });

  it('never negative: a tiny salary whose fee is below the ₹499 paid', () => {
    expect(firstHireFee({ plan, salaryPaise: 200_000, feePercent: 15, gstPercent: 0, creditPaise: 49_900 }))
      .toEqual({ placementFee: 30_000, gstAmount: 0, creditPaise: 30_000, dueNow: 0 });
  });

  it('a custom fee percent from the signed agreement is used', () => {
    expect(firstHireFee({ plan, salaryPaise: 2_000_000, feePercent: 12, gstPercent: 0, creditPaise: 0 }).dueNow).toBe(240_000);
  });
});

describe('upfrontFirstHireDue: every "₹499 before candidates" gate', () => {
  const paidAt = new Date('2026-12-21T06:00:00Z');
  it('truth table', () => {
    // required, plan, paid → due
    expect(upfrontFirstHireDue({ firstHireRequired: true, firstHirePlan: 'starter', firstHirePaidAt: null })).toBe(true);
    expect(upfrontFirstHireDue({ firstHireRequired: true, firstHirePlan: 'guarantee', firstHirePaidAt: null })).toBe(true);
    expect(upfrontFirstHireDue({ firstHireRequired: true, firstHirePlan: null, firstHirePaidAt: null })).toBe(true);
    expect(upfrontFirstHireDue({ firstHireRequired: true, firstHirePlan: undefined })).toBe(true);
    expect(upfrontFirstHireDue({ firstHireRequired: true, firstHirePlan: 'full_at_selection', firstHirePaidAt: null })).toBe(false);
    expect(upfrontFirstHireDue({ firstHireRequired: true, firstHirePlan: 'starter', firstHirePaidAt: paidAt })).toBe(false);
    expect(upfrontFirstHireDue({ firstHireRequired: true, firstHirePlan: 'guarantee', firstHirePaidAt: paidAt })).toBe(false);
    expect(upfrontFirstHireDue({ firstHireRequired: true, firstHirePlan: 'full_at_selection', firstHirePaidAt: paidAt })).toBe(false);
    expect(upfrontFirstHireDue({ firstHireRequired: false, firstHirePlan: 'starter', firstHirePaidAt: null })).toBe(false);
    expect(upfrontFirstHireDue({ firstHireRequired: null, firstHirePlan: 'guarantee', firstHirePaidAt: null })).toBe(false);
    expect(upfrontFirstHireDue({ firstHirePlan: 'starter' })).toBe(false);
  });
});

describe('FEE_PLAN_AT_SELECTION server switch', () => {
  it('is on by default and for "on"; off for off, false, 0, no (any case)', () => {
    expect(feePlanAtSelectionOn({} as NodeJS.ProcessEnv)).toBe(true);
    expect(feePlanAtSelectionOn({ FEE_PLAN_AT_SELECTION: '' } as NodeJS.ProcessEnv)).toBe(true);
    expect(feePlanAtSelectionOn({ FEE_PLAN_AT_SELECTION: 'on' } as NodeJS.ProcessEnv)).toBe(true);
    for (const v of ['off', 'OFF', ' off ', 'false', '0', 'no']) expect(feePlanAtSelectionOn({ FEE_PLAN_AT_SELECTION: v } as NodeJS.ProcessEnv)).toBe(false);
  });
});
