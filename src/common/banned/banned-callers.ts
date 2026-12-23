import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BANNED_STATUS, OPTIONAL_SEEKER_NOT_BANNED } from './not-banned';

/** The last 10 digits of a phone, the way the missed-call lists compare numbers. */
const lastTen = (phone: string): string => phone.replace(/\D/g, '').slice(-10);

/**
 * Owner, 23 Dec 2026: a banned person's missed calls and callbacks are offered to no agent. A call from his
 * number is tied to him by `CallbackTask.jobSeekerId` (set when the call came in) and, for a call that came before the
 * ban, only by the number: this filter drops both. Bans are few, so the numbers are read each time.
 * Put it in an `AND: [...]` of a `CallbackTask` query.
 */
export async function notBannedCaller(prisma: Pick<PrismaService, 'jobSeeker'>): Promise<Prisma.CallbackTaskWhereInput> {
  const banned = await prisma.jobSeeker.findMany({ where: { status: BANNED_STATUS, anonymisedAt: null }, select: { phone: true, whatsappPhone: true } });
  const numbers = [...new Set(banned.flatMap((b) => [b.phone, b.whatsappPhone ?? '']).map(lastTen).filter((n) => n.length === 10))];
  return {
    AND: [OPTIONAL_SEEKER_NOT_BANNED, ...(numbers.length ? [{ NOT: { OR: numbers.map((n) => ({ phone: { endsWith: n } })) } }] : [])],
  };
}

/**
 * Owner, 23 Dec 2026: the same for WhatsApp chats. A chat of a banned job seeker (linked to him, or on his number
 * before it was linked) is not in the chat list, not counted on the boards and not handed to an agent. Put it in an
 * `AND: [...]` of a `WhatsAppConversation` query. Nothing about the chat itself changes.
 */
export async function notBannedChat(prisma: Pick<PrismaService, 'jobSeeker'>): Promise<Prisma.WhatsAppConversationWhereInput> {
  const banned = await prisma.jobSeeker.findMany({ where: { status: BANNED_STATUS }, select: { id: true, phone: true, whatsappPhone: true, anonymisedAt: true } });
  if (!banned.length) return {};
  const ids = banned.map((b) => b.id);
  const numbers = [...new Set(banned.filter((b) => !b.anonymisedAt).flatMap((b) => [b.phone, b.whatsappPhone ?? '']).map(lastTen).filter((n) => n.length === 10))];
  // Written as plain "keep it if" clauses: a NOT around a nullable column (subjectId of a new lead) would drop the rows with no value.
  return {
    AND: [
      { OR: [{ subjectType: null }, { subjectId: null }, { subjectType: { not: 'job_seeker' } }, { subjectId: { notIn: ids } }] },
      ...numbers.map((n) => ({ NOT: { phone: { endsWith: n } } })),
    ],
  };
}
