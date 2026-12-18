import { BadRequestException, HttpStatus } from '@nestjs/common';
import { Prisma, WhatsAppMessage } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { codedError } from '../../common/http/coded-error';
import { MEDIA_LABELS } from './meta-webhook';

/**
 * Reply to a message (quote) and search inside a chat (WhatsApp inbox phase 2, owner, 18 Dec 2026).
 *
 * - A reply may quote one message of the SAME chat that reached WhatsApp (it has Meta's id): the
 *   person sees it quoted above the reply, and our row keeps Meta's id in `replyToProviderId`, the
 *   same column an incoming reply uses, so the thread shows the quote on our bubble too.
 * - Search finds messages of one chat by their text or a media caption (both are in `body`),
 *   case-insensitive, newest first, at most 50. One query, bounded by the chat: it walks the chat's
 *   rows through the (conversationId, createdAt) index. Text removed by retention or anonymisation
 *   (body null) is never found. The typed words are never logged or audited.
 * - "Around" a message: the page of the thread with that message in the middle, so a search result
 *   or a quote can be opened even when it is far above the newest page.
 */

export const CHAT_SEARCH_MIN_LENGTH = 2;
export const CHAT_SEARCH_MAX_LENGTH = 100;
export const CHAT_SEARCH_LIMIT = 50;
/** Longest snippet of a found message (characters). */
export const SNIPPET_LENGTH = 120;
/** How much text comes before the match in a snippet. */
const SNIPPET_LEAD = 40;
/** The page around a message when the screen gives no limit. */
export const AROUND_DEFAULT_LIMIT = 50;
export const AROUND_MAX_LIMIT = 100;

/** What was typed in the chat's search box, trimmed; 400 when shorter than 2 or longer than 100 characters. */
export function chatSearchTerm(q: unknown): string {
  if (q !== undefined && q !== null && typeof q !== 'string') throw new BadRequestException('q must be text');
  const term = (q ?? '').trim().replace(/\s+/g, ' ');
  if (Array.from(term).length < CHAT_SEARCH_MIN_LENGTH) throw new BadRequestException('Type at least 2 letters to search');
  if (Array.from(term).length > CHAT_SEARCH_MAX_LENGTH) throw new BadRequestException('Search is at most 100 characters');
  return term;
}

/** The term for ILIKE: % _ and \ are matched as themselves. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, '\\$&')}%`;
}

/** A message's text as the thread shows it: an old media row ("[image] caption") gets the media label. */
function shownText(body: string, mediaType: string | null): string {
  const text = body.trim();
  if (mediaType && mediaType in MEDIA_LABELS) {
    const label = MEDIA_LABELS[mediaType as keyof typeof MEDIA_LABELS];
    if (text.startsWith(label)) return text;
    const caption = text.replace(/^\[[a-z]+\]\s*/, '');
    return `${label}${caption ? ` ${caption}` : ''}`;
  }
  return text;
}

/**
 * At most 120 characters of the message with the first match in view (… where text was cut).
 * Counted in code points, so an emoji is never split.
 */
export function searchSnippet(body: string, mediaType: string | null, term: string): string {
  const text = shownText(body, mediaType).replace(/\s+/g, ' ');
  const chars = Array.from(text);
  if (chars.length <= SNIPPET_LENGTH) return text;
  const at = text.toLocaleLowerCase().indexOf(term.toLocaleLowerCase());
  const matchAt = at < 0 ? 0 : Array.from(text.slice(0, at)).length;
  const start = Math.max(0, Math.min(matchAt - SNIPPET_LEAD, chars.length - SNIPPET_LENGTH));
  const end = Math.min(chars.length, start + SNIPPET_LENGTH);
  return `${start > 0 ? '…' : ''}${chars.slice(start, end).join('').trim()}${end < chars.length ? '…' : ''}`;
}

export interface ChatSearchResult {
  id: string;
  direction: string;
  kind: string;
  at: string;
  snippet: string;
}

