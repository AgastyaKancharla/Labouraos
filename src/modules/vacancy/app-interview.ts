/** An interview both sides fixed in the Laboura app (interview.service.ts bookFromApp writes this source). */
export const APP_INTERVIEW_SOURCE = 'laboura_app';

/**
 * True when the job seeker may see the business and its address: the details message went out, or the interview was fixed in
 * the app, where both had paid before it was fixed and the match already shows them.
 */
export function businessDetailsShown(interview: { businessDetailsSentAt: Date | null; suitabilitySnapshot?: unknown }): boolean {
  if (interview.businessDetailsSentAt) return true;
  const snapshot = interview.suitabilitySnapshot;
  return !!snapshot && typeof snapshot === 'object' && (snapshot as { source?: unknown }).source === APP_INTERVIEW_SOURCE;
}
