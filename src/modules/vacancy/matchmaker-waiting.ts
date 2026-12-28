import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MATCHMAKER_FOLLOW_UP_KINDS } from '../follow-up/follow-up.constants';
import { resultChaseFrom } from './interview-result-chase';
import { shownNumber } from '../../common/phone/shown-number';

/**
 * The matchmaker's lists (owner decision 12 Dec 2026), read from the interview and placement tables:
 * interviews today, interviews waiting for the owner's result, and selections whose fee is not paid.
 * Nothing here is a rupee figure: rows carry ages and counts only, and phones as the last 4 digits.
 * The same reads feed the matchmaker screen (PR 5/6), the weekly and monthly report counts and the
 * Team Lead / Manager / CEO views (PR 7).
 */
export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
/** A fee unpaid for longer than this is "past the payment window" (the 24-hour window stays, owner decision 12 Dec 2026). */
export const FEE_WINDOW_HOURS = 24;
/** A result still missing this many hours after the slot ended is flagged to the lead views (owner decision 12 Dec 2026). */
export const RESULT_AGE_FLAG_HOURS = 24;
/**
 * Past the payment window: the placement's own persisted deadline (`paymentDueAt`, set from the CEO's payment-hours setting
 * when it was selected), the same one the chase sweep uses. Only a row with none falls back to selection + 24 hours.
 */
export function feePastWindow(selectedAt: Date, paymentDueAt: Date | null, now: Date): boolean {
  const due = paymentDueAt ?? new Date(selectedAt.getTime() + FEE_WINDOW_HOURS * HOUR_MS);
  return due.getTime() <= now.getTime();
}
/** Lists show at most this many rows each; the counts are always the full numbers. */
export const MATCHMAKER_LIST_LIMIT = 200;

export interface ChaseTaskInfo {
  taskId: string;
  code: string;
  assignedStaffId: string | null;
  /** "Mark chasing": when the matchmaker will call next (the task's due time), and his note. */
  nextCallAt: string;
  note: string | null;
}

export interface InterviewTodayRow {
  interviewId: string;
  interviewCode: string;
  businessId: string;
  businessCode: string;
  businessName: string;
  ownerPhoneMasked: string;
  candidateName: string;
  candidateCode: string;
  jobTitle: string;
  slotStartsAt: string;
  slotEndsAt: string;
  state: 'upcoming' | 'in_progress' | 'over';
}

export interface WaitingResultRow {
  interviewId: string;
  interviewCode: string;
  businessId: string;
  businessCode: string;
  businessName: string;
  ownerPhoneMasked: string;
  candidateName: string;
  candidateCode: string;
  jobTitle: string;
  slotEndsAt: string;
  hoursSinceSlot: number;
  ageDays: number;
  /** The next morning 10:30 IST (interview-result-chase.ts): chasing starts then. */
  chaseFrom: string;
  chaseDue: boolean;
  /** How the candidate answered "Were you offered the job?": offered_yes, offered_no or no_answer. */
  candidateAnswer: string;
  resultLinkSentAt: string | null;
  task: ChaseTaskInfo | null;
}

export interface FeeUnpaidRow {
  placementId: string;
  placementCode: string;
  businessId: string;
  businessCode: string;
  businessName: string;
  ownerPhoneMasked: string;
  candidateName: string;
  candidateCode: string;
  selectedAt: string;
  hoursSinceSelected: number;
  ageDays: number;
  /** Past the 24-hour payment window. A selection is never cancelled for this: it stays on the list. */
  pastWindow: boolean;
  /** When the payment link was last sent (WhatsApp or SMS), or null when none is on record. */
  linkLastSentAt: string | null;
  task: ChaseTaskInfo | null;
}

export interface MatchmakerWaitingCounts {
  /** `olderThan24hCount`: slot ended more than 24 hours ago and still no result (the lead views flag these). */
  resultsWaiting: { count: number; chaseDueCount: number; olderThan24hCount: number; oldestDays: number };
  feeUnpaid: { count: number; pastWindowCount: number; oldestDays: number };
}

type PersonScope = { interview?: Prisma.InterviewWhereInput; placement?: Prisma.PlacementWhereInput };

const wholeDays = (ms: number) => Math.max(0, Math.floor(ms / DAY_MS));
const wholeHours = (ms: number) => Math.max(0, Math.floor(ms / HOUR_MS));

