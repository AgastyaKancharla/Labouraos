import { PrismaService } from '../../common/prisma/prisma.service';
import { RECEIVED_PAYMENT_STATUSES } from '../growth/growth.constants';

/**
 * "Business paid / not paid, how much, how many, and what vacancies it has" on top of each job in Matches (owner,
 * 23 Dec 2026, chosen: per vacancy).
 *
 * How a business payment ties to a vacancy in this code base (nothing is invented here, only read):
 * - `Payment` has NO vacancy column. It has `businessId` and, for a hire, `placementId`; a `Placement` has the `vacancyId`.
 * - The first-hire Rs 499 (`first_hire_fee`) is business-level: it is paid right after signing, before anyone is
 *   chosen, so it ties to no vacancy. Owner, 23 Dec 2026: until the first person is chosen it belongs to the business's
 *   OLDEST OPEN vacancy (createdAt, then code; status open and still needing someone); only that one shows "Paid", the
 *   others stay "Not paid yet". Once the first person is chosen the Rs 499 is credited to that placement
 *   (`Placement.firstHireCreditPaise`, set when the fee is paid) and counts for that placement's vacancy instead: a
 *   payment is never counted twice (the part already credited is taken off before the oldest-open rule is applied).
 * - A hire's fee (`placement_fee`, `replacement_upgrade`, `guarantee_upgrade`) ties to its vacancy through the placement.
 * So a vacancy shows "paid" once one of its hires has been paid for (fee received, or the Rs 499 credited to it), or it is
 * the oldest open vacancy of a business whose Rs 499 is not credited yet. A business with a Rs 499 and no open vacancy is
 * "Business paid" with no vacancy marked.
 *
 * Money: the CEO sees the business total; the CEO, Team Leads and agents see the amount of each vacancy (one figure next
 * to the vacancy, like the "Pay Rs 99 left" chip). A Manager sees no money at all (money-visibility.ts): words and counts
 * only. Team Leads and agents never get the business total. HR and Finance have no Matches tab.
 */
export const BUSINESS_FEE_PAYMENT_TYPES = ['first_hire_fee', 'placement_fee', 'replacement_upgrade', 'guarantee_upgrade', 'position_fee'] as const;
/** A placement in these states is not taking a place on the vacancy (same list the Matches loader uses for "full"). */
const NOT_TAKING_A_PLACE = ['cancelled', 'dropped_out', 'replaced', 'rejected'];
/** At most this many vacancies are listed for one business; `vacancyCount` still says how many there are. */
export const VACANCY_LIST_MAX = 30;

export interface BusinessPaymentVacancy {
  id: string;
  code: string;
  trade: string;
  /** People still needed: openings less the people already taken. */
  needs: number;
  paid: boolean;
  /** Fee received for this vacancy's hires (paise). Absent for a Manager. */
  amountPaise?: number;
}

export interface BusinessPaymentView {
  /** The business has paid anything (the first-hire Rs 499, or a hire's fee). */
  paid: boolean;
  /** How many payments of money were received (a hire covered by the Rs 499 is not a payment). */
  paidCount: number;
  /** The first-hire Rs 499 is in. */
  firstHirePaid: boolean;
  /** Not paid, and on the "15% at selection" plan: nothing is due before a hire. */
  paysAtSelection: boolean;
  /** Everything received from this business (paise). CEO only. */
  paidAmountPaise?: number;
  vacancyCount: number;
  paidVacancies: number;
  notPaidVacancies: number;
  vacancies: BusinessPaymentVacancy[];
}

export interface BusinessPaymentInput {
  id: string;
  firstHirePaidAt: Date | null;
  firstHirePlan: string | null;
}

/** Who may see which figure. */
export function paymentVisibility(role: string): { perVacancy: boolean; total: boolean } {
  return { perVacancy: ['ceo', 'team_lead', 'call_agent', 'field_agent'].includes(role), total: role === 'ceo' };
}

/**
 * One batch for a page of jobs: three reads for all the businesses together (payments, placements, vacancies), however
 * many jobs there are. `ownVacancyIds` are the jobs on the page: they are listed even when they are not open yet.
 */
