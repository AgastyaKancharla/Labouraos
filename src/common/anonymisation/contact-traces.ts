import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { nationalMobileDigits } from '../phone/indian-mobile';

/**
 * 26 Dec 2026 (owner: "Delete profile"): erasing a profile must leave no readable number or name in the chat threads and
 * call rows either. The profile's own columns are wiped by AnonymisationService; this wipes the places that copied them:
 *
 * - WhatsApp: the person's chat (the one matched to the record, and any not-yet-matched chat on one of the numbers the record had) loses
 *   its number (the unique number column takes `anon:<id>`, which also frees the real number for a new person), the
 *   name WhatsApp showed, what the details bot collected, the newest-message preview, the ad click id, the labels, and
 *   every message text, shared location and file name. The chat is closed. (The nightly retention job does the same
 *   for chats of erased people that were missed; the sent files are deleted by that job too.)
 * - Calls: the number kept on a call row (only calls to an extra number and unknown callers keep one) is removed.
 * - Rows that copied the number: call-team requests, missed-call callbacks, call-back leads, link rows and shop-visit contacts.
 *
 * Reads and writes only what points at this record or at one of its numbers. Payments, invoices and audit rows are never touched.
 * Older test doubles of the client lack some of these tables; each step is skipped then.
 */
export type TraceSubject = 'job_seeker' | 'business' | 'referral';

const ANON_CHAT_PHONE = 'anon:';

/** Every way the number of this chat could be written, from the digits a record holds. */
export function chatPhoneForms(numbers: Array<string | null | undefined>): string[] {
  const out = new Set<string>();
  for (const value of numbers) {
    if (!value) continue;
    const digits = nationalMobileDigits(value);
    if (digits.length !== 10) continue;
    out.add(`+91${digits}`);
    out.add(digits);
  }
  return [...out];
}

function has(prisma: PrismaService, delegate: string): boolean {
  return Boolean((prisma as unknown as Record<string, unknown>)[delegate]);
}

/** Wipes the copies; returns what was touched (counts only, for the audit row). */
export async function wipeContactTraces(
  prisma: PrismaService,
  subject: TraceSubject,
  id: string,
  numbers: Array<string | null | undefined> = [],
): Promise<string[]> {
  const touched: string[] = [];

  if (has(prisma, 'whatsAppConversation') && typeof prisma.$executeRaw === 'function') {
    const forms = chatPhoneForms(numbers);
    const chats = await prisma.whatsAppConversation.findMany({
      where: {
        NOT: { phone: { startsWith: ANON_CHAT_PHONE } },
        OR: [{ subjectType: subject, subjectId: id }, ...(forms.length ? [{ phone: { in: forms }, subjectId: null }] : [])],
      },
      select: { id: true },
    });
    const chatIds = chats.map((c) => c.id);
    if (chatIds.length) {
      await prisma.whatsAppMessage.updateMany({
        where: { conversationId: { in: chatIds } },
        data: { body: null, latitude: null, longitude: null, locationName: null, locationAddress: null, mediaFileName: null },
      });
      if (has(prisma, 'inboxItem')) await prisma.inboxItem.deleteMany({ where: { conversationId: { in: chatIds } } });
      if (has(prisma, 'salesBotChat')) await prisma.salesBotChat.updateMany({ where: { conversationId: { in: chatIds } }, data: { details: Prisma.DbNull, status: 'stopped', dueAt: null } });
      if (has(prisma, 'salesBotReview')) await prisma.salesBotReview.updateMany({ where: { chat: { conversationId: { in: chatIds } } }, data: { wanted: null, summary: null, suggestion: null, mistakes: [] } });
      await prisma.$executeRaw`
        UPDATE "WhatsAppConversation"
        SET "phone" = 'anon:' || "id", "profileName" = NULL, "botAnswers" = NULL, "lastMessagePreview" = NULL, "adCtwaClid" = NULL, "outcomeNote" = NULL, "labels" = ARRAY[]::TEXT[], "status" = 'closed', "waitingSince" = NULL, "updatedAt" = NOW()
        WHERE "id" IN (${Prisma.join(chatIds)})`;
      touched.push('whatsappChats');
    }
  }

  if (has(prisma, 'callRecord')) {
    const calls = await prisma.callRecord.updateMany({
      where: { subjectType: subject, subjectId: id, OR: [{ dialledPhoneEncrypted: { not: null } }, { dialledPhoneLast4: { not: null } }] },
      data: { dialledPhoneEncrypted: null, dialledPhoneLast4: null },
    });
    if (calls?.count) touched.push('callRows');
  }

  if (typeof prisma.$executeRaw === 'function') {
    const rawSubject = subject;
    if (has(prisma, 'callRequest')) {
      const n = await prisma.$executeRaw`UPDATE "CallRequest" SET "phone" = 'anon:' || "id", "note" = '', "updatedAt" = NOW() WHERE "subjectType" = ${rawSubject} AND "subjectId" = ${id} AND "phone" NOT LIKE 'anon:%'`;
      if (n) touched.push('callRequests');
    }
    if (subject === 'job_seeker') {
      if (has(prisma, 'callbackTask')) {
        const n = await prisma.$executeRaw`UPDATE "CallbackTask" SET "phone" = 'anon:' || "id", "callerName" = NULL, "recordingUrl" = NULL, "updatedAt" = NOW() WHERE "jobSeekerId" = ${id} AND "phone" NOT LIKE 'anon:%'`;
        if (n) touched.push('missedCallBacks');
      }
      if (has(prisma, 'callbackLead')) {
        const n = await prisma.$executeRaw`UPDATE "CallbackLead" SET "phone" = 'anon:' || "id", "name" = NULL, "note" = NULL, "data" = '{}'::jsonb, "updatedAt" = NOW() WHERE "jobSeekerId" = ${id} AND "phone" NOT LIKE 'anon:%'`;
        if (n) touched.push('callBackLeads');
      }
    }
  }

  if (has(prisma, 'publicLink')) {
    const links = await prisma.publicLink.updateMany({ where: { subjectType: subject, subjectId: id, phone: { not: null } }, data: { phone: null } });
    if (links?.count) touched.push('links');
  }
  if (subject === 'business' && has(prisma, 'businessVisit')) {
    const visits = await prisma.businessVisit.updateMany({ where: { businessId: id, contactPhone: { not: null } }, data: { contactPhone: null } });
    if (visits?.count) touched.push('visitContacts');
  }
  return touched;
}