async function chaseTasks(prisma: PrismaService, kind: string, relatedType: 'interview' | 'placement', ids: string[]): Promise<Map<string, ChaseTaskInfo>> {
  if (ids.length === 0) return new Map();
  const tasks = await prisma.followUpTask.findMany({
    where: { kind, relatedType, relatedId: { in: ids }, status: 'pending' },
    select: { id: true, code: true, relatedId: true, assignedStaffId: true, dueAt: true, notes: true },
  });
  return new Map(tasks.map((t) => [t.relatedId as string, { taskId: t.id, code: t.code, assignedStaffId: t.assignedStaffId, nextCallAt: t.dueAt.toISOString(), note: t.notes }]));
}

/** Confirmed interviews with a slot today (IST day given as UTC bounds), soonest first. */
export async function interviewsToday(prisma: PrismaService, now: Date, day: { start: Date; end: Date }, scope: PersonScope = {}): Promise<InterviewTodayRow[]> {
  const rows = await prisma.interview.findMany({
    where: { AND: [{ status: 'confirmed', resultRecordedAt: null, slotStartsAt: { gte: day.start, lt: day.end } }, scope.interview ?? {}] },
    orderBy: { slotStartsAt: 'asc' },
    take: MATCHMAKER_LIST_LIMIT,
    select: {
      id: true, code: true, slotStartsAt: true, slotEndsAt: true,
      business: { select: { id: true, code: true, name: true, phone: true } },
      jobSeeker: { select: { code: true, name: true } },
      vacancy: { select: { tradeSkill: true, roleTitle: true } },
    },
  });
  return rows.map((r) => ({
    interviewId: r.id,
    interviewCode: r.code,
    businessId: r.business.id,
    businessCode: r.business.code,
    businessName: r.business.name,
    ownerPhoneMasked: shownNumber(r.business.phone),
    candidateName: r.jobSeeker.name,
    candidateCode: r.jobSeeker.code,
    jobTitle: r.vacancy.roleTitle?.trim() || r.vacancy.tradeSkill,
    slotStartsAt: r.slotStartsAt.toISOString(),
    slotEndsAt: r.slotEndsAt.toISOString(),
    state: now < r.slotStartsAt ? 'upcoming' : now < r.slotEndsAt ? 'in_progress' : 'over',
  }));
}

/** Interviews whose slot has ended with no result, oldest first. */
export async function resultsWaiting(prisma: PrismaService, now: Date, scope: PersonScope = {}): Promise<WaitingResultRow[]> {
  const rows = await prisma.interview.findMany({
    where: { AND: [{ status: 'confirmed', resultRecordedAt: null, slotEndsAt: { lte: now } }, scope.interview ?? {}] },
    orderBy: { slotEndsAt: 'asc' },
    take: MATCHMAKER_LIST_LIMIT,
    select: {
      id: true, code: true, slotEndsAt: true, candidateCheckAnswer: true, resultRequestSentAt: true,
      business: { select: { id: true, code: true, name: true, phone: true } },
      jobSeeker: { select: { code: true, name: true } },
      vacancy: { select: { tradeSkill: true, roleTitle: true } },
    },
  });
  const tasks = await chaseTasks(prisma, MATCHMAKER_FOLLOW_UP_KINDS[0], 'interview', rows.map((r) => r.id));
  return rows.map((r) => {
    const chaseFrom = resultChaseFrom(r.slotEndsAt);
    const sinceMs = now.getTime() - r.slotEndsAt.getTime();
    return {
      interviewId: r.id,
      interviewCode: r.code,
      businessId: r.business.id,
      businessCode: r.business.code,
      businessName: r.business.name,
      ownerPhoneMasked: shownNumber(r.business.phone),
      candidateName: r.jobSeeker.name,
      candidateCode: r.jobSeeker.code,
      jobTitle: r.vacancy.roleTitle?.trim() || r.vacancy.tradeSkill,
      slotEndsAt: r.slotEndsAt.toISOString(),
      hoursSinceSlot: wholeHours(sinceMs),
      ageDays: wholeDays(sinceMs),
      chaseFrom: chaseFrom.toISOString(),
      chaseDue: chaseFrom.getTime() <= now.getTime(),
      candidateAnswer: r.candidateCheckAnswer ?? 'no_answer',
      resultLinkSentAt: r.resultRequestSentAt ? r.resultRequestSentAt.toISOString() : null,
      task: tasks.get(r.id) ?? null,
    };
  });
}

