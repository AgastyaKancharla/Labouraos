/**
 * Owner, 22 Dec 2026: a job seeker on the call-centre link first pays Rs 99 (the Rs 499 is Rs 99 now and the rest later).
 * The "Rs 99 payment link" is the payment link with this amount on it; the Rs 499 payment link is unchanged.
 */
export const FIRST_PAYMENT_PAISE = 9900;

/** The Rs 99 amount a link carries, or null for every other link. */
export function firstPaymentPaiseOf(metadata: unknown): number | null {
  const value = metadata && typeof metadata === 'object' ? (metadata as { firstPaymentPaise?: unknown }).firstPaymentPaise : undefined;
  return value === FIRST_PAYMENT_PAISE ? FIRST_PAYMENT_PAISE : null;
}

/**
 * Switch terms_two_part: which "Your payment" box a registration link gets. The Rs 99 link carries firstPaymentPaise, the free
 * call-centre link (registrationOnly) asks for no money, every other link is the full Rs 499.
 */
export type RegistrationPaymentKind = 'first_part' | 'full' | 'consent_only';

export function registrationPaymentKindOf(metadata: unknown): RegistrationPaymentKind {
  if (firstPaymentPaiseOf(metadata) !== null) return 'first_part';
  const registrationOnly = metadata && typeof metadata === 'object' && (metadata as { registrationOnly?: unknown }).registrationOnly === true;
  return registrationOnly ? 'consent_only' : 'full';
}
