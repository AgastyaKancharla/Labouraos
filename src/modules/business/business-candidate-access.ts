import { upfrontFirstHireDue } from '../first-hire/first-hire.rules';

/**
 * Whether a business may be shown candidates and have interviews booked.
 *
 * Master Guide, "A new business that calls in" (decided 9 Nov):
 * - No candidate is shown until the verification visit is done and a Team Lead
 *   has approved it (`verified`).
 * - A business a field agent onboards **in person** (GPS check, live storefront
 *   photo, contact person signs the agreement by OTP) can be shown candidates
 *   and have interviews booked straight away, in the same visit. It waits in
 *   `pending_tl_check` for the Team Lead's same-day review.
 * - The Team Lead can **pause** it if something is wrong; a paused business is
 *   shown no candidates and gets no new interviews until it is unpaused.
 * - 21 Nov: a business a field agent **verified** at the shop (the verification
 *   visit done with GPS, live photos and the owner's code, and the agreement
 *   signed: `fieldVerifiedAt`) shows candidates straight away too, the same as
 *   in-person onboarding, while it waits in `pending_tl_check`.
 */
export interface BusinessCandidateAccessInput {
  verificationStatus: string | null;
  inPersonOnboardedAt?: Date | null;
  /** 21 Nov: the field agent's verification visit and the signed agreement are done. */
  fieldVerifiedAt?: Date | null;
  pausedAt?: Date | null;
  /** D6 (rev 176): suspended by the CEO until suspendedUntil, or for good when that is empty. */
  suspendedAt?: Date | null;
  suspendedUntil?: Date | null;
  /** 1 Dec 2026: on agreement v1.3 the ₹499 first-hire payment comes before any candidate. */
  firstHireRequired?: boolean | null;
  firstHirePaidAt?: Date | null;
  /**
   * 20 Dec 2026: a REQUIRED key (not optional) so TypeScript finds every caller: on "full_at_selection" nothing is paid
   * before candidates (see upfrontFirstHireDue).
   */
  firstHirePlan: string | null | undefined;
}

export type BusinessCandidateAccess =
  | { allowed: true; basis: 'verified' | 'in_person_onboarding' | 'field_verified' | 'paid_not_field_checked' }
  | { allowed: false; reason: 'paused' | 'not_verified' | 'suspended' | 'first_hire_unpaid' };

export const BUSINESS_PAUSED_MESSAGE =
  'This business is paused by the Team Lead: no candidates or interviews until it is unpaused';

export const BUSINESS_SUSPENDED_MESSAGE =
  'This business is suspended by the CEO: no new vacancies, candidates or interviews while it lasts';

export const FIRST_HIRE_UNPAID_MESSAGE =
  'The business pays the ₹499 first-hire payment first: no candidates or interviews until it is paid';

/** D6: suspended now (a 30–90 day suspension ends by itself at suspendedUntil). */
export function isBusinessSuspended(business: Pick<BusinessCandidateAccessInput, 'suspendedAt' | 'suspendedUntil'>, now: Date = new Date()): boolean {
  if (!business.suspendedAt) return false;
  return !business.suspendedUntil || business.suspendedUntil.getTime() > now.getTime();
}

/** The message for a refused access, so every screen says the same thing. */
export function businessAccessMessage(access: BusinessCandidateAccess, notVerified: string): string {
  if (access.allowed) return '';
  if (access.reason === 'suspended') return BUSINESS_SUSPENDED_MESSAGE;
  if (access.reason === 'paused') return BUSINESS_PAUSED_MESSAGE;
  if (access.reason === 'first_hire_unpaid') return FIRST_HIRE_UNPAID_MESSAGE;
  return notVerified;
}

/**
 * Owner, 21 Dec 2026 (decision 8): "a shop that paid but is not field-checked yet: yes, we can book job seekers there,
 * with a warning". Only the booking screens ask for it (`allowPaidNotFieldChecked`); every other caller keeps today's rule.
 */
export interface BusinessCandidateAccessOptions {
  allowPaidNotFieldChecked?: boolean;
}

/** Shown to the person booking, and recorded in the audit, when the shop paid but the field check is not done. */
export const NOT_FIELD_CHECKED_WARNING =
  'This shop has paid the ₹499 but our field visit is not done yet. You can still book, but the job seeker goes to a shop we have not checked.';

export function businessCandidateAccess(
  business: BusinessCandidateAccessInput,
  now: Date = new Date(),
  options: BusinessCandidateAccessOptions = {},
): BusinessCandidateAccess {
  if (isBusinessSuspended(business, now)) return { allowed: false, reason: 'suspended' };
  if (business.pausedAt) return { allowed: false, reason: 'paused' };
  if (upfrontFirstHireDue(business)) return { allowed: false, reason: 'first_hire_unpaid' };
  if (business.verificationStatus === 'verified') return { allowed: true, basis: 'verified' };
  if (business.verificationStatus === 'pending_tl_check' && business.inPersonOnboardedAt) {
    return { allowed: true, basis: 'in_person_onboarding' };
  }
  if (business.verificationStatus === 'pending_tl_check' && business.fieldVerifiedAt) {
    return { allowed: true, basis: 'field_verified' };
  }
  // Paid, never paused or suspended (checked above), not turned down by the Team Lead: warned, not blocked.
  if (options.allowPaidNotFieldChecked && business.firstHirePaidAt && business.verificationStatus !== 'rejected') {
    return { allowed: true, basis: 'paid_not_field_checked' };
  }
  return { allowed: false, reason: 'not_verified' };
}