export async function loadBusinessPayments(
  prisma: PrismaService,
  role: string,
  businesses: BusinessPaymentInput[],
  ownVacancyIds: string[],
): Promise<Map<string, BusinessPaymentView>> {
  const out = new Map<string, BusinessPaymentView>();
  if (!businesses.length) return out;
  const businessIds = businesses.map((b) => b.id);
  const [payments, placements, vacancyRows] = await Promise.all([
    prisma.payment.findMany({
      where: { businessId: { in: businessIds }, type: { in: [...BUSINESS_FEE_PAYMENT_TYPES] }, status: { in: [...RECEIVED_PAYMENT_STATUSES] }, amount: { gt: 0 } },
      select: { businessId: true, placementId: true, amount: true, type: true },
    }),
    prisma.placement.findMany({
      where: {
        businessId: { in: businessIds },
        OR: [{ status: { notIn: NOT_TAKING_A_PLACE } }, { paidAt: { not: null }, firstHireCreditPaise: { gt: 0 } }],
      },
      select: { id: true, businessId: true, vacancyId: true, status: true, paidAt: true, firstHireCreditPaise: true },
    }),
    prisma.vacancy.findMany({
      where: { businessId: { in: businessIds }, OR: [{ status: 'open' }, { id: { in: ownVacancyIds } }] },
      orderBy: [{ createdAt: 'asc' }, { code: 'asc' }],
      select: { id: true, code: true, businessId: true, tradeSkill: true, headcount: true, status: true },
    }),
  ]);
  const see = paymentVisibility(role);
  const vacancyOfPlacement = new Map(placements.map((p) => [p.id, p.vacancyId]));
  for (const b of businesses) {
    const own = payments.filter((p) => p.businessId === b.id);
    const placed = placements.filter((p) => p.businessId === b.id);
    const amountByVacancy = new Map<string, number>();
    const add = (vacancyId: string, paise: number) => amountByVacancy.set(vacancyId, (amountByVacancy.get(vacancyId) ?? 0) + paise);
    for (const p of own) {
      const vacancyId = p.placementId ? vacancyOfPlacement.get(p.placementId) : undefined;
      if (vacancyId) add(vacancyId, p.amount);
    }
    // The Rs 499 is credited to the first person's placement once the fee is paid: from then on it is that vacancy's.
    for (const p of placed) if (p.paidAt && p.firstHireCreditPaise > 0 && p.status !== 'cancelled') add(p.vacancyId, p.firstHireCreditPaise);
    const taken = new Map<string, number>();
    for (const p of placed) if (!NOT_TAKING_A_PLACE.includes(p.status)) taken.set(p.vacancyId, (taken.get(p.vacancyId) ?? 0) + 1);
    const needsOf = (v: { id: string; headcount: number }) => Math.max(0, Math.max(1, v.headcount) - (taken.get(v.id) ?? 0));
    // The Rs 499 not credited to any placement yet goes to the oldest open vacancy (rows are ordered oldest first).
    const received = own.filter((p) => p.type === 'first_hire_fee').reduce((sum, p) => sum + p.amount, 0);
    const credited = placed.filter((p) => p.paidAt && p.firstHireCreditPaise > 0 && p.status !== 'cancelled').reduce((sum, p) => sum + p.firstHireCreditPaise, 0);
    const uncredited = Math.max(0, received - credited);
    const oldestOpen = vacancyRows.find((v) => v.businessId === b.id && v.status === 'open' && needsOf(v) > 0);
    if (uncredited > 0 && oldestOpen) add(oldestOpen.id, uncredited);
    const listed: BusinessPaymentVacancy[] = [];
    for (const v of vacancyRows) {
      if (v.businessId !== b.id) continue;
      const needs = needsOf(v);
      // A job on the page is always listed; another vacancy only while it still needs someone.
      if (needs === 0 && !ownVacancyIds.includes(v.id)) continue;
      const amount = amountByVacancy.get(v.id) ?? 0;
      listed.push({
        id: v.id,
        code: v.code,
        trade: v.tradeSkill,
        needs,
        paid: amount > 0,
        ...(see.perVacancy && amount > 0 ? { amountPaise: amount } : {}),
      });
    }
    const paidCount = own.length;
    const paid = Boolean(b.firstHirePaidAt) || paidCount > 0 || amountByVacancy.size > 0;
    out.set(b.id, {
      paid,
      paidCount,
      firstHirePaid: Boolean(b.firstHirePaidAt),
      paysAtSelection: !paid && b.firstHirePlan === 'full_at_selection',
      ...(see.total ? { paidAmountPaise: own.reduce((sum, p) => sum + p.amount, 0) } : {}),
      vacancyCount: listed.length,
      paidVacancies: listed.filter((v) => v.paid).length,
      notPaidVacancies: listed.filter((v) => !v.paid).length,
      vacancies: listed.slice(0, VACANCY_LIST_MAX),
    });
  }
  return out;
}
