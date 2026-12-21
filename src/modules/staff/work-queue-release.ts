import { PrismaService } from '../../common/prisma/prisma.service';
import { LiveEventsService } from '../../common/live/live-events.service';
import { AUTO_MISSED_CALL_REASONS } from '../telephony/call-agent-load';
import { AUTO_CHAT_REASONS } from '../whatsapp-inbox/lead-assignment';
import { takesChats, takesInboundCalls } from './work-queue';

export interface ReleaseResult {
  missedCalls: number;
  chats: number;
  leads: number;
}

/**
 * A person moves to another queue (owner, 21 Dec 2026): the work the SOFTWARE gave him that he has not touched yet and
 * that his new queue does not take goes back to the pile at once, for the right queue to pick up at the next sweep.
 * Anything he already started (a call tried, a reply sent), and anything a Team Lead assigned or he took, stays with him.
 */
export async function releaseUntouchedForQueue(prisma: PrismaService, staffId: string, workQueue: string, live?: LiveEventsService): Promise<ReleaseResult> {
  const result: ReleaseResult = { missedCalls: 0, chats: 0, leads: 0 };
  if (!takesInboundCalls(workQueue)) {
    const moved = await prisma.callbackTask.updateMany({
      where: { assignedToStaffId: staffId, status: 'assigned', firstAttemptAt: null, assignmentReason: { in: AUTO_MISSED_CALL_REASONS } },
      data: { assignedToStaffId: null, status: 'pending', assignedAt: null, assignmentReason: null },
    });
    result.missedCalls = moved.count;
    // A partner's lead needs a phone call: it follows the calls rule.
    const leads = await prisma.referralLead.updateMany({
      where: { assignedStaffId: staffId, status: 'open', firstCalledAt: null, assignmentReason: { in: [...AUTO_CHAT_REASONS, 'own_agent'] } },
      data: { assignedStaffId: null, assignedAt: null, assignmentReason: null, ownerWaitSeconds: 0, ownerWaitCountedAt: null },
    });
    result.leads = leads.count;
  }
  if (!takesChats(workQueue)) {
    const open = await prisma.whatsAppConversation.findMany({
      where: { assignedStaffId: staffId, status: 'open', assignmentReason: { in: [...AUTO_CHAT_REASONS, 'own_agent'] } },
      select: { id: true, assignedAt: true, openedAt: true },
      take: 1000,
    });
    const back: string[] = [];
    for (const c of open) {
      const replied = await prisma.whatsAppMessage.findFirst({
        where: { conversationId: c.id, direction: 'out', sentByStaffId: { not: null }, createdAt: { gte: c.assignedAt ?? c.openedAt } },
        select: { id: true },
      });
      if (!replied) back.push(c.id);
    }
    if (back.length > 0) {
      const moved = await prisma.whatsAppConversation.updateMany({
        where: { id: { in: back }, assignedStaffId: staffId, status: 'open' },
        data: { assignedStaffId: null, assignedAt: null, assignmentReason: null, ownerWaitSeconds: 0, ownerWaitCountedAt: null },
      });
      result.chats = moved.count;
    }
  }
  if (live && (result.missedCalls || result.chats || result.leads)) {
    live.publish(staffId, 'work_assigned', { kind: 'queue_change' });
  }
  return result;
}
