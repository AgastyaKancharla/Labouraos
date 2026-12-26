import { PrismaService } from '../../common/prisma/prisma.service';
import { LiveEventsService } from '../../common/live/live-events.service';
import { AUTO_CHAT_REASONS } from './lead-assignment';

/**
 * Owner, 25 Dec 2026: "the agent who takes the call keeps that number's chat." When a call agent talks to a person (an answered
 * incoming call, or a call the agent placed that the person answered), the person's open WhatsApp chat goes to that agent and
 * stays there (reason own_agent). Whoever speaks to the person first keeps them: a chat another call agent already holds by
 * their own call, by taking it, by a Team Lead's choice or by having replied in it does not move.
 *
 * A chat held by an owner account (the holding account), by nobody, by the software's turn / share-out, or by an agent who is no
 * longer active moves to the calling agent. Owner accounts never take a chat this way (they are not call agents here).
 */
export interface ChatFollowsCallInput {
  /** The agent who talked to the person. */
  staffId: string | null | undefined;
  /** The person's numbers on this call (any format; only the last 10 digits count). */
  phones: (string | null | undefined)[];
  /** The record the call was with, when known (job_seeker, business, referral). */
  subject?: { type: string | null | undefined; id: string | null | undefined };
}

export interface ChatFollowsCallResult {
  conversationId: string;
  movedFrom: string | null;
}

const lastTen = (value: string | null | undefined): string => (value ?? '').replace(/\D/g, '').slice(-10);

export async function chatFollowsCall(
  prisma: PrismaService,
  input: ChatFollowsCallInput,
  now: Date,
  live?: LiveEventsService,
): Promise<ChatFollowsCallResult | null> {
  if (!input.staffId) return null;
  const agent = await prisma.staff.findFirst({
    where: { id: input.staffId, role: 'call_agent', status: 'active', isOwnerAccount: false },
    select: { id: true },
  });
  if (!agent) return null;

  const numbers = [...new Set(input.phones.map(lastTen).filter((d) => d.length === 10))].map((d) => `+91${d}`);
  let chat = numbers.length
    ? await prisma.whatsAppConversation.findFirst({ where: { status: 'open', phone: { in: numbers } } })
    : null;
  if (!chat && input.subject?.type && input.subject.id) {
    chat = await prisma.whatsAppConversation.findFirst({
      where: { status: 'open', subjectType: input.subject.type, subjectId: input.subject.id },
      orderBy: { lastMessageAt: 'desc' },
    });
  }
  if (!chat) return null;

  const holderId = chat.assignedStaffId;
  if (holderId === agent.id) {
    // Already his: make it his own so a later share-out or "all chats to" never takes it back.
    if (chat.assignmentReason !== 'own_agent' && chat.assignmentReason !== 'taken') {
      await prisma.whatsAppConversation.update({ where: { id: chat.id }, data: { assignmentReason: 'own_agent' } });
    }
    return null;
  }

  if (holderId) {
    const holder = await prisma.staff.findUnique({ where: { id: holderId }, select: { id: true, role: true, status: true, isOwnerAccount: true } });
    const holderIsCallAgent = Boolean(holder && holder.role === 'call_agent' && holder.status === 'active' && !holder.isOwnerAccount);
    if (holderIsCallAgent) {
      // Another working call agent spoke / chose / took first: he keeps the person.
      if (chat.assignmentReason === 'own_agent' || chat.assignmentReason === 'taken' || chat.assignmentReason === 'manual') return null;
      if (!AUTO_CHAT_REASONS.includes(chat.assignmentReason ?? '')) return null;
      // Given by the software's turn: he keeps it only if he has already replied in the chat.
      const replied = await prisma.whatsAppMessage.findFirst({
        where: { conversationId: chat.id, direction: 'out', sentByStaffId: holderId, createdAt: { gte: chat.assignedAt ?? chat.openedAt } },
        select: { id: true },
      });
      if (replied) return null;
    }
  }

  await prisma.whatsAppConversation.update({
    where: { id: chat.id },
    data: {
      assignedStaffId: agent.id,
      assignedAt: now,
      assignmentReason: 'own_agent',
      ownerWaitSeconds: 0,
      ownerWaitCountedAt: now,
      escalatedAt: null,
      escalatedFromStaffId: null,
    },
  });
  live?.publish(agent.id, 'work_assigned', { kind: 'whatsapp' });
  if (holderId) live?.publish(holderId, 'whatsapp_update', { conversationId: chat.id });
  return { conversationId: chat.id, movedFrom: holderId };
}
