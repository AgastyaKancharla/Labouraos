/**
 * Owner, 22 Dec 2026: a job seeker's Rs 499 can be taken in two parts (runtime switch `two_part_fee`): Rs 99 first (the
 * "first payment", an activation payment of PricingPolicy.firstPaymentPaise) and Rs 400 (the fee less the first payment) later, when the job is finalised, sent by the agent with one button.
 *
 * The Rs 400 is its own kind of payment ("activation_balance"), never an activation payment. Everything that starts, extends or shows
 * the 30 days looks at activation payments only, so the balance can never restart the clock: the 30 days start on the day the Rs 99
 * is received. Money-in lists, GST and receipts count it by its type, and a refund gives back what was really received.
 */
export const TWO_PART_FEE_SWITCH = 'two_part_fee';
export const BALANCE_PAYMENT_TYPE = 'activation_balance';
/** Label shown to staff for this kind of payment. */
export const BALANCE_PAYMENT_LABEL = 'balance';

const RECEIVED = ['succeeded', 'completed'];

interface PaymentLike {
  jobSeekerId?: string | null;
  type: string;
  status: string;
  amount: number;
  createdAt: Date;
}

/**
 * What a job seeker really paid for one guarantee: his activation payment plus every Rs 400 balance received after it was made
 * (an earlier cycle's balance, before a refund and a new payment, never counts). With no balance this is the activation amount, as before.
 */
export function paidInTotalPaise(activation: { amount: number; createdAt: Date; jobSeekerId?: string | null }, payments: readonly PaymentLike[]): number {
  let total = activation.amount;
  for (const p of payments) {
    // A list that holds several people's payments counts only this person's balance.
    if (activation.jobSeekerId && p.jobSeekerId && p.jobSeekerId !== activation.jobSeekerId) continue;
    if (p.type === BALANCE_PAYMENT_TYPE && RECEIVED.includes(p.status) && p.createdAt.getTime() >= activation.createdAt.getTime()) total += p.amount;
  }
  return total;
}

interface PaymentReader {
  payment: { findMany?: (args: never) => unknown };
}

/**
 * The same total for one job seeker, read from the database: his activation payment plus the Rs 400 balance received after it.
 * Used where a refund amount, or the money at stake, is worked out from one activation payment.
 */
export async function paidInTotalFor(db: unknown, jobSeekerId: string, activation: { amount: number; createdAt: Date }): Promise<number> {
  const reader = db as PaymentReader & { payment: { findMany: (args: unknown) => Promise<PaymentLike[]> } };
  if (typeof reader.payment?.findMany !== 'function') return activation.amount;
  const rows = await reader.payment.findMany({
    where: { jobSeekerId, type: BALANCE_PAYMENT_TYPE, status: { in: RECEIVED }, createdAt: { gte: activation.createdAt } },
    select: { type: true, status: true, amount: true, createdAt: true },
  });
  return paidInTotalPaise(activation, Array.isArray(rows) ? rows : []);
}
