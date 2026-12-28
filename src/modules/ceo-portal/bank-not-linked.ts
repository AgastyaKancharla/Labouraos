import { PrismaService } from '../../common/prisma/prisma.service';
import { FIRST_HIRE_OUTSIDE_CONFIRMED_BY } from '../first-hire/first-hire.rules';
import { RECEIVED_STATUSES } from './ceo-common';

/**
 * "Bank money not linked yet" (owner, 27 Dec 2026): money Finance typed in from the bank statement that is not tied to any
 * person or business yet. It is real money in the bank, but "Revenue" cannot show it until it is linked, so Home, Money and
 * Finance's own Money today all show it beside Revenue. One count and one rupee figure, asked here by every screen.
 * Credits that were set aside (not Laboura's money), returned or voided are not in it. Rupees: CEO and Finance only.
 *
 * 28 Dec 2026, each rupee once: some unlinked lines are very likely money already in Revenue (a payment recorded as paid
 * outside the app whose bank line is not linked). Those are told apart, so that
 * total in the bank = linked + probably counted (paid outside) + the rest not linked.
 */
export interface BankNotLinked {
  count: number;
  /** Every unlinked credit, the probably counted ones included. */
  paise: number;
  probablyCountedPaise: number;
  probablyCountedCount: number;
  /** Credits linked to a payment. */
  linkedPaise: number;
  /** linkedPaise + paise: every credit that is Laboura's money. */
  totalPaise: number;
}

/** How far apart a bank line and a payment recorded outside the app may be. */
export const PAID_OUTSIDE_LINK_DAYS = 45;

export interface ProbablyCounted {
  paymentId: string;
  paymentCode: string;
  businessCode: string | null;
  amountPaise: number;
}

/**
 * For each unlinked credit: the payment it was probably already counted as (same amount, recorded outside the app, no bank
 * line yet, within 45 days). One payment explains one credit only, the closest in time first. A suggestion, never a link.
 */
export async function probablyCounted(prisma: Pick<PrismaService, 'bankCredit' | 'payment'>): Promise<Map<string, ProbablyCounted>> {
  const out = new Map<string, ProbablyCounted>();
  const credits = (await prisma.bankCredit.findMany?.({ where: { status: 'unmatched' }, select: { id: true, amountPaise: true, receivedAt: true } })) ?? [];
  if (!credits.length) return out;
  const payments =
    (await prisma.payment?.findMany({
      where: {
        status: { in: RECEIVED_STATUSES },
        confirmedBy: FIRST_HIRE_OUTSIDE_CONFIRMED_BY,
        amount: { in: [...new Set(credits.map((c) => c.amountPaise))] },
        bankCredit: { is: null },
      },
      select: { id: true, code: true, amount: true, confirmedAt: true, createdAt: true, business: { select: { code: true } } },
    })) ?? [];
  const pairs = credits
    .flatMap((c) =>
      payments
        .filter((p) => p.amount === c.amountPaise)
        .map((p) => ({ c, p, apart: Math.abs((p.confirmedAt ?? p.createdAt).getTime() - c.receivedAt.getTime()) })),
    )
    .filter((x) => x.apart <= PAID_OUTSIDE_LINK_DAYS * 86_400_000)
    .sort((a, b) => a.apart - b.apart || a.p.code.localeCompare(b.p.code) || a.c.id.localeCompare(b.c.id));
  const used = new Set<string>();
  for (const { c, p } of pairs) {
    if (out.has(c.id) || used.has(p.id)) continue;
    used.add(p.id);
    out.set(c.id, { paymentId: p.id, paymentCode: p.code, businessCode: p.business?.code ?? null, amountPaise: p.amount });
  }
  return out;
}

export async function bankNotLinked(prisma: Pick<PrismaService, 'bankCredit' | 'payment'>): Promise<BankNotLinked> {
  const where = { status: 'unmatched' };
  const [count, sum, linked, counted] = await Promise.all([
    prisma.bankCredit.count({ where }),
    prisma.bankCredit.aggregate({ where, _sum: { amountPaise: true } }),
    prisma.bankCredit.aggregate({ where: { status: 'matched' }, _sum: { amountPaise: true } }),
    probablyCounted(prisma),
  ]);
  const paise = sum._sum.amountPaise ?? 0;
  const linkedPaise = linked?._sum.amountPaise ?? 0;
  return {
    count,
    paise,
    probablyCountedPaise: [...counted.values()].reduce((a, b) => a + b.amountPaise, 0),
    probablyCountedCount: counted.size,
    linkedPaise,
    totalPaise: linkedPaise + paise,
  };
}
