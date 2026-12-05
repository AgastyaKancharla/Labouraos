import { Prisma } from '@prisma/client';

/** No 30-day clock on the list: ended, refunded or banned (the "days left" column shows "—"). */
export const NO_CLOCK_STATUSES = ['placed', 'deactivated', 'closed', 'refunded', 'banned'];

/** Job seekers whose 30 days are counting (rev 211: from guaranteeStartsAt). */
export const CLOCK_RUNNING: Prisma.JobSeekerWhereInput = { guaranteeStartsAt: { not: null }, status: { notIn: NO_CLOCK_STATUSES } };

/**
 * "Soonest first" pages through two parts: people whose 30 days are counting, soonest deadline
 * first, then everyone with no clock, newest first (CEO browser test 5 Dec, NB-06: refunded and
 * placed people with no clock sorted first, by their payment day).
 */
export function soonestFirstPages(counting: number, skip: number, take: number): { counting: { skip: number; take: number }; rest: { skip: number; take: number } } {
  const fromCounting = Math.max(0, Math.min(take, counting - skip));
  return {
    counting: { skip: Math.min(skip, counting), take: fromCounting },
    rest: { skip: Math.max(0, skip - counting), take: take - fromCounting },
  };
}
