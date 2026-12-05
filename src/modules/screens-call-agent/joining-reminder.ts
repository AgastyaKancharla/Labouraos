import { PrismaService } from '../../common/prisma/prisma.service';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface JoiningReminderRow {
  placementId: string;
  jobSeekerId: string;
  businessName: string;
}

/**
 * Owner decision, 5 Dec 2026: the day before a joining, someone calls the job seeker to remind
 * him ("Joining tomorrow · call {name} to remind"). A field agent gets it on Laboura Field when
 * the business is his or he created the placement. When a call agent created the placement and
 * the business has no field agent, nobody would get it — so it goes on that call agent's list.
 * Read fresh each time (a moved joining date moves the task), nothing is stored.
 *
 * `endOfToday` is the end of today in IST: tomorrow is the next 24 hours after it.
 */
export async function joiningRemindersForCallAgent(
  prisma: PrismaService,
  staffId: string,
  endOfToday: Date,
): Promise<JoiningReminderRow[]> {
  const rows = await prisma.placement.findMany({
    where: {
      createdByStaffId: staffId,
      joinedDate: null,
      status: { in: ['confirmed', 'active'] },
      joiningDate: { gte: endOfToday, lt: new Date(endOfToday.getTime() + DAY_MS) },
    },
    take: 50,
    select: { id: true, jobSeekerId: true, business: { select: { name: true, accountAgentId: true } } },
  });
  // A business with a field agent keeps the task on Laboura Field, not here.
  const agentIds = [...new Set(rows.map((p) => p.business.accountAgentId).filter((id): id is string => Boolean(id)))];
  const agents = agentIds.length ? await prisma.staff.findMany({ where: { id: { in: agentIds } }, select: { id: true, role: true } }) : [];
  const fieldAgents = new Set(agents.filter((a) => a.role === 'field_agent').map((a) => a.id));
  const mine = rows.filter((p) => !p.business.accountAgentId || !fieldAgents.has(p.business.accountAgentId));
  // Once he has reached the job seeker today (an answered call about this placement), the row goes.
  const todayStart = new Date(endOfToday.getTime() - DAY_MS);
  const called = mine.length
    ? await prisma.callRecord.findMany({
        where: {
          staffId, subjectType: 'job_seeker', purpose: 'follow_up', answered: true,
          relatedId: { in: mine.map((p) => p.id) }, startedAt: { gte: todayStart },
        },
        select: { relatedId: true },
      })
    : [];
  const done = new Set(called.map((c) => c.relatedId));
  return mine
    .filter((p) => !done.has(p.id))
    .map((p) => ({ placementId: p.id, jobSeekerId: p.jobSeekerId, businessName: p.business.name }));
}
