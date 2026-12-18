import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, WhatsAppConversation } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import { isOfficeOpen } from '../../common/office-hours';
import { runWithOutboxSubject } from '../../common/safe-recipients/safe-recipients';
import { MessagingService } from '../message/messaging.service';
import { LeadCallService } from './lead-call.service';
import { previewOf } from './whatsapp-inbox-view';
import { BotAnswers, BotStep, BotTurn, botNext, botStart, isBotStep } from './whatsapp-bot';

/** The kind and template name saved on every message the bot sends, so the agent sees the chat as it happened. */
export const BOT_MESSAGE_KIND = 'bot';

/**
 * The WhatsApp details bot's engine (owner decision, 16 Dec 2026; the rules are
 * in whatsapp-bot.ts). Called by WhatsAppInboxService for every inbound message
 * after the message and conversation are saved.
 *
 * - Only a NEW person: a conversation with no job seeker / business / partner
 *   record, whose very first message this is. Older conversations (written
 *   before the bot existed) are left alone.
 * - Free-text replies only (the person wrote to us within 24 hours). There is
 *   no template for a bot question, so with a provider that cannot send free
 *   text nothing is sent.
 * - The bot stops for good (botDoneAt) as soon as any staff member has sent a
 *   message in the conversation, the conversation is linked to a record, or the
 *   number is on a wrong-number / do-not-call block.
 * - Day and night: office hours only choose the closing sentence.
 * - The answers are personal data: kept on the conversation, never in the audit log,
 *   cleared when the conversation is anonymised (whatsapp-retention.ts).
 */
/** How recent the first incoming message must be for the bot to start (a new chat, not an older one). */
export const BOT_FIRST_MESSAGE_WINDOW_MS = 10 * 60 * 1000;

/** One incoming message as the bot sees it (`interactiveId`: the id of the button or list row tapped). */
export interface BotInboundMessage {
  kind: 'text' | 'other';
  body: string;
  interactiveId?: string | null;
}

/** What else is known about the chat: the click-to-WhatsApp ad it came from, if any. */
export interface BotInboundContext {
  ad: { sourceId: string; headline: string | null; body: string | null } | null;
}

@Injectable()
export class WhatsAppBotService {
  private readonly logger = new Logger(WhatsAppBotService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    private readonly leadCalls: LeadCallService,
    @Inject(WHATSAPP_PROVIDER) private readonly provider: WhatsAppProvider,
  ) {}

  /**
   * True when the bot owns this conversation (it asked a question, waits for an answer, finished or stopped),
   * so the old "off shift" automatic reply must not be sent to this new person.
   * False for a person with a record and for an older conversation: the existing reply rules apply.
   * Never throws: the webhook must always answer.
   */
  async onInbound(conversation: WhatsAppConversation, message: BotInboundMessage, now: Date, context?: BotInboundContext): Promise<boolean> {
    try {
      return await this.run(conversation, message, now, context);
    } catch (error) {
      this.logger.error(`WhatsApp details bot failed on conversation ${conversation.id}: ${error instanceof Error ? error.message : 'unknown error'}`);
      return false;
    }
  }

  // `context` (the ad the chat came from) and `message.interactiveId` are for the ad-aware bot that
  // replaces these questions in a later change (owner, 18 Dec 2026); they change nothing here yet.
  private async run(conversation: WhatsAppConversation, message: BotInboundMessage, now: Date, context?: BotInboundContext): Promise<boolean> {
    if (context?.ad) this.logger.debug(`Chat ${conversation.id} came from ad ${context.ad.sourceId}`);
    // A person with a record gets only the existing reply rules.
    if (conversation.subjectType || conversation.subjectId) {
      if (conversation.botStep && !conversation.botDoneAt) await this.stop(conversation.id, now);
      return false;
    }
    if (conversation.botDoneAt) return true;
    if (!conversation.botStep) {
      // Only a conversation that begins now: an older chat is never started (and never greeted out of the blue).
      // Judged by the oldest incoming message, not by a count, so two quick first messages saved before either is
      // handled still start the bot (the step change itself is taken under a row lock in advance()).
      const first = await this.prisma.whatsAppMessage.findFirst({
        where: { conversationId: conversation.id, direction: 'in' },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });
      if (first && now.getTime() - first.createdAt.getTime() > BOT_FIRST_MESSAGE_WINDOW_MS) return false;
    }
    if (await this.mustStop(conversation)) {
      await this.stop(conversation.id, now);
      return true;
    }
    const turn = await this.advance(conversation.id, message, now);
    if (turn) await this.say(conversation, turn.replies, now);
    return true;
  }

