import { numberCheckOff } from '../../common/number-proof/no-code-proof';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { Prisma } from '@prisma/client';
import { isTestSetup } from '../../common/customer-auth/customer-otp-test-mode';
import { DateRange, percent } from './ceo-common';
import { NOT_PAID_STATUSES, OFFER_STATUSES, PAID_SEEKER, TEST_SEEKER_CODE_PREFIX } from './ceo-job-seekers.service';

/** Interview statuses of an offer he accepted. */
export const ACCEPTED_INTERVIEW_STATUSES = ['confirmed', 'completed', 'no_show', 'no_result'];

type FunnelDb = {
  jobSeeker: { count: (args: { where: Prisma.JobSeekerWhereInput }) => Promise<number> };
  interview: {
    findMany: (args: { where: Prisma.InterviewWhereInput; distinct: ['jobSeekerId']; select: { jobSeekerId: true } }) => Promise<Array<{ jobSeekerId: string }>>;
    count: (args: { where: Prisma.InterviewWhereInput }) => Promise<number>;
  };
  placement: { findMany: (args: { where: Prisma.PlacementWhereInput; distinct: ['jobSeekerId']; select: { jobSeekerId: true } }) => Promise<Array<{ jobSeekerId: string }>> };
};

/** The group the funnel counts: job seekers who registered (OTP-verified) in the period; TEST records only on the test site. */
export function funnelCohort(range: DateRange, env: NodeJS.ProcessEnv = process.env): Prisma.JobSeekerWhereInput {
  return {
    createdAt: { gte: range.from, lte: range.to },
    // 23 Dec 2026: a banned person is in no count (a status asked for later, e.g. "not paid yet", narrows this further).
    ...NOT_BANNED_SEEKER,
    // Owner, 18 Dec 2026: "Registered in December, job seeker 0 … but I see 21 names". With NUMBER_CHECK=off no number is
    // ever marked verified, so every saved job seeker counts; with the check on, only a verified number counts (as before).
    ...(numberCheckOff(env) ? {} : { phoneVerified: true }),
    ...(isTestSetup(env) ? {} : { NOT: { code: { startsWith: TEST_SEEKER_CODE_PREFIX } } }),
  };
}

/**
 * C2-34 (CEO check 5 Dec 2026, phase 2): ONE funnel for the Command Center and Reports. Every step
 * counts the same people — those who registered in the period — and each step is part of the one
 * before: paid = a received ₹499 row (not a status, so a TEST person "Not paid yet" is not paid);
 * offered / accepted / joined = of those paid, how far each has got by now.
 */
export async function jobSeekerFunnel(prisma: FunnelDb, range: DateRange, env: NodeJS.ProcessEnv = process.env) {
  const cohort = funnelCohort(range, env);
  const paidCohort: Prisma.JobSeekerWhereInput = { ...cohort, ...PAID_SEEKER };
  const [registered, stuckBeforePaying, paid, offers, accepted, declined, joined] = await Promise.all([
    prisma.jobSeeker.count({ where: cohort }),
    prisma.jobSeeker.count({ where: { ...cohort, status: { in: NOT_PAID_STATUSES } } }),
    prisma.jobSeeker.count({ where: paidCohort }),
    prisma.interview.findMany({ where: { jobSeeker: paidCohort, status: { in: OFFER_STATUSES } }, distinct: ['jobSeekerId'], select: { jobSeekerId: true } }),
    prisma.interview.findMany({ where: { jobSeeker: paidCohort, status: { in: ACCEPTED_INTERVIEW_STATUSES } }, distinct: ['jobSeekerId'], select: { jobSeekerId: true } }),
    prisma.interview.count({ where: { jobSeeker: paidCohort, status: { in: ['declined', 'no_reply'] } } }),
    prisma.placement.findMany({ where: { jobSeeker: paidCohort, joinedDate: { not: null } }, distinct: ['jobSeekerId'], select: { jobSeekerId: true } }),
  ]);
  return {
    registered,
    stuckBeforePaying,
    paid,
    paidPercent: percent(paid, registered),
    offered: offers.length,
    offeredPercent: percent(offers.length, paid),
    accepted: accepted.length,
    declined,
    acceptedPercent: percent(accepted.length, offers.length),
    joined: joined.length,
    joinedPercent: percent(joined.length, accepted.length),
    /** Every step counts the job seekers who registered in the period (a cohort). */
    cohort: 'registered_in_period' as const,
  };
}
