import { PrismaService } from '../../common/prisma/prisma.service';
import { decryptCallRoutingPhone } from '../staff/call-routing-key';
import { setTeleCmiUserStatus, teleCmiAgentMap } from '../telephony/telecmi';
import { WORK_QUEUE_ROLE, takesInboundCalls, teleCmiQueueEnforced } from '../staff/work-queue';

/** The agent's TeleCMI user id, or null when the browser phone is not set up for him. Mirrors CallService.browserPhoneStatus. */
export async function teleCmiUserOf(prisma: PrismaService, staffId: string): Promise<string | null> {
  if ((process.env.TELECMI_PLATFORM ?? '').toLowerCase() !== 'chub') return null;
  const row = await prisma.staff.findUnique({ where: { id: staffId }, select: { callRoutingPhone: true } });
  if (!row?.callRoutingPhone) return null;
  const digits = decryptCallRoutingPhone(row.callRoutingPhone).replace(/\D/g, '').slice(-10);
  return teleCmiAgentMap().get(digits) ?? null;
}

/**
 * What a wanted TeleCMI status becomes once the person's work queue is considered (21 Dec 2026). `online` (company calls
 * ring him) is changed to `break` when his queue takes no calls, but ONLY when the enforcement setting is on
 * (WORK_QUEUE_TELECMI_ENFORCE=true; off by default, see work-queue.ts). Other statuses are never changed.
 */
export function statusForQueue(wanted: 'online' | 'offline' | 'break', role: string, workQueue: string | null | undefined): 'online' | 'offline' | 'break' {
  if (wanted !== 'online' || role !== WORK_QUEUE_ROLE) return wanted;
  if (!teleCmiQueueEnforced()) return wanted;
  return takesInboundCalls(workQueue) ? wanted : 'break';
}

/**
 * A queue was changed: when enforcement is on and he now takes no calls, TeleCMI holds him as `break` at once. Joining a
 * calls queue is done by his own tab (it hears `work_queue_changed` and says `online` again). Never throws: TeleCMI
 * trouble must not undo the queue change. Returns whether TeleCMI was told.
 */
export async function applyQueueToTeleCmi(prisma: PrismaService, staffId: string, workQueue: string): Promise<boolean> {
  if (!teleCmiQueueEnforced() || takesInboundCalls(workQueue)) return false;
  try {
    if (!process.env.TELECMI_APP_ID && !process.env.TELECMI_SECRET) return false;
    const agentId = await teleCmiUserOf(prisma, staffId);
    if (!agentId) return false;
    return await setTeleCmiUserStatus(agentId, 'break');
  } catch {
    return false;
  }
}

