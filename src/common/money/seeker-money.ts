import { seekerPayState, type PayGatePayment, type SeekerPayState } from './pay-gates';
import { BALANCE_PAYMENT_TYPE, paidInTotalPaise } from './two-part-fee';
import { FIRST_PAYMENT_PAISE } from '../../modules/consent/first-payment';

/**
 * The money a job seeker's own Home in the Laboura app shows: what was received, what is left of the fee, and the open Rs 400
 * request if staff made one. Read-only; nothing here charges or changes a rule. The app never works out an amount itself.
 */
export interface SeekerMoneyPayment extends PayGatePayment {
  id: string;
  expectedAmountPaise?: number | null;
  confirmedAt?: Date | null;
}

export interface SeekerMoneyView {
  state: SeekerPayState;
  feePaise: number;
  paidPaise: number;
  /** Only after a first payment. Never set for someone who paid nothing: Home names no fee to them. */
  leftPaise: number;
  paidAt: Date | null;
  balanceRequest: { paymentId: string; amountPaise: number } | null;
}

export function seekerMoneyView(
  seeker: { status?: string | null; paymentReceivedAt?: Date | null },
  payments: readonly SeekerMoneyPayment[],
  feePaise: number,
  /** PricingPolicy: today's first payment and every price it has had. The default is the Rs 99 it starts from. */
  first: { paise: number; prices: readonly number[] } = { paise: FIRST_PAYMENT_PAISE, prices: [FIRST_PAYMENT_PAISE] },
): SeekerMoneyView {
  const state = seekerPayState(seeker, payments, first.prices);
  if (state === 'unpaid') return { state, feePaise, paidPaise: 0, leftPaise: 0, paidAt: null, balanceRequest: null };
  const activation = payments
    .filter((p) => (p.type === 'activation' || p.type === 'reactivation') && (p.status === 'succeeded' || p.status === 'completed'))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  // A payment date with no payment row (recorded by hand) counts as paid in full, as seekerPayState says.
  if (!activation) return { state, feePaise, paidPaise: feePaise, leftPaise: 0, paidAt: null, balanceRequest: null };
  // Only a request made after this payment: an earlier cycle's (before a refund) is never offered.
  const open = state === 'first'
    ? payments
      .filter((p) => p.type === BALANCE_PAYMENT_TYPE && p.status === 'pending' && p.createdAt.getTime() >= activation.createdAt.getTime())
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]
    : undefined;
  return {
    state,
    feePaise,
    paidPaise: paidInTotalPaise(activation, payments),
    leftPaise: state === 'first' ? feePaise - first.paise : 0,
    paidAt: activation.confirmedAt ?? null,
    balanceRequest: open ? { paymentId: open.id, amountPaise: open.expectedAmountPaise ?? open.amount } : null,
  };
}
