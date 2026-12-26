import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * "Bank money not linked yet" (owner, 27 Dec 2026): money Finance typed in from the bank statement that is not tied to any
 * person or business yet. It is real money in the bank, but "Revenue" cannot show it until it is linked, so Home, Money and
 * Finance's own Money today all show it beside Revenue. One count and one rupee figure, asked here by every screen.
 * Credits that were set aside (not Laboura's money), returned or voided are not in it. Rupees: CEO and Finance only.
 */
export interface BankNotLinked {
  count: number;
  paise: number;
}

export async function bankNotLinked(prisma: Pick<PrismaService, 'bankCredit'>): Promise<BankNotLinked> {
  const where = { status: 'unmatched' };
  const [count, sum] = await Promise.all([prisma.bankCredit.count({ where }), prisma.bankCredit.aggregate({ where, _sum: { amountPaise: true } })]);
  return { count, paise: sum._sum.amountPaise ?? 0 };
}
