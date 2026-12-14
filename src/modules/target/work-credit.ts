import { Prisma, PrismaClient } from '@prisma/client';
import { NOT_OWNER_ACCOUNT } from '../staff/owner-account';

/**
 * 5 Dec 2026 (Team Lead plan S-2/S-4, Manager plan S1/S5/S6): ONE definition of the work
 * numbers, used by the agent's own targets, the Team Lead's Home, Reports and week cards, and
 * every Manager count — so a team's total is the sum of its agents.
 *
 * - "Paid and ID checked": a job seeker counts on the day his 30 days start (paid AND ID passed,
 *   `guaranteeStartsAt`), as the agent targets always did (AGENTS.md §6 "Agent sign-up credit").
 * - Whose it is: the agent the job seeker is assigned to (Assign / Reassign), else the agent who
 *   registered him. A job seeker who signed up himself in the app is credited only through the
 *   assisted rule (question 13, 14 Nov: the assigned agent's answered call before the payment);
 *   a self-finished app sign-up credits nobody.
 * - "People placed": a placement counts once, for the agent who closed it (`createdByStaffId`),
 *   when the candidate has joined AND the fee request is paid (a ₹499-covered first hire's ₹0
 *   request counts as paid), on the later of the two dates — the field agent target's rule.
 */

type Reader = Pick<PrismaClient, 'signupTracker' | 'jobSeeker' | 'staff' | 'placement'>;

/** Job seekers credited to these agents (assigned, else registered by them; app sign-ups excluded). */
export function creditedTo(ids: string[]): Prisma.JobSeekerWhereInput {
  return {
    OR: [
      { registeredByStaffId: { not: null }, assignedStaffId: { in: ids } },
      { registeredByStaffId: { in: ids }, assignedStaffId: null },
    ],
  };
}

/** The agent a job seeker's work counts for (null for an app sign-up: see the assisted rule). */
export function creditOwner(row: { registeredByStaffId: string | null; assignedStaffId: string | null }): string | null {
  if (!row.registeredByStaffId) return null;
  return row.assignedStaffId ?? row.registeredByStaffId;
}

/** "Paid and ID checked" inside a period: the 30 days started in it. */
export function paidAndIdCheckedIn(range: { gte: Date; lte?: Date; lt?: Date }): Prisma.JobSeekerWhereInput {
  return { paymentReceivedAt: { not: null }, guaranteeStartsAt: { not: null, ...range } };
}

/**
 * App sign-ups each agent helped finish whose 30 days started in the period, by agent
 * (the assisted rule; see signup-credit.ts). Owner accounts get none.
 */
export async function assistedActivationsBy(prisma: Reader, staffIds: string[], from: Date, to: Date): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!staffIds.length) return out;
  const found = await prisma.signupTracker.findMany({
    where: { profileKind: 'job_seeker', subjectType: 'job_seeker', outcome: 'assisted', assignedStaffId: { in: staffIds }, subjectId: { not: null }, assignedAt: { not: null } },
    select: { subjectId: true, assignedAt: true, assignedStaffId: true },
  });
  if (!found.length) return out;
  const counted = new Set(
    (await prisma.staff.findMany({ where: { id: { in: [...new Set(found.map((t) => t.assignedStaffId!))] }, ...NOT_OWNER_ACCOUNT }, select: { id: true } })).map((s) => s.id),
  );
  const trackers = found.filter((t) => counted.has(t.assignedStaffId!));
  if (!trackers.length) return out;
  const bySeeker = new Map(trackers.map((t) => [t.subjectId!, t]));
  const paid = await prisma.jobSeeker.findMany({
    // Only app sign-ups: a job seeker an agent registered is credited by creditedTo, never twice.
    where: { id: { in: [...bySeeker.keys()] }, registeredByStaffId: null, ...paidAndIdCheckedIn({ gte: from, lte: to }) },
    select: { id: true, paymentReceivedAt: true },
  });
  for (const seeker of paid) {
    const tracker = bySeeker.get(seeker.id)!;
    // The ₹499 must have arrived after the sign-up was given to this agent (his help led to the payment).
    if (!(seeker.paymentReceivedAt! > tracker.assignedAt!)) continue;
    out.set(tracker.assignedStaffId!, (out.get(tracker.assignedStaffId!) ?? 0) + 1);
  }
  return out;
}

/** "Paid and ID checked" per agent in a period: credited job seekers plus assisted app sign-ups. */
export async function paidAndIdCheckedBy(prisma: Reader, staffIds: string[], from: Date, to: Date): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!staffIds.length) return out;
  const rows = await prisma.jobSeeker.findMany({
    where: { AND: [creditedTo(staffIds), paidAndIdCheckedIn({ gte: from, lte: to })] },
    select: { registeredByStaffId: true, assignedStaffId: true },
  });
  for (const row of rows) {
    const owner = creditOwner(row);
    if (owner) out.set(owner, (out.get(owner) ?? 0) + 1);
  }
  for (const [id, n] of await assistedActivationsBy(prisma, staffIds, from, to)) out.set(id, (out.get(id) ?? 0) + n);
  return out;
}