/** The newest 50 messages of one chat whose text (or caption) holds the term; `more` when there were more. */
export async function searchChatMessages(
  prisma: PrismaService,
  conversation: { id: string; phone: string },
  term: string,
): Promise<{ rows: ChatSearchResult[]; more: boolean }> {
  // An anonymised chat has no text left to find.
  if (conversation.phone.startsWith('anon:')) return { rows: [], more: false };
  const found = await prisma.$queryRaw<Array<{ id: string; direction: string; kind: string; body: string; mediaType: string | null; createdAt: Date }>>(Prisma.sql`
    SELECT "id", "direction", "kind", "body", "mediaType", "createdAt"
    FROM "WhatsAppMessage"
    WHERE "conversationId" = ${conversation.id} AND "body" IS NOT NULL AND "body" ILIKE ${likePattern(term)}
    ORDER BY "createdAt" DESC, "id" DESC
    LIMIT ${CHAT_SEARCH_LIMIT + 1}`);
  return {
    rows: found.slice(0, CHAT_SEARCH_LIMIT).map((m) => ({
      id: m.id,
      direction: m.direction,
      kind: m.kind,
      at: m.createdAt.toISOString(),
      snippet: searchSnippet(m.body, m.mediaType, term),
    })),
    more: found.length > CHAT_SEARCH_LIMIT,
  };
}

/** The page size asked for a page around a message: 50 by default, at most 100. */
export function aroundLimit(asked: string | number | undefined): number {
  const n = Number(asked);
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), AROUND_MAX_LIMIT) : AROUND_DEFAULT_LIMIT;
}

/**
 * The page of a chat with `anchorId` in the middle, ascending: about half the page before it, the rest
 * after it. `hasMore`: older messages exist before the page; `hasMoreAfter`: newer ones after it.
 * 400 when the message is not in this chat. Three small indexed queries.
 */
export async function aroundPage(
  prisma: PrismaService,
  conversationId: string,
  anchorId: string,
  limit: number,
): Promise<{ messages: WhatsAppMessage[]; hasMore: boolean; hasMoreAfter: boolean }> {
  const anchor = anchorId.length <= 64
    ? await prisma.whatsAppMessage.findFirst({ where: { id: anchorId, conversationId } })
    : null;
  if (!anchor) throw new BadRequestException('around is not a message of this conversation');
  const before = Math.floor((limit - 1) / 2);
  const after = limit - 1 - before;
  const [older, newer] = await Promise.all([
    prisma.whatsAppMessage.findMany({
      where: { conversationId, OR: [{ createdAt: { lt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { lt: anchor.id } }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: before + 1,
    }),
    prisma.whatsAppMessage.findMany({
      where: { conversationId, OR: [{ createdAt: { gt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { gt: anchor.id } }] },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: after + 1,
    }),
  ]);
  const olderRows = older.slice(0, before).reverse();
  return {
    messages: [...olderRows, anchor, ...newer.slice(0, after)],
    hasMore: older.length > before,
    hasMoreAfter: newer.length > after,
  };
}

/**
 * Meta's id of the message a reply quotes. Nothing given: no quote. It must be a message of the same
 * chat (else 400), and it must have reached WhatsApp (else 400 CANNOT_QUOTE: Meta could not show it).
 */
export async function quotedProviderId(prisma: PrismaService, conversationId: string, replyToMessageId: unknown): Promise<string | null> {
  if (replyToMessageId === undefined || replyToMessageId === null || replyToMessageId === '') return null;
  if (typeof replyToMessageId !== 'string' || replyToMessageId.length > 64) {
    throw new BadRequestException('replyToMessageId is not a message of this conversation');
  }
  const quoted = await prisma.whatsAppMessage.findFirst({ where: { id: replyToMessageId, conversationId }, select: { providerMessageId: true } });
  if (!quoted) throw new BadRequestException('replyToMessageId is not a message of this conversation');
  if (!quoted.providerMessageId) {
    throw codedError(HttpStatus.BAD_REQUEST, 'CANNOT_QUOTE', 'This message never reached WhatsApp, so it cannot be quoted.');
  }
  return quoted.providerMessageId;
}
