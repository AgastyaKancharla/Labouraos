import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { DAY_MS } from './matchmaker-waiting';
import { effectiveResultSource, RESULT_SOURCE_AGENT_CALL, type ResultSource } from './interview-result-source';

/**
 * What the Team Lead, Manager and CEO see of the matchmaker's work (owner decision 12 Dec 2026): who recorded each
 * interview result and how (`resultSource`), and the agent-recorded no-shows a Team Lead reviews. Names and codes
 * only, no rupee figure. Scoped by the caller (his team or tree), never the whole company for a lead.
 */
export const RECENT_RESULT_DAYS = 7;
export const RECENT_RESULT_LIMIT = 100;
export const NO_SHOW_REVIEW_DAYS = 14;
export const NO_SHOW_REVIEW_LIMIT = 50;

/** Interviews of these people: booked by them, or at a business whose account agent they are, or a result they recorded. */
export function interviewsOfPeople(ids: string[]): Prisma.InterviewWhereInput {
  return { OR: [{ proposedByStaffId: { in: ids } }, { business: { accountAgentId: { in: ids } } }, { resultRecordedByStaffId: { in: ids } }] };
}

/** Selections of these people: created by them, or at a business whose account agent they are. */
export function placementsOfPeople(ids: string[]): Prisma.PlacementWhereInput {
  return { OR: [{ createdByStaffId: { in: ids } }, { business: { accountAgentId: { in: ids } } }] };
}

export interface RecordedByView {
  id: string;
  code: string;
  name: string;
  role: string;
}

export interface RecentResultRow {
  interviewId: string;
  interviewCode: string;
  businessName: string;
  /** First name only, like every Team Lead list. */
  candidateFirstName: string;
  result: string;
  /** owner_link, owner_app, field_otp, agent_otp or agent_call (older rows read as owner_link or field_otp). */
  source: ResultSource | null;
  recordedAt: string;
  /** Null when the owner recorded it himself. */
  recordedBy: RecordedByView | null;
}

export interface NoShowReviewRow extends RecentResultRow {
  /** The agent's own note of the call, kept with the result. */
  note: string | null;
  callRecordId: string | null;
}

async function staffById(prisma: PrismaService, ids: Array<string | null>): Promise<Map<string, RecordedByView>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Map();
  const rows = await prisma.staff.findMany({ where: { id: { in: wanted } }, select: { id: true, code: true, name: true, role: true } });
  return new Map(rows.map((r) => [r.id, r]));
}

const SELECT = {
  id: true, code: true, result: true, resultSource: true, resultRecordedAt: true, resultRecordedByStaffId: true, resultNote: true, resultCallRecordId: true,
  business: { select: { name: true } },
  jobSeeker: { select: { name: true } },
} satisfies Prisma.InterviewSelect;
type Picked = Prisma.InterviewGetPayload<{ select: typeof SELECT }>;

function toRow(r: Picked, staff: Map<string, RecordedByView>): RecentResultRow {
  return {
    interviewId: r.id,
    interviewCode: r.code,
    businessName: r.business.name,
    candidateFirstName: r.jobSeeker.name.trim().split(/\s+/)[0] ?? r.jobSeeker.name,
    result: r.result ?? '',
    source: effectiveResultSource(r),
    recordedAt: (r.resultRecordedAt as Date).toISOString(),
    recordedBy: r.resultRecordedByStaffId ? staff.get(r.resultRecordedByStaffId) ?? null : null,
  };
}

/** Results recorded in the last 7 days, newest first, with who recorded each and how. */
export async function recentResults(prisma: PrismaService, now: Date, scope: Prisma.InterviewWhereInput = {}): Promise<RecentResultRow[]> {
  const rows = await prisma.interview.findMany({
    where: { AND: [{ resultRecordedAt: { gte: new Date(now.getTime() - RECENT_RESULT_DAYS * DAY_MS), lte: now } }, scope] },
    orderBy: { resultRecordedAt: 'desc' },
    take: RECENT_RESULT_LIMIT,
    select: SELECT,
  });
  const staff = await staffById(prisma, rows.map((r) => r.resultRecordedByStaffId));
  return rows.map((r) => toRow(r, staff));
}

/**
 * "Did not come" results an agent recorded from his own call (no code from the owner): a Team Lead reviews each one,
 * because a no-show costs the job seeker a hit and his refund.
 */
export async function agentNoShowsToReview(prisma: PrismaService, now: Date, scope: Prisma.InterviewWhereInput = {}): Promise<NoShowReviewRow[]> {
  const rows = await prisma.interview.findMany({
    where: {
      AND: [
        { resultSource: RESULT_SOURCE_AGENT_CALL, result: 'candidate_no_show', resultRecordedAt: { gte: new Date(now.getTime() - NO_SHOW_REVIEW_DAYS * DAY_MS), lte: now } },
        scope,
      ],
    },
    orderBy: { resultRecordedAt: 'desc' },
    take: NO_SHOW_REVIEW_LIMIT,
    select: SELECT,
  });
  const staff = await staffById(prisma, rows.map((r) => r.resultRecordedByStaffId));
  return rows.map((r) => ({ ...toRow(r, staff), note: r.resultNote, callRecordId: r.resultCallRecordId }));
}
