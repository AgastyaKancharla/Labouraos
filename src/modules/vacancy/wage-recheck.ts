import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MinimumWagePolicy, wageCheck } from '../trade/minimum-wage';
import { tradeNameKey } from '../trade/trade.service';

/** Vacancies whose wage flag still matters (not filled, closed or cancelled) and that have a salary. */
const STILL_OPEN: Prisma.VacancyWhereInput = { status: { notIn: ['filled', 'closed', 'cancelled'] }, salaryMinPaise: { gt: 0 } };

/**
 * Works the stored wage flag (belowLegalMinimum and the figure) out again with
 * the one check (wageCheck: trade level + business zone against the lowest
 * salary offered) and writes only the rows that differ. An owner-told tick
 * already given stays as it was, and nothing is blocked or held: below the
 * minimum only warns (1 Dec). Used when a business's zone changes and once
 * at start-up, so rows saved by an older rule or another path (a replacement,
 * test data) never show a different answer from the same salary elsewhere
 * (Team Lead browser test B7, 5 Dec). Returns how many rows changed.
 */
export async function recheckVacancyWageFlags(
  client: Prisma.TransactionClient | PrismaService,
  policy: MinimumWagePolicy & { salaryDaysPerMonth: number },
  where: Prisma.VacancyWhereInput = {},
): Promise<number> {
  const [vacancies, trades] = await Promise.all([
    client.vacancy.findMany({
      where: { AND: [STILL_OPEN, where] },
      select: {
        id: true, tradeSkill: true, salaryMinPaise: true, salaryPeriod: true, belowLegalMinimum: true, legalMinimumPaise: true,
        business: { select: { minimumWageZone: true } },
      },
    }),
    client.trade.findMany({ where: { active: true }, select: { nameKey: true, minimumWageLevel: true } }),
  ]);
  const levelOf = new Map(trades.map((t) => [t.nameKey, t.minimumWageLevel]));
  let changed = 0;
  for (const v of vacancies) {
    const level = levelOf.get(tradeNameKey(v.tradeSkill ?? '')) ?? 'unskilled';
    const check = wageCheck(policy, v.business?.minimumWageZone, level, v.salaryMinPaise!, v.salaryPeriod);
    if (check.below === v.belowLegalMinimum && check.legalMinimumPaise === v.legalMinimumPaise) continue;
    await client.vacancy.update({ where: { id: v.id }, data: { belowLegalMinimum: check.below, legalMinimumPaise: check.legalMinimumPaise } });
    changed += 1;
  }
  return changed;
}
