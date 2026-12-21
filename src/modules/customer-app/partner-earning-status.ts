/**
 * One referral payout as a partner sees it in the app (Earnings, Home, My people, the chat bot).
 * `failed`: the bank refused the UPI transfer and Finance marked it failed (partner test, 21 Dec 2026).
 * It is still owed: shown as "Payment failed — check your UPI details" with its amount, never hidden,
 * and it goes back to `approved` when Finance retries it (one payment row, so never counted twice).
 */
export type EarningStatus = 'due' | 'approved' | 'paid' | 'failed';

export const PAID_PAYOUT_STATUSES = ['succeeded', 'completed'];

/** Payouts that will never be paid (not shown). A failed payout is not one of them. */
export const DROPPED_PAYOUT_STATUSES = ['rejected', 'cancelled', 'reversed'];

export function earningStatus(status: string): EarningStatus {
  if (PAID_PAYOUT_STATUSES.includes(status)) return 'paid';
  if (status === 'failed') return 'failed';
  if (['approved', 'processing'].includes(status)) return 'approved';
  return 'due';
}
