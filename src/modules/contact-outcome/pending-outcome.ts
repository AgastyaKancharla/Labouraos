import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { FINAL_CALL_STATUSES } from '../call/call-status';
import { outcomeRequiredError } from './contact-outcome.errors';

/**
 * Hard block (owner, 21 Dec 2026): a call agent may not place or be handed another call until he has picked the outcome
 * of his last answered call. Only calls made from the go-live of this rule count, so nobody is blocked by history.
 * Team Lead, Manager, CEO and field agents are never blocked (the field agent app is untouched).
 */
export const OUTCOME_BLOCK_STARTS_AT = new Date('2026-12-21T00:00:00+05:30');
/** Three-way phone interviews have their own result flow (`interview.service`), so they never block. */
const NOT_BLOCKING_PURPOSES = ['phone_interview'];

export interface PendingOutcomeCall {
  callRecordId: string;
  code: string;
  staffId: string;
  endedAt: Date | null;
  hasRecord: boolean;
  subjectType: string | null;
  subjectId: string | null;
  /** 28 Dec 2026: a Matches call asks its job questions in the outcome box. */
  purpose: string | null;
  relatedType: string | null;
}

function pendingWhere(staffIds: string[]): Prisma.CallRecordWhereInput {
  return {
    staffId: { in: staffIds },
    answered: true,
    agentOutcome: null,
    createdAt: { gte: OUTCOME_BLOCK_STARTS_AT },
    AND: [
      { OR: [{ endedAt: { not: null } }, { providerStatus: { in: [...FINAL_CALL_STATUSES] } }] },
      // A call with no purpose counts (SQL's NOT IN would drop the null).
      { OR: [{ purpose: null }, { purpose: { notIn: NOT_BLOCKING_PURPOSES } }] },
    ],
    // A history row means the outcome was picked (the call row carries agentOutcome too, this is the second proof).
  };
}

/** The answered, ended calls of these agents that still have no outcome (oldest first). */
export async function pendingOutcomeCalls(prisma: PrismaService, staffIds: string[]): Promise<PendingOutcomeCall[]> {
  if (staffIds.length === 0) return [];
  const rows = await prisma.callRecord.findMany({
    where: pendingWhere(staffIds),
    orderBy: { createdAt: 'asc' },
    select: { id: true, code: true, staffId: true, endedAt: true, subjectType: true, subjectId: true, dialledPhoneEncrypted: true, purpose: true, relatedType: true },
    take: 500,
  });
  if (rows.length === 0) return [];
  const done = await prisma.contactOutcome.findMany({ where: { callRecordId: { in: rows.map((r) => r.id) } }, select: { callRecordId: true } });
  const doneIds = new Set(done.map((d) => d.callRecordId));
  return rows
    .filter((r) => !doneIds.has(r.id))
    .map((r) => ({ callRecordId: r.id, code: r.code, staffId: r.staffId!, endedAt: r.endedAt, hasRecord: Boolean(r.subjectId), subjectType: r.subjectType, subjectId: r.subjectId, purpose: r.purpose, relatedType: r.relatedType }));
}

/** The ids among `staffIds` who have an answered call without an outcome. */
export async function agentsWithPendingOutcome(prisma: PrismaService, staffIds: string[]): Promise<Set<string>> {
  return new Set((await pendingOutcomeCalls(prisma, staffIds)).map((c) => c.staffId));
}

/** 409 OUTCOME_REQUIRED while this call agent has an answered call without an outcome; any other role passes. */
export async function assertNoPendingOutcome(prisma: PrismaService, actor: { id: string; role: string }): Promise<void> {
  if (actor.role !== 'call_agent') return;
  const [first] = await pendingOutcomeCalls(prisma, [actor.id]);
  if (first) throw outcomeRequiredError(first.callRecordId, first.code);
}

/** `staffIds` without the agents who still owe an outcome (used by incoming-call routing and the missed-call hand-out). */
export async function withoutPendingOutcome(prisma: PrismaService, staffIds: string[]): Promise<string[]> {
  if (staffIds.length === 0) return staffIds;
  const blocked = await agentsWithPendingOutcome(prisma, staffIds);
  return staffIds.filter((id) => !blocked.has(id));
}
