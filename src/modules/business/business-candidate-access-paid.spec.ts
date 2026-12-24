import { businessCandidateAccess } from './business-candidate-access';

/** Owner, 21 Dec 2026 (decision 8): a shop that paid but is not field-checked can be booked, with a warning. */
describe('businessCandidateAccess: paid but not field-checked', () => {
  const paidUnchecked = { verificationStatus: 'pending_visit', firstHirePlan: 'starter', firstHireRequired: true, firstHirePaidAt: new Date('2026-12-20') };
  const opt = { allowPaidNotFieldChecked: true };

  it('is refused as before unless the caller asks for it (every other screen keeps today\'s rule)', () => {
    expect(businessCandidateAccess(paidUnchecked)).toEqual({ allowed: false, reason: 'not_verified' });
  });

  it('is allowed, with its own basis, when the caller asks', () => {
    expect(businessCandidateAccess(paidUnchecked, undefined, opt)).toEqual({ allowed: true, basis: 'paid_not_field_checked' });
  });

  it('needs the payment: an unpaid shop stays blocked (₹499 first, then not verified)', () => {
    expect(businessCandidateAccess({ ...paidUnchecked, firstHirePaidAt: null }, undefined, opt)).toEqual({ allowed: false, reason: 'first_hire_unpaid' });
    expect(businessCandidateAccess({ ...paidUnchecked, firstHireRequired: false, firstHirePaidAt: null }, undefined, opt)).toEqual({ allowed: false, reason: 'not_verified' });
  });

  it('never overrides a pause, a suspension or a rejection', () => {
    expect(businessCandidateAccess({ ...paidUnchecked, pausedAt: new Date('2026-12-21') }, undefined, opt)).toEqual({ allowed: false, reason: 'paused' });
    expect(businessCandidateAccess({ ...paidUnchecked, suspendedAt: new Date('2026-12-21') }, undefined, opt)).toEqual({ allowed: false, reason: 'suspended' });
    expect(businessCandidateAccess({ ...paidUnchecked, verificationStatus: 'rejected' }, undefined, opt)).toEqual({ allowed: false, reason: 'not_verified' });
  });

  it('a verified shop keeps its own basis (no warning)', () => {
    expect(businessCandidateAccess({ ...paidUnchecked, verificationStatus: 'verified' }, undefined, opt)).toEqual({ allowed: true, basis: 'verified' });
  });
});
