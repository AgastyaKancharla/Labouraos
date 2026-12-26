import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_MESSAGE_BODY_RETENTION_MONTHS } from '../whatsapp-inbox/whatsapp-retention';

/**
 * Keeping data for the in-app chat (owner, 21 Dec 2026), run by the nightly retention job
 * (RetentionService, step 9b), the way WhatsApp chats are kept (whatsapp-retention.ts):
 *
 * - The chats of a deleted app account (status `deleted`), or about a record that was anonymised,
 *   are deleted with their messages (AnonymisationService.anonymise also deletes a record's chats
 *   at once; this catches deleted accounts and anything missed).
 * - Typed text and the values the bot repeated (a new name) follow the WhatsApp message rule: kept
 *   WHATSAPP_MESSAGE_BODY_RETENTION_MONTHS after the chat closed, then removed; only that a message
 *   came or went is kept. Batched: a handful of queries per run.
 */
export const APP_CHAT_TEXT_RETENTION_MONTHS = WHATSAPP_MESSAGE_BODY_RETENTION_MONTHS;
const BATCH = 500;

export interface AppChatRetentionResult {
  conversationsDeleted: number;
  messagesCleared: number;
}

function monthsBefore(now: Date, months: number): Date {
  const cutoff = new Date(now.getTime());
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  return cutoff;
}

export async function cleanupAppChatData(prisma: PrismaService, now: Date, dryRun: boolean): Promise<AppChatRetentionResult> {
  const result: AppChatRetentionResult = { conversationsDeleted: 0, messagesCleared: 0 };

  // 1. Chats of deleted app accounts, or about anonymised records.
  const chats = await prisma.appChatConversation.findMany({
    select: { id: true, customerAccountId: true, profileKind: true, profileId: true },
    orderBy: { createdAt: 'asc' },
    take: 5000,
  });
  if (chats.length) {
    const ids = (kind: string) => [...new Set(chats.filter((c) => c.profileKind === kind).map((c) => c.profileId))];
    const [accounts, seekers, businesses, partners] = await Promise.all([
      prisma.customerAccount.findMany({ where: { id: { in: [...new Set(chats.map((c) => c.customerAccountId))] }, status: 'deleted' }, select: { id: true } }),
      ids('job_seeker').length ? prisma.jobSeeker.findMany({ where: { id: { in: ids('job_seeker') }, anonymisedAt: { not: null } }, select: { id: true } }) : [],
      ids('business').length ? prisma.business.findMany({ where: { id: { in: ids('business') }, anonymisedAt: { not: null } }, select: { id: true } }) : [],
      ids('referral').length ? prisma.referral.findMany({ where: { id: { in: ids('referral') }, anonymisedAt: { not: null } }, select: { id: true } }) : [],
    ]);
    const deletedAccounts = new Set(accounts.map((a) => a.id));
    const anonymised = new Set([
      ...seekers.map((r) => `job_seeker:${r.id}`),
      ...businesses.map((r) => `business:${r.id}`),
      ...partners.map((r) => `referral:${r.id}`),
    ]);
    const gone = chats
      .filter((c) => deletedAccounts.has(c.customerAccountId) || anonymised.has(`${c.profileKind}:${c.profileId}`))
      .map((c) => c.id);
    for (let i = 0; i < gone.length; i += BATCH) {
      const batch = gone.slice(i, i + BATCH);
      result.conversationsDeleted += dryRun
        ? batch.length
        : (await prisma.appChatConversation.deleteMany({ where: { id: { in: batch } } })).count;
    }
  }

  // 2. Text of chats closed more than the keeping time ago.
  const cutoff = monthsBefore(now, APP_CHAT_TEXT_RETENTION_MONTHS);
  const old = await prisma.appChatConversation.findMany({
    where: { status: 'closed', closedAt: { lt: cutoff } },
    select: { id: true },
    take: 5000,
  });
  const oldIds = old.map((c) => c.id);
  for (let i = 0; i < oldIds.length; i += BATCH) {
    const batch = oldIds.slice(i, i + BATCH);
    const withText = { conversationId: { in: batch }, OR: [{ body: { not: null } }, { sender: { in: ['bot', 'system'] }, englishText: { not: null } }] };
    if (dryRun) {
      result.messagesCleared += await prisma.appChatMessage.count({ where: withText });
    } else {
      const cleared = await prisma.appChatMessage.updateMany({
        where: { conversationId: { in: batch }, OR: [{ body: { not: null } }, { sender: { in: ['bot', 'system'] }, englishText: { not: null } }] },
        data: { body: null, englishText: null, params: Prisma.DbNull },
      });
      result.messagesCleared += cleared.count;
    }
  }
  return result;
}
