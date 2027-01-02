import type { PrismaService } from '../prisma/prisma.service';

/** Meta's "too many messages" answers about our whole number (not about one person: that is 131056). */
export const NUMBER_LIMIT_CODES = ['130429', '131048', '80007'] as const;

/** After such an answer nothing goes out by itself for this long; then one try tells if Meta takes messages again. */
export const LIMIT_HOLD_MS = 15 * 60_000;

const WENT = ['sent', 'delivered', 'read'];

/**
 * 2 Jan 2027: Meta refused every message for hours ("Rate limit hit") while the software kept trying every 2 minutes.
 * True while Meta's last answer to us, in the last 15 minutes, was "too many". A message that went since ends it. Read from the
 * database, so every server process knows. Only what the software sends by itself asks this: an agent's message, a link an
 * agent sends, receipts and codes are always tried.
 */
export async function whatsappOnHold(prisma: PrismaService, now: Date): Promise<boolean> {
  const limit = { status: 'failed', errorCode: { in: [...NUMBER_LIMIT_CODES] } };
  const newest = { orderBy: { createdAt: 'desc' as const }, select: { createdAt: true } };
  // One minute ahead: messages of one answer are stored a moment after each other.
  const at = { gte: new Date(now.getTime() - LIMIT_HOLD_MS), lte: new Date(now.getTime() + 60_000) };
  const [chat, log] = await Promise.all([
    prisma.whatsAppMessage.findFirst({ where: { direction: 'out', ...limit, createdAt: at }, ...newest }),
    prisma.messageLog.findFirst({ where: { channel: 'whatsapp', ...limit, createdAt: at }, ...newest }),
  ]);
  const last = Math.max(chat?.createdAt.getTime() ?? 0, log?.createdAt.getTime() ?? 0);
  if (!last) return false;
  const since = { gt: new Date(last), lte: at.lte };
  const [chatWent, logWent] = await Promise.all([
    prisma.whatsAppMessage.findFirst({ where: { direction: 'out', status: { in: WENT }, createdAt: since }, select: { id: true } }),
    prisma.messageLog.findFirst({ where: { channel: 'whatsapp', status: { in: WENT }, createdAt: since }, select: { id: true } }),
  ]);
  return !chatWent && !logWent;
}
