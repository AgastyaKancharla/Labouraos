/**
 * Owner, 22 Dec 2026: a job seeker on the call-centre link first pays the first part of the registration fee (₹99) and the
 * rest later. A registration link that asks for money carries what it asks: `payKind` and `amountPaise`, frozen when it was
 * sent (PricingPolicy.firstPaymentPaise / activationFeePaise). Links sent before 28 Dec 2026 carry `firstPaymentPaise` only.
 */
/**
 * The default of PricingPolicy.firstPaymentPaise (Rs 99). The legal texts fall back to it when no value is given; amounts
 * asked or charged always come from PricingPolicy.
 */
export const FIRST_PAYMENT_PAISE = 9900;

export type LinkPayKind = 'first' | 'full';

type LinkMoney = { payKind?: unknown; amountPaise?: unknown; firstPaymentPaise?: unknown; registrationOnly?: unknown };

const fields = (metadata: unknown): LinkMoney => (metadata && typeof metadata === 'object' ? (metadata as LinkMoney) : {});
const paise = (value: unknown): number | null => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null);

/** The first-payment amount a link carries, or null for every other link. */
export function firstPaymentPaiseOf(metadata: unknown): number | null {
  const m = fields(metadata);
  if (m.payKind === 'first') return paise(m.amountPaise);
  if (m.payKind === 'full') return null;
  return paise(m.firstPaymentPaise);
}

/** What this link asks to be paid, or undefined for a link with no frozen amount (the current fee is asked). */
export function linkAmountPaiseOf(metadata: unknown): number | undefined {
  const m = fields(metadata);
  return (m.payKind === 'full' ? paise(m.amountPaise) : firstPaymentPaiseOf(metadata)) ?? undefined;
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
