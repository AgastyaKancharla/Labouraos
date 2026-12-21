import { PrismaService } from '../../common/prisma/prisma.service';
import { WORK_QUEUE_ROLE, queueOf, type WorkQueue } from './work-queue';

/** The work queue of each call agent among `ids` (others are left out: only call agents have one). */
export async function workQueuesOf(prisma: PrismaService, ids: string[]): Promise<Map<string, WorkQueue>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.staff.findMany({ where: { id: { in: ids }, role: WORK_QUEUE_ROLE }, select: { id: true, workQueue: true } });
  return new Map(rows.map((r) => [r.id, queueOf(r.workQueue)]));
}
