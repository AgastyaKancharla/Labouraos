/**
 * Owner, 19 Dec 2026 ("minimum one is also fine, without nothing is also fine … the moment they save it … business also
 * should get into the pool" and "What do you mean by draft? … no OTP"). With BUSINESS_QUICK_ONBOARDING=on, a business that
 * staff save on a call or a shop visit:
 *   - needs no documents and no owner photos: its link is sign → pay (no "Owner ID and proofs" step),
 *   - passes the automatic check when the owner signs, unless it is a duplicate or blocked,
 *   - gets the vacancies typed on its form open at once (no draft, no owner code).
 * Customer-app sign-ups and households hiring help keep their own checks. Unset or anything else: as before.
 */
export const BUSINESS_QUICK_ONBOARDING_ENV = 'BUSINESS_QUICK_ONBOARDING';

export function quickOnboardingOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env[BUSINESS_QUICK_ONBOARDING_ENV] ?? '').trim().toLowerCase() === 'on';
}

/** A business staff saved (on a call or a shop visit), as opposed to a customer-app sign-up. */
export function savedByStaff(leadChannel: string | null | undefined): boolean {
  return leadChannel === 'phone_call' || leadChannel === 'field_visit';
}
