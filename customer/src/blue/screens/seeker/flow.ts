import type { SeekerPay } from '../../data/useSeekerPay';
import { replace, type ScreenName } from '../../nav';

/** Terms ticked on J20d while the app is open: the payment request (which accepts them) is only made after that. */
let agreedFor: string | null = null;
export const agreeTerms = (profileId: string): void => {
  agreedFor = profileId;
};
export const hasAgreed = (profileId: string): boolean => agreedFor === profileId;

/**
 * The page that comes next (today's order, plan 2.3): terms, selfie, payment, ID check, then the application goes.
 * Null while the server has not said where this person stands.
 */
export function nextPage(pay: Pick<SeekerPay, 'stage' | 'page'>, profileId: string): ScreenName | null {
  const { stage } = pay;
  if (!stage || stage === 'code') return null;
  if (stage === 'permission') return 'J20d-BeforeYouPay';
  if (stage === 'selfie') return hasAgreed(profileId) ? 'J25-Selfie' : 'J20d-BeforeYouPay';
  if (stage === 'pay') return hasAgreed(profileId) ? 'J20b-PayPopup' : 'J20d-BeforeYouPay';
  return pay.page;
}

export function goNext(page: ScreenName | null, job: string | undefined): void {
  if (page) replace(page, { job });
}