/** Job seekers registered in a period, per agent they are credited to (app sign-ups are nobody's). */
export async function registeredBy(prisma: Reader, staffIds: string[], from: Date, to: Date): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!staffIds.length) return out;
  const rows = await prisma.jobSeeker.findMany({
    where: { AND: [creditedTo(staffIds), { createdAt: { gte: from, lte: to } }] },
    select: { registeredByStaffId: true, assignedStaffId: true },
  });
  for (const row of rows) {
    const owner = creditOwner(row);
    if (owner) out.set(owner, (out.get(owner) ?? 0) + 1);
  }
  return out;
}

/**
 * Of the job seekers registered in a period (the same cohort `registeredBy` counts — by
 * `createdAt`), how many have since paid and passed their ID check, whenever that happened. Always
 * a subset of `registeredBy`'s own count for the same ids and period, never more.
 *
 * 14 Dec 2026 (QA BUG-MGR-02): "Out of every 10 who register, how many pay" and "Registered → paid
 * the registration fee" used to divide `paidAndIdCheckedBy` (whose 30 days started in the period,
 * by `guaranteeStartsAt` — any registration date) by `registeredBy` (created in the period, by
 * `createdAt`) — two independently filtered cohorts of the same table, on two different date
 * columns, so the numerator was not a subset of the denominator: someone who registered last month
 * and paid this month counted in the first but not the second, producing "12.5 out of 10" and
 * "125 in 100". Use this cohort-bound count wherever the question is "of the people who registered
 * in this period, how many paid" — never the independent `paidAndIdCheckedBy` count for that.
 */
export async function registeredThenPaidBy(prisma: Reader, staffIds: string[], from: Date, to: Date): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!staffIds.length) return out;
  const rows = await prisma.jobSeeker.findMany({
    where: { AND: [creditedTo(staffIds), { createdAt: { gte: from, lte: to } }, { paymentReceivedAt: { not: null }, guaranteeStartsAt: { not: null } }] },
    select: { registeredByStaffId: true, assignedStaffId: true },
  });
  for (const row of rows) {
    const owner = creditOwner(row);
    if (owner) out.set(owner, (out.get(owner) ?? 0) + 1);
  }
  return out;
}

export interface ClosedPlacement {
  id: string;
  code: string;
  createdByStaffId: string;
  closedAt: Date;
}

/**
 * Placements closed in a period by these agents: joined AND the fee request paid, on the later
 * of the two dates (FieldAgentMetricsService "Placements Closed"). Each placement once.
 */
export async function closedPlacements(prisma: Reader, staffIds: string[], from: Date, to: Date): Promise<ClosedPlacement[]> {
  if (!staffIds.length) return [];
  const paidStatuses = ['completed', 'succeeded'];
  const rows = await prisma.placement.findMany({
    where: {
      createdByStaffId: { in: staffIds },
      joinedDate: { not: null, lte: to },
      payments: { some: { type: 'placement_fee', status: { in: paidStatuses }, createdAt: { lte: to } } },
      OR: [{ joinedDate: { gte: from } }, { payments: { some: { type: 'placement_fee', status: { in: paidStatuses }, createdAt: { gte: from, lte: to } } } }],
    },
    select: {
      id: true,
      code: true,
      createdByStaffId: true,
      joinedDate: true,
      payments: { where: { type: 'placement_fee', status: { in: paidStatuses } }, orderBy: { createdAt: 'asc' }, take: 1, select: { createdAt: true } },
    },
  });
  const out: ClosedPlacement[] = [];
  for (const row of rows) {
    const payment = row.payments[0];
    if (!row.joinedDate || !payment || !row.createdByStaffId) continue;
    const closedAt = row.joinedDate > payment.createdAt ? row.joinedDate : payment.createdAt;
    if (closedAt.getTime() >= from.getTime() && closedAt.getTime() <= to.getTime()) out.push({ id: row.id, code: row.code, createdByStaffId: row.createdByStaffId, closedAt });
  }
  return out;
}

/** Placements closed per agent (closedPlacements counted by who closed them). */
export async function placedBy(prisma: Reader, staffIds: string[], from: Date, to: Date): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const row of await closedPlacements(prisma, staffIds, from, to)) out.set(row.createdByStaffId, (out.get(row.createdByStaffId) ?? 0) + 1);
  return out;
}

export const sumOf = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
