import { BALANCE_PAYMENT_TYPE } from './two-part-fee';

/**
 * Owner, 22 Dec 2026 (runtime switch `pay_before_interview`): who may be booked, who may be told the business's details, and when
 * phone numbers may be exchanged. Everything here is pure and read-only: the server and the web screens read the same words.
 *
 *  1. A job seeker who has not paid is still SHOWN in Matches (so staff see him) but is not bookable and not sent to a business.
 *     Paying at least the Rs 99 first payment makes him bookable.
 *  2. The business's name, address and contact person go to the job seeker only after he has paid the Rs 400 balance (or the full Rs 499).
 *  3. Phone numbers are exchanged only when BOTH sides have paid: the job seeker (99 then 400, or 499) and the business (its own first
 *     fee / plan step). The Rs 400 and the business payment are not linked to each other in any other way.
 *
 * Staff never see rupee totals here: only these three states.
 */
export const PAY_GATES_SWITCH = 'pay_before_interview';

/** unpaid: nothing received. first: the Rs 99 (or any part short of the full fee). full: Rs 99 + Rs 400, or the whole Rs 499. */
export type SeekerPayState = 'unpaid' | 'first' | 'full';

export const SEEKER_UNPAID_REASON = 'This job seeker has not paid yet. Send the Rs 99 payment link first: only people who paid can be booked or sent to a business.';
export const BUSINESS_DETAILS_HELD_REASON = 'The business name, address and contact go to the job seeker after he pays the Rs 400 balance.';
export const NUMBERS_SEEKER_UNPAID_REASON = 'Phone numbers are shared only when both sides have paid: the job seeker has not paid the Rs 400 balance yet.';
export const NUMBERS_BUSINESS_UNPAID_REASON = 'Phone numbers are shared only when both sides have paid: the business has not paid its fee yet.';

const RECEIVED = ['succeeded', 'completed'];
const ACTIVATION_TYPES = ['activation', 'reactivation'];

export interface PayGatePayment {
  type: string;
  status: string;
  amount: number;
  createdAt: Date;
  /** For refunds: the payment given back, when known. */
  refundsPaymentId?: string | null;
  id?: string;
}

/**
 * The state of one job seeker from his payments. His latest received activation payment decides: a Rs 99 first payment is `first`
 * until a Rs 400 balance received after it makes it `full`; any other received activation amount is the full fee. A refund of that
 * payment (or a refunded account) puts him back to `unpaid`. A record with a payment date but no payment row at all counts as `full`.
 */
export function seekerPayState(seeker: { status?: string | null; paymentReceivedAt?: Date | null }, payments: readonly PayGatePayment[], firstPaymentPrices: readonly number[]): SeekerPayState {
  if (seeker.status === 'refunded') return 'unpaid';
  const activations = payments
    .filter((p) => ACTIVATION_TYPES.includes(p.type) && RECEIVED.includes(p.status))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const latest = activations[0];
  // An older record with the payment date set but no payment row (recorded by hand): treated as paid in full, never held back.
  if (!latest) return seeker.paymentReceivedAt && !payments.some((p) => p.type === 'refund') ? 'full' : 'unpaid';
  const refunded = payments.some((p) => p.type === 'refund' && !['rejected', 'cancelled', 'failed'].includes(p.status)
    && (p.refundsPaymentId ? p.refundsPaymentId === latest.id : p.createdAt.getTime() >= latest.createdAt.getTime()));
  if (refunded) return 'unpaid';
  if (!firstPaymentPrices.includes(latest.amount)) return 'full';
  const balance = payments.some((p) => p.type === BALANCE_PAYMENT_TYPE && RECEIVED.includes(p.status) && p.createdAt.getTime() >= latest.createdAt.getTime());
  return balance ? 'full' : 'first';
}

/** Why a job seeker cannot be booked or sent to a business, in plain words, or null when payment is no obstacle. */
export function whyNotBookable(state: SeekerPayState): string | null {
  return state === 'unpaid' ? SEEKER_UNPAID_REASON : null;
}

/** May the business's name, address and contact person be sent to the job seeker now? (Only a job seeker who paid the full Rs 499.) */
export function businessDetailsMayGo(state: SeekerPayState): boolean {
  return state === 'full';
}

/** Why the business details are held, or null when they may go. */
export function whyDetailsHeld(state: SeekerPayState): string | null {
  return businessDetailsMayGo(state) ? null : BUSINESS_DETAILS_HELD_REASON;
}

/** Why phone numbers may not be exchanged yet, or null when both sides have paid. */
export function whyNumbersHeld(state: SeekerPayState, businessPaid: boolean): string | null {
  if (state !== 'full') return NUMBERS_SEEKER_UNPAID_REASON;
  if (!businessPaid) return NUMBERS_BUSINESS_UNPAID_REASON;
  return null;
}

/** What the screens get for one person: paid/unpaid states and words only, never an amount. */
export interface PayGateView {
  /** The switch is on. */
  on: boolean;
  state: SeekerPayState;
  /** Why he cannot be booked (null when he can, or when the switch is off). */
  reason: string | null;
}

export function payGateView(on: boolean, state: SeekerPayState): PayGateView {
  return { on, state, reason: on ? whyNotBookable(state) : null };
}
