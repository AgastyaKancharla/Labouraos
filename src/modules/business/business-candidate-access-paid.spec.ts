import { businessCandidateAccess } from './business-candidate-access';

/** Owner, 21 Dec 2026 (decision 8): a shop that paid but is not field-checked can be booked, with a warning. */
// These tests are for the earlier rules (the business is checked). The rule with no check: no-business-check*.spec.ts.
process.env.BUSINESS_CHECK_REQUIRED = 'on';

describe('businessCandidateAccess: paid but not field-checked', () => {
  const paidUnchecked = { verificationStatus: 'pending_visit', firstHirePlan: 'starter', firstHireRequired: true, firstHirePaidAt: new Date('2026-12-20') };
  const opt = { allowPaidNotFieldChecked: true };

  it('is refused as before unless the caller asks for it (every other screen keeps today\'s rule)', () => {
    expect(businessCandidateAccess({ agreements: [], ...paidUnchecked })).toEqual({ allowed: false, reason: 'not_verified' });
  });

  it('is allowed, with its own basis, when the caller asks', () => {
    expect(businessCandidateAccess({ agreements: [], ...paidUnchecked }, undefined, opt)).toEqual({ allowed: true, basis: 'paid_not_field_checked' });
  });

  it('needs the payment: an unpaid shop stays blocked (₹499 first, then not verified)', () => {
    expect(businessCandidateAccess({ agreements: [], ...paidUnchecked, firstHirePaidAt: null }, undefined, opt)).toEqual({ allowed: false, reason: 'first_hire_unpaid' });
    expect(businessCandidateAccess({ agreements: [], ...paidUnchecked, firstHireRequired: false, firstHirePaidAt: null }, undefined, opt)).toEqual({ allowed: false, reason: 'not_verified' });
  });

  it('never overrides a pause, a suspension or a rejection', () => {
    expect(businessCandidateAccess({ agreements: [], ...paidUnchecked, pausedAt: new Date('2026-12-21') }, undefined, opt)).toEqual({ allowed: false, reason: 'paused' });
    expect(businessCandidateAccess({ agreements: [], ...paidUnchecked, suspendedAt: new Date('2026-12-21') }, undefined, opt)).toEqual({ allowed: false, reason: 'suspended' });
    expect(businessCandidateAccess({ agreements: [], ...paidUnchecked, verificationStatus: 'rejected' }, undefined, opt)).toEqual({ allowed: false, reason: 'not_verified' });
  });

  it('a verified shop keeps its own basis (no warning)', () => {
    expect(businessCandidateAccess({ agreements: [], ...paidUnchecked, verificationStatus: 'verified' }, undefined, opt)).toEqual({ allowed: true, basis: 'verified' });
  });
});
