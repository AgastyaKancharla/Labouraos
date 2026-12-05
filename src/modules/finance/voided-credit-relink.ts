import { Prisma } from '@prisma/client';

/**
 * Codex on #276 (P1, 5 Dec 2026): when the CEO voids a matched statement credit (its UTR was typed
 * wrongly), the payment keeps its confirmation with no bank line. The real line, typed in again,
 * must go back to that payment — never be taken as a second payment (a duplicate ₹499 refund) or
 * an "already paid" mismatch. This is the one rule both paths use: the reference match when the
 * line is added, and Finance's hand link on Match.
 */

type Db = {
  bankCredit: {
    findFirst: (args: Prisma.BankCreditFindFirstArgs) => Promise<{ id: string } | null>;
    updateMany: (args: Prisma.BankCreditUpdateManyArgs) => Promise<{ count: number }>;
  };
  payment: { updateMany: (args: Prisma.PaymentUpdateManyArgs) => Promise<{ count: number }> };
  reviewFlag: {
    findMany: (args: Prisma.ReviewFlagFindManyArgs) => Promise<{ id: string }[]>;
    updateMany: (args: Prisma.ReviewFlagUpdateManyArgs) => Promise<{ count: number }>;
  };
};

/**
 * Whether a payment is waiting for its real bank line: confirmed (succeeded), a credit matched to it
 * was voided, and no live credit is matched to it now.
 */
export async function waitingForRealLine(db: unknown, payment: { id: string; status: string }): Promise<boolean> {
  if (payment.status !== 'succeeded') return false;
  const d = db as Partial<Db>;
  if (!d.bankCredit?.findFirst) return false;
  const [voided, live] = await Promise.all([
    d.bankCredit.findFirst({ where: { status: 'void', voidedMatchedPaymentId: payment.id }, select: { id: true } }),
    d.bankCredit.findFirst({ where: { matchedPaymentId: payment.id }, select: { id: true } }),
  ]);
  return Boolean(voided) && !live;
}

/**
 * Link an unmatched credit to the payment whose credit was voided: the credit becomes matched, the
 * payment carries the real UTR, and the "matched credit voided" flag closes. No payment is created
 * and the payment's confirmation is not changed. Returns false when the credit or payment changed.
 */
export async function relinkToVoidedPayment(
  db: unknown,
  input: { creditId: string; paymentId: string; bankUtr: string; actorId: string | null; now: Date },
): Promise<boolean> {
  const d = db as Db;
  const claimed = await d.bankCredit.updateMany({
    where: { id: input.creditId, status: 'unmatched', matchedPaymentId: null },
    data: { status: 'matched', matchedPaymentId: input.paymentId },
  });
  if (claimed.count !== 1) return false;
  await d.payment.updateMany({ where: { id: input.paymentId, status: 'succeeded' }, data: { bankUtr: input.bankUtr } });
  const flagWhere: Prisma.ReviewFlagWhereInput = {
    kind: 'payment_mismatch',
    status: 'open',
    OR: [
      { subjectType: 'payment', subjectId: input.paymentId, details: { path: ['reason'], equals: 'matched_credit_voided' } },
      { subjectType: 'bank_credit', subjectId: input.creditId },
    ],
  };
  const open = (await d.reviewFlag.findMany({ where: flagWhere, select: { id: true } })) ?? [];
  if (open.length) {
    await d.reviewFlag.updateMany({
      where: { id: { in: open.map((f) => f.id) } },
      data: { status: 'resolved', resolution: `Real bank line linked (UTR ${input.bankUtr})`, resolvedAt: input.now, resolvedByStaffId: input.actorId },
    });
  }
  return true;
}