/** Selections whose fee is not paid, oldest first. They are never cancelled for being unpaid. */
export async function feeUnpaid(prisma: PrismaService, now: Date, scope: PersonScope = {}): Promise<FeeUnpaidRow[]> {
  const rows = await prisma.placement.findMany({
    where: { AND: [{ status: 'awaiting_payment', paidAt: null, selectedAt: { not: null } }, scope.placement ?? {}] },
    orderBy: { selectedAt: 'asc' },
    take: MATCHMAKER_LIST_LIMIT,
    select: {
      id: true, code: true, selectedAt: true, paymentDueAt: true,
      business: { select: { id: true, code: true, name: true, phone: true } },
      jobSeeker: { select: { code: true, name: true } },
      payments: { select: { id: true } },
    },
  });
  const paymentIds = rows.flatMap((r) => r.payments.map((p) => p.id));
  const sent = paymentIds.length
    ? await prisma.messageLog.findMany({
      where: { template: { in: ['payment_request', 'biz_pay_link'] }, relatedType: 'payment', relatedId: { in: paymentIds }, status: { not: 'failed' } },
      orderBy: { createdAt: 'desc' },
      select: { relatedId: true, createdAt: true, sentAt: true },
    })
    : [];
  const tasks = await chaseTasks(prisma, MATCHMAKER_FOLLOW_UP_KINDS[1], 'placement', rows.map((r) => r.id));
  return rows.map((r) => {
    const selectedAt = r.selectedAt as Date;
    const sinceMs = now.getTime() - selectedAt.getTime();
    const mine = new Set(r.payments.map((p) => p.id));
    const last = sent.find((m) => m.relatedId && mine.has(m.relatedId));
    return {
      placementId: r.id,
      placementCode: r.code,
      businessId: r.business.id,
      businessCode: r.business.code,
      businessName: r.business.name,
      ownerPhoneMasked: shownNumber(r.business.phone),
      candidateName: r.jobSeeker.name,
      candidateCode: r.jobSeeker.code,
      selectedAt: selectedAt.toISOString(),
      hoursSinceSelected: wholeHours(sinceMs),
      ageDays: wholeDays(sinceMs),
      pastWindow: feePastWindow(selectedAt, r.paymentDueAt, now),
      linkLastSentAt: last ? (last.sentAt ?? last.createdAt).toISOString() : null,
      task: tasks.get(r.id) ?? null,
    };
  });
}

/**
 * Counts and ages for the weekly and monthly reports and the lead views: how many results are waiting
 * (and how many are past their chase time), how many selections are unpaid (and how many past 24 hours),
 * and the oldest of each in days. No money, so it is safe for every role.
 */
export async function matchmakerWaitingCounts(prisma: PrismaService, now: Date, scope: PersonScope = {}): Promise<MatchmakerWaitingCounts> {
  const [waiting, unpaid] = await Promise.all([
    prisma.interview.findMany({
      where: { AND: [{ status: 'confirmed', resultRecordedAt: null, slotEndsAt: { lte: now } }, scope.interview ?? {}] },
      select: { slotEndsAt: true },
    }),
    prisma.placement.findMany({
      where: { AND: [{ status: 'awaiting_payment', paidAt: null, selectedAt: { not: null } }, scope.placement ?? {}] },
      select: { selectedAt: true, paymentDueAt: true },
    }),
  ]);
  const oldest = (times: number[]) => (times.length ? wholeDays(now.getTime() - Math.min(...times)) : 0);
  return {
    resultsWaiting: {
      count: waiting.length,
      chaseDueCount: waiting.filter((w) => resultChaseFrom(w.slotEndsAt).getTime() <= now.getTime()).length,
      olderThan24hCount: waiting.filter((w) => now.getTime() - w.slotEndsAt.getTime() > RESULT_AGE_FLAG_HOURS * HOUR_MS).length,
      oldestDays: oldest(waiting.map((w) => w.slotEndsAt.getTime())),
    },
    feeUnpaid: {
      count: unpaid.length,
      pastWindowCount: unpaid.filter((p) => feePastWindow(p.selectedAt as Date, p.paymentDueAt, now)).length,
      oldestDays: oldest(unpaid.map((p) => (p.selectedAt as Date).getTime())),
    },
  };
}
