import { PrismaService } from '../../common/prisma/prisma.service';

export interface OpenRequest {
  id: string;
  conversationId: string;
  phone: string;
  subjectType: string | null;
  subjectId: string | null;
  note: string;
  requestedByStaffId: string;
  requestedAt: Date;
}

const OPEN_LIMIT = 300;

/**
 * Open requests, oldest first. A request is "reached" the moment a call that was answered happened after it was made
 * (an agent rang the person and they picked up, or they rang us and an agent answered): those are closed here and left out.
 * Returns the still-open ones with how many times the team has rung since the request (any outcome).
 */
export async function openCallRequests(prisma: PrismaService, now: Date): Promise<Array<OpenRequest & { rings: number }>> {
  const rows = await prisma.callRequest.findMany({ where: { status: 'open' }, orderBy: { requestedAt: 'asc' }, take: OPEN_LIMIT });
  const out: Array<OpenRequest & { rings: number }> = [];
  for (const r of rows) {
    const last4 = r.phone.replace(/\D/g, '').slice(-4);
    const who = [
      ...(r.subjectType && r.subjectId ? [{ subjectType: r.subjectType, subjectId: r.subjectId }] : []),
      // A number with no record: the calls the pad and the chat's Call keep against the number's last 4 digits only.
      ...(last4.length === 4 ? [{ subjectType: null, subjectId: null, dialledPhoneLast4: last4 }] : []),
    ];
    if (who.length === 0) {
      out.push({ ...r, rings: 0 });
      continue;
    }
    const since = { createdAt: { gte: r.requestedAt }, staffId: { not: null } };
    const reached = await prisma.callRecord.findFirst({ where: { ...since, answered: true, OR: who }, orderBy: { createdAt: 'asc' }, select: { id: true, answeredAt: true } });
    if (reached) {
      await prisma.callRequest.updateMany({ where: { id: r.id, status: 'open' }, data: { status: 'reached', reachedAt: reached.answeredAt ?? now, note: '' } });
      continue;
    }
    const rings = await prisma.callRecord.count({ where: { ...since, direction: 'outbound', OR: who } });
    out.push({ ...r, rings });
  }
  return out;
}