  /** A staff message in the conversation, or a messaging block on the number, ends the bot for good. */
  private async mustStop(conversation: WhatsAppConversation): Promise<boolean> {
    const staffMessages = await this.prisma.whatsAppMessage.count({
      where: { conversationId: conversation.id, direction: 'out', sentByStaffId: { not: null } },
    });
    if (staffMessages > 0) return true;
    return this.leadCalls.messagesBlockedOnNumber(conversation.phone);
  }

  private async stop(conversationId: string, now: Date) {
    await this.prisma.whatsAppConversation.updateMany({
      where: { id: conversationId, botDoneAt: null },
      data: { botStep: 'stopped', botDoneAt: now },
    });
  }

  /** The state change for one inbound message, under a row lock so two quick messages never both take the same step. */
  private async advance(conversationId: string, message: { kind: 'text' | 'other'; body: string }, now: Date): Promise<BotTurn | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "WhatsAppConversation" WHERE "id" = ${conversationId} FOR UPDATE`;
      const fresh = await tx.whatsAppConversation.findUniqueOrThrow({ where: { id: conversationId } });
      if (fresh.botDoneAt || fresh.subjectId) return null;
      let turn: BotTurn;
      if (!fresh.botStep) {
        turn = botStart();
      } else if (isBotStep(fresh.botStep)) {
        // A photo, voice note or sticker is not an answer: nothing changes and nothing is asked again.
        if (message.kind !== 'text') return null;
        const previous = (fresh.botAnswers && typeof fresh.botAnswers === 'object' && !Array.isArray(fresh.botAnswers) ? fresh.botAnswers : {}) as BotAnswers;
        turn = botNext(fresh.botStep as BotStep, previous, message.body, isOfficeOpen(now));
      } else {
        return null;
      }
      await tx.whatsAppConversation.update({
        where: { id: conversationId },
        data: {
          botStep: turn.step ?? 'done',
          botAnswers: turn.answers as Prisma.InputJsonValue,
          botDoneAt: turn.step ? null : now,
        },
      });
      return turn;
    });
  }

  /** Sends each text as a free-text message and saves it as an outbound message of the chat. Stops at the first failure. */
  private async say(conversation: WhatsAppConversation, texts: string[], now: Date) {
    const send = this.provider.sendTextMessage?.bind(this.provider);
    for (const text of texts) {
      if (!send) {
        this.logger.warn('WhatsApp details bot: the provider cannot send free text, nothing sent');
        return;
      }
      const result = await runWithOutboxSubject({ subjectType: 'whatsapp_conversation', subjectId: conversation.id }, () => send(conversation.phone, text));
      await this.prisma.whatsAppMessage.create({
        data: {
          conversationId: conversation.id,
          direction: 'out',
          kind: BOT_MESSAGE_KIND,
          body: text,
          templateName: BOT_MESSAGE_KIND,
          providerMessageId: result.status === 'sent' && result.messageId ? result.messageId : null,
          status: result.status,
          errorCode: result.status === 'failed' ? result.errorCode ?? null : null,
          createdAt: now,
        },
      });
      await this.prisma.whatsAppConversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: now, lastMessagePreview: previewOf(text), ...(result.status === 'sent' ? { lastOutboundAt: now } : {}) },
      });
      if (result.status !== 'sent') return;
    }
  }
}
