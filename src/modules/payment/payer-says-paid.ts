import type { PrismaService } from '../../common/prisma/prisma.service';

/**
 * 21 Dec 2026 (job seeker scenario test, problem 5): a job seeker who paid in his UPI app but did not type
 * the 12-digit reference was sent back to pay ₹499 again by Home, Payments and the chat bot. His own
 * "I have paid" tap (the app's payment step, or "Yes, I paid" in the chat) is now saved on the request
 * (`Payment.payerSaidPaidAt`). It is NEVER proof of payment (§6: only the bank confirms money): for this
 * long the app says "Checking your payment" instead of "Pay ₹499", and then asks again.
 */
export const PAYER_SAYS_PAID_WINDOW_MS = 24 * 60 * 60 * 1000;

/** He says he paid: a UPI reference typed (any time), or the "I have paid" tap within the last 24 hours. */
export function payerSaysPaid(
  payment: { status: string; payerUtrHint?: string | null; payerSaidPaidAt?: Date | null },
  now: Date,
): boolean {
  if (payment.status !== 'pending') return false;
  if (payment.payerUtrHint) return true;
  const at = payment.payerSaidPaidAt;
  return Boolean(at && now.getTime() - at.getTime() < PAYER_SAYS_PAID_WINDOW_MS);
}

/**
 * Saves the tap on a pending UPI request (the latest tap counts, so a new tap opens a new 24 hours).
 * Changes nothing else: no status, no money, no hits. A request that is no longer pending is left alone.
 */
export async function recordPayerSaysPaid(prisma: PrismaService, paymentId: string, now: Date): Promise<boolean> {
  const saved = await prisma.payment.updateMany({
    where: { id: paymentId, status: 'pending', method: 'upi_direct' },
    data: { payerSaidPaidAt: now },
  });
  return saved.count === 1;
}
