import { upfrontFirstHireDue } from '../first-hire/first-hire.rules';
import { businessCheckRequired } from './business-check-switch';

/**
 * Whether a business may be shown candidates and have interviews booked.
 *
 * Owner, 27 Dec 2026 (BUSINESS_CHECK_REQUIRED off, the default): the only gate is that the owner signed the business agreement;
 * a suspended (or paused) business, a turned-down one and a possible match with a permanent ban stay blocked. No visit, approval
 * or ₹499 is needed first. Everything below is the earlier rule, which BUSINESS_CHECK_REQUIRED=on brings back.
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
  /**
   * 27 Dec 2026: the signed agreements (any one is enough; load them with SIGNED_AGREEMENT). A REQUIRED key so TypeScript finds
   * every caller; a list that was not loaded counts as not signed.
   */
  agreements: ReadonlyArray<unknown> | undefined;
  /** The automatic check's reasons: how a possible match with a permanent ban is recorded (heldForPermanentBan). */
  autoCheckReasons?: unknown;
  /** The Laboura app's shop check: `failed` is staff saying no on the call. */
  appCheckStatus?: string | null;
}

/** Add to a business include or select so businessCandidateAccess can see whether the owner signed. */
export const SIGNED_AGREEMENT = { agreements: { take: 1, select: { id: true } } } as const;

export type BusinessCandidateAccess =
  | { allowed: true; basis: 'verified' | 'in_person_onboarding' | 'field_verified' | 'paid_not_field_checked' | 'agreement_signed' }
  | { allowed: false; reason: 'paused' | 'not_verified' | 'suspended' | 'first_hire_unpaid'; unsigned?: true };

export const AGREEMENT_NOT_SIGNED_MESSAGE = 'The owner must sign the Laboura business agreement first';

/** The auto check's words for a ban match (business-auto-check.ts `not_blocked`; app-shop-check stores the same). */
export const BAN_MATCH_WORDS = 'permanent ban';

/** Held for a person because the business matches a permanent ban: it waits in pending_tl_check with that reason recorded. */
export function heldForPermanentBan(business: Pick<BusinessCandidateAccessInput, 'verificationStatus' | 'autoCheckReasons'>): boolean {
  if (business.verificationStatus !== 'pending_tl_check' || !Array.isArray(business.autoCheckReasons)) return false;
  return (business.autoCheckReasons as Array<{ code?: unknown; ok?: unknown; detail?: unknown } | null>).some(
    (r) => r?.code === 'not_blocked' && r.ok === false && String(r.detail ?? '').includes(BAN_MATCH_WORDS),
  );
}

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
  if (access.unsigned) return AGREEMENT_NOT_SIGNED_MESSAGE;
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
  if (!businessCheckRequired()) return accessOnSignature(business);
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

/** The 27 Dec 2026 rule, after suspension and pause: turned down or possibly banned is blocked; else the signature decides. */
function accessOnSignature(business: BusinessCandidateAccessInput): BusinessCandidateAccess {
  // Verified already (every way of verifying needs the signature): as before.
  if (business.verificationStatus === 'verified') return { allowed: true, basis: 'verified' };
  if (business.verificationStatus === 'rejected' || business.appCheckStatus === 'failed' || heldForPermanentBan(business)) {
    return { allowed: false, reason: 'not_verified' };
  }
  if (business.agreements?.length) return { allowed: true, basis: 'agreement_signed' };
  // What the earlier rule already allowed stays allowed (a shop visit that carried the signature).
  if (business.verificationStatus === 'pending_tl_check' && business.inPersonOnboardedAt) return { allowed: true, basis: 'in_person_onboarding' };
  if (business.verificationStatus === 'pending_tl_check' && business.fieldVerifiedAt) return { allowed: true, basis: 'field_verified' };
  return { allowed: false, reason: 'not_verified', unsigned: true };
}

/**
 * 27 Dec 2026: true when the business check is off and this business's owner has signed, so nothing about checking it is left to
 * do. For status words, trackers and check lists; the access itself is businessCandidateAccess.
 */
export function noCheckLeft(business: Pick<BusinessCandidateAccessInput, 'verificationStatus' | 'autoCheckReasons' | 'appCheckStatus'>, signed: boolean): boolean {
  return !businessCheckRequired() && signed && business.verificationStatus !== 'rejected' && business.appCheckStatus !== 'failed' && !heldForPermanentBan(business);
}

/** Whether a person still has to check this business: in pending_tl_check, and (with the check off) only for a ban match. */
export function waitsForBusinessCheck(business: Pick<BusinessCandidateAccessInput, 'verificationStatus' | 'autoCheckReasons'>): boolean {
  return business.verificationStatus === 'pending_tl_check' && (businessCheckRequired() || heldForPermanentBan(business));
}
