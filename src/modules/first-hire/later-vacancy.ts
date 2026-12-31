import { Prisma } from '@prisma/client';
import { FIRST_HIRE_PAYMENT_TYPE } from './first-hire.rules';

/**
 * Owner, 31 Dec 2026: the first vacancy is ₹499; from the second vacancy it is 15%, with ₹499 of it upfront and the rest at
 * selection. That upfront ₹499 is a `first_hire_fee` payment with `laterVacancy` set. It comes off the 15% of the next hire
 * after the first, once. It is only recorded and deducted here: nothing asks a business for it, because the signed agreement
 * (1.4, clause 7.3) says there is no advance per vacancy.
 */
export const LATER_VACANCY_WORDS = 'Advance for another vacancy (adjusted against its placement fee)';

const PAID = ['succeeded', 'completed'];
type Db = Pick<Prisma.TransactionClient, 'payment' | 'placement' | 'vacancy'>;

/** The paid upfront ₹499s of later vacancies that no hire has used yet, oldest first. A hire that was cancelled gives its one back. */
export async function unusedLaterAdvances(db: Pick<Db, 'payment' | 'placement'>, businessId: string): Promise<{ id: string; amount: number }[]> {
  const paid = await db.payment.findMany({
    where: { businessId, type: FIRST_HIRE_PAYMENT_TYPE, laterVacancy: true, status: { in: PAID } },
    orderBy: [{ confirmedAt: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, amount: true },
  });
  if (!paid.length) return [];
  const [refunds, used] = await Promise.all([
    db.payment.findMany({ where: { refundsPaymentId: { in: paid.map((p) => p.id) }, status: { notIn: ['failed', 'rejected', 'cancelled'] } }, select: { refundsPaymentId: true } }),
    // A hire after the first has no first-hire plan; a position paid in the Laboura app has its own payment.
    db.placement.count({ where: { businessId, status: { not: 'cancelled' }, replacementNumber: 0, firstHirePlan: null, appPositionId: null, firstHireCreditPaise: { gt: 0 } } }),
  ]);
  const back = new Set(refunds.map((r) => r.refundsPaymentId));
  return paid.filter((p) => !back.has(p.id)).slice(used);
}

/** True when the business needs more people than it has paid ₹499s for: another ₹499 can be for its next vacancy. */
export async function hasVacancyWithoutAdvance(db: Pick<Db, 'payment' | 'vacancy'>, businessId: string): Promise<boolean> {
  const [vacancies, paid] = await Promise.all([
    db.vacancy.findMany({ where: { businessId, replacementForPlacementId: null, status: { not: 'cancelled' } }, select: { headcount: true } }),
    db.payment.count({ where: { businessId, type: FIRST_HIRE_PAYMENT_TYPE, status: { in: PAID } } }),
  ]);
  return vacancies.reduce((sum, v) => sum + Math.max(1, v.headcount), 0) > Math.max(1, paid);
}
