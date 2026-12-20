import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * Metric 9, "Records complete" (owner, 21 Dec 2026): of the agent's answered calls and chat rounds, the share with an
 * outcome recorded. This is the ONE place that reads the outcome. Builder S8's `ContactOutcome` table (branch
 * feat/contact-outcomes, `outcomeCoverage(staffId, from, to)` in src/modules/contact-outcome/) is not on main yet, so
 * until it is merged this reads today's fields: `CallRecord.agentOutcome` for answered calls and
 * `WhatsAppConversation.outcome` for chats given to the agent in the period. When S8 lands, replace the body of
 * `recordsCompleteFor` with a call to `outcomeCoverage` — nothing else changes.
 */
export interface RecordsCoverage {
  total: number;
  done: number;
}

export async function recordsCompleteFor(
  prisma: PrismaService,
  staffIds: string[],
  range: { start: Date; end: Date },
): Promise<Map<string, RecordsCoverage>> {
  const out = new Map<string, RecordsCoverage>(staffIds.map((id) => [id, { total: 0, done: 0 }]));
  if (staffIds.length === 0) return out;
  const calls = await prisma.callRecord.findMany({
    where: { staffId: { in: staffIds }, answered: true, answeredAt: { gte: range.start, lt: range.end } },
    select: { staffId: true, agentOutcome: true },
  });
  for (const c of calls) {
    const row = out.get(c.staffId as string);
    if (!row) continue;
    row.total += 1;
    if (c.agentOutcome) row.done += 1;
  }
  const chats = await prisma.whatsAppConversation.findMany({
    where: { assignedStaffId: { in: staffIds }, assignedAt: { gte: range.start, lt: range.end } },
    select: { assignedStaffId: true, outcome: true },
  });
  for (const c of chats) {
    const row = out.get(c.assignedStaffId as string);
    if (!row) continue;
    row.total += 1;
    if (c.outcome) row.done += 1;
  }
  return out;
}
