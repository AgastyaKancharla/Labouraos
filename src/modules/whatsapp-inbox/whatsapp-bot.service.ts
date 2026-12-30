import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, WhatsAppConversation } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { WHATSAPP_PROVIDER, WhatsAppMessageResult, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import { isOfficeOpen } from '../../common/office-hours';
import { runWithOutboxSubject } from '../../common/safe-recipients/safe-recipients';
import { inQuietHours } from '../message/quiet-hours';
import { PricingService } from '../pricing/pricing.service';
import { LeadCallService } from './lead-call.service';
import { previewOf } from './whatsapp-inbox-view';
import { BotContext, BotReply, BotTurn, answersOf, asksForCall, botNext, botNudge, botStart, detailsNudge, isDetailsStep, lateDetails, upgradeV1 } from './whatsapp-bot';
import { numberedChoices } from './whatsapp-bot-text';

/** The kind and template name saved on every message the bot sends, so the agent sees the chat as it happened. */
export const BOT_MESSAGE_KIND = 'bot';

/** How recent the first incoming message must be for the bot to start (a new chat, not an older one). */
export const BOT_FIRST_MESSAGE_WINDOW_MS = 10 * 60 * 1000;

/** Details bot v2 (owner, 18 Dec 2026): one nudge after this much quiet while the bot waits on an answer. */
export const BOT_NUDGE_AFTER_MS = 30 * 60 * 1000;

/** How long after the thank-you of a one-message chat a last answer is still read into the details. */
export const BOT_LATE_ANSWER_MS = 10 * 60 * 1000;

/** Meta's 24-hour window for free messages after the person's last message (as REPLY_WINDOW_MS in the inbox service). */
const FREE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A nudge goes only well inside that window. */
const NUDGE_WINDOW_MARGIN_MS = 10 * 60 * 1000;

/** Adult age when the pricing policy cannot be read (PricingPolicy.adultMinimumAge's default). */
const DEFAULT_MIN_AGE = 18;

/** One incoming message as the bot sees it (`interactiveId`: the id of the button tapped; `mediaType`: audio for a voice note). */
export interface BotInboundMessage {
  kind: 'text' | 'other';
  body: string;
  interactiveId?: string | null;
  mediaType?: string | null;
}

/** What else is known about the chat: the click-to-WhatsApp ad it came from, if any. */
export interface BotInboundContext {
  ad: { sourceId: string; headline: string | null; body: string | null } | null;
}

/**
 * The WhatsApp details bot's engine (v1 16 Dec 2026, v2 owner, 18 Dec 2026; the rules are in
 * whatsapp-bot.ts, every word in whatsapp-bot-text.ts). Called by WhatsAppInboxService for every
 * inbound message after the message and conversation are saved, and by the WhatsApp sweep job
 * for the one nudge (sweepNudges).
 *
 * - Only a NEW person: a conversation with no job seeker / business / partner record, whose very
 *   first message this is. Older conversations (written before the bot existed) are left alone.
 * - Free messages only (the person wrote to us within 24 hours). Questions with choices go as
 *   reply buttons when the provider can send them, else as text with "Reply 1 / 2 / 3".
 * - The bot stops for good (botDoneAt) as soon as any staff member has sent a message in the
 *   conversation, the conversation is linked to a record, or the number is on a wrong-number /
 *   do-not-call block. It also ends itself: the last answer (done), under the adult age
 *   (under_age), or they asked for a call (call_me: the chat is marked urgent, "Wants a call").
 * - Day and night: office hours only choose the closing sentence. The nudge keeps the quiet
 *   hours of the other automatic messages of the sweep (no message 9 PM to 9 AM).
 * - The answers are personal data: kept on the conversation, never in the audit log, cleared when
 *   the conversation is anonymised (whatsapp-retention.ts).
 */
@Injectable()
export class WhatsAppBotService {
  private readonly logger = new Logger(WhatsAppBotService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly leadCalls: LeadCallService,
    private readonly pricing: PricingService,
    @Inject(WHATSAPP_PROVIDER) private readonly provider: WhatsAppProvider,
    private readonly switches: RuntimeSwitchService,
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

  private async run(conversation: WhatsAppConversation, message: BotInboundMessage, now: Date, context?: BotInboundContext): Promise<boolean> {
    // A person with a record gets only the existing reply rules.
    if (conversation.subjectType || conversation.subjectId) {
      if (conversation.botStep && !conversation.botDoneAt) await this.stop(conversation.id, now);
      return false;
    }
    // Owner, 30 Dec 2026: the old form bot is off (switch old_form_bot). Nothing is asked or promised; a form in the middle ends,
    // and "call me" still marks the chat. True: no "we will call you" off-shift reply goes in its place either.
    if (!conversation.botDoneAt && !(await this.switches.isOn('old_form_bot'))) {
      if (conversation.botStep) await this.stop(conversation.id, now);
      if (message.kind === 'text' && !conversation.urgentAt && asksForCall(message.body)) {
        await this.prisma.whatsAppConversation.updateMany({ where: { id: conversation.id, urgentAt: null }, data: { urgentAt: now } });
      }
      return true;
    }
    if (conversation.botDoneAt) {
      // After the bot's own end, "call me" still marks the chat (no message: the agent takes it from here).
      if (message.kind === 'text' && !conversation.urgentAt && (conversation.botStep === 'done' || conversation.botStep === 'under_age') && asksForCall(message.body)) {
        await this.prisma.whatsAppConversation.updateMany({ where: { id: conversation.id, urgentAt: null }, data: { urgentAt: now } });
      }
      if (message.kind === 'text') await this.readLate(conversation, message.body, now);
      return true;
    }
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
    const ctx = await this.contextFor(conversation, now, context);
    const turn = await this.advance(conversation.id, message, ctx, now);
    if (turn) await this.say(conversation, turn.replies, now);
    return true;
  }

  /** A one-message chat that has just been thanked: the answer still on its way fills the gap. Nothing is sent. */
  private async readLate(conversation: WhatsAppConversation, body: string, now: Date) {
    const fresh = (c: WhatsAppConversation) => c.botStep === 'done' && c.botDoneAt !== null && now.getTime() - c.botDoneAt.getTime() <= BOT_LATE_ANSWER_MS && answersOf(c.botAnswers).v === 3;
    if (!fresh(conversation) || (await this.mustStop(conversation))) return;
    const ctx = await this.contextFor(conversation, now);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "WhatsAppConversation" WHERE "id" = ${conversation.id} FOR UPDATE`;
      const locked = await tx.whatsAppConversation.findUniqueOrThrow({ where: { id: conversation.id } });
      if (!fresh(locked) || locked.subjectId) return;
      const answers = lateDetails(answersOf(locked.botAnswers), body, ctx);
      if (!answers) return;
      await tx.whatsAppConversation.update({ where: { id: locked.id }, data: { botAnswers: answers as Prisma.InputJsonValue } });
    });
  }

  /** The trade list only where a question may need it (the start, job or staff, kind of job); the adult age at the age question. */
  private async contextFor(conversation: WhatsAppConversation, now: Date, context?: BotInboundContext): Promise<BotContext> {
    const step = conversation.botStep;
    // A one-message chat reads the trade and the age out of any reply.
    const oneMessageChat = answersOf(conversation.botAnswers).v === 3;
    const needsTrades = !step || step === 'kind' || step === 'trade' || step === 'work' || oneMessageChat;
    const [trades, minAge] = await Promise.all([
      needsTrades ? this.prisma.trade.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { name: true } }).then((rows) => rows.map((r) => r.name)) : Promise.resolve([] as string[]),
      step === 'age' || oneMessageChat ? this.minAge() : Promise.resolve(DEFAULT_MIN_AGE),
    ]);
    // Read only for a new chat: a chat already begun keeps the flow it began with.
    const oneMessage = !step && (await this.switches.isOn('bot_one_message'));
    return { ad: context?.ad ?? null, trades, officeOpen: isOfficeOpen(now), minAge, now, oneMessage };
  }

  private async minAge(): Promise<number> {
    try {
      const age = (await this.pricing.current()).adultMinimumAge;
      return Number.isInteger(age) && age > 0 ? age : DEFAULT_MIN_AGE;
    } catch {
      return DEFAULT_MIN_AGE;
    }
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
  private async advance(conversationId: string, message: BotInboundMessage, ctx: BotContext, now: Date): Promise<BotTurn | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "WhatsAppConversation" WHERE "id" = ${conversationId} FOR UPDATE`;
      const fresh = await tx.whatsAppConversation.findUniqueOrThrow({ where: { id: conversationId } });
      if (fresh.botDoneAt || fresh.subjectId) return null;
      const input = { kind: message.kind, body: message.body, interactiveId: message.interactiveId ?? null, mediaType: message.mediaType ?? null };
      let turn: BotTurn | null;
      if (!fresh.botStep) {
        turn = botStart(input, ctx);
      } else {
        // A v1 chat (16 Dec) carries on with its waiting step mapped to v2.
        const state = upgradeV1(fresh.botStep, answersOf(fresh.botAnswers));
        turn = state ? botNext(state.step, state.answers, input, ctx) : null;
      }
      if (!turn) return null;
      await tx.whatsAppConversation.update({
        where: { id: conversationId },
        data: {
          botStep: turn.end ?? turn.step ?? 'done',
          botAnswers: turn.answers as Prisma.InputJsonValue,
          botDoneAt: turn.end ? now : null,
          // They asked for a call: "Wants a call" for the agents (the first time counts).
          urgentAt: turn.urgent && !fresh.urgentAt ? now : undefined,
        },
      });
      return turn;
    });
  }

  /**
   * The WhatsApp sweep (every 2 minutes): ONE nudge per chat after 30 minutes of quiet while the
   * bot waits on an answer, inside the 24-hour window, never in quiet hours (9 PM to 9 AM, like the
   * sweep's other automatic messages). The nudge repeats the waiting question; for a one-message
   * chat it asks only for the items still missing.
   */
  async sweepNudges(now: Date): Promise<{ nudged: number; quietHours?: true }> {
    if (!(await this.switches.isOn('old_form_bot'))) return { nudged: 0 };
    if (inQuietHours(now)) return { nudged: 0, quietHours: true };
    const quietSince = new Date(now.getTime() - BOT_NUDGE_AFTER_MS);
    const windowFrom = new Date(now.getTime() - FREE_WINDOW_MS + NUDGE_WINDOW_MARGIN_MS);
    const due: Prisma.WhatsAppConversationWhereInput = {
      status: 'open',
      subjectId: null,
      botStep: { not: null },
      botDoneAt: null,
      botNudgedAt: null,
      lastMessageAt: { lte: quietSince },
      lastInboundAt: { gte: windowFrom },
    };
    const rows = await this.prisma.whatsAppConversation.findMany({ where: due, orderBy: { lastMessageAt: 'asc' }, take: 100 });
    let nudged = 0;
    for (const conversation of rows) {
      try {
        if (await this.mustStop(conversation)) {
          await this.stop(conversation.id, now);
          continue;
        }
        const nudge = await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "WhatsAppConversation" WHERE "id" = ${conversation.id} FOR UPDATE`;
          const fresh = await tx.whatsAppConversation.findFirst({ where: { id: conversation.id, ...due } });
          if (!fresh?.botStep) return null;
          // Marked first: a failed send is not tried again (one nudge per chat).
          await tx.whatsAppConversation.update({ where: { id: fresh.id }, data: { botNudgedAt: now } });
          const state = upgradeV1(fresh.botStep, answersOf(fresh.botAnswers));
          if (!state) return null;
          if (!isDetailsStep(state.step)) return botNudge(state.step);
          const missing = detailsNudge(state.step, state.answers);
          await tx.whatsAppConversation.update({ where: { id: fresh.id }, data: { botAnswers: missing.answers as Prisma.InputJsonValue } });
          return missing.reply;
        });
        if (!nudge) continue;
        await this.say(conversation, [nudge], now);
        nudged += 1;
      } catch (error) {
        this.logger.warn(`WhatsApp details bot nudge failed on conversation ${conversation.id}: ${error instanceof Error ? error.message : 'unknown error'}`);
      }
    }
    return { nudged };
  }

  /**
   * Sends each message and saves it as an outbound message of the chat. A question with choices goes as
   * reply buttons; with a provider that has no buttons, as text with numbered choices ("Reply 1 / 2 / 3").
   * There is no template for a bot message, so with a provider that cannot send free text nothing is sent.
   * Stops at the first failure.
   */
  private async say(conversation: Pick<WhatsAppConversation, 'id' | 'phone'>, replies: BotReply[], now: Date) {
    const sendText = this.provider.sendTextMessage?.bind(this.provider);
    const sendButtons = this.provider.sendButtonsMessage?.bind(this.provider);
    for (const r of replies) {
      const buttons = r.buttons?.length ? r.buttons : null;
      let body: string;
      let send: () => Promise<WhatsAppMessageResult>;
      if (buttons && sendButtons) {
        // What the agent sees: the text, then the buttons as they showed.
        body = `${r.text}\n\n${buttons.map((b) => `[${b.title}]`).join('  ')}`;
        send = () => sendButtons(conversation.phone, r.text, buttons);
      } else if (sendText) {
        body = buttons ? `${r.text}\n\n${numberedChoices(buttons)}` : r.text;
        const text = body;
        send = () => sendText(conversation.phone, text);
      } else {
        this.logger.warn('WhatsApp details bot: the provider cannot send free text, nothing sent');
        return;
      }
      const result = await runWithOutboxSubject({ subjectType: 'whatsapp_conversation', subjectId: conversation.id }, send);
      await this.prisma.whatsAppMessage.create({
        data: {
          conversationId: conversation.id,
          direction: 'out',
          kind: BOT_MESSAGE_KIND,
          body,
          templateName: BOT_MESSAGE_KIND,
          providerMessageId: result.status === 'sent' && result.messageId ? result.messageId : null,
          status: result.status,
          errorCode: result.status === 'failed' ? result.errorCode ?? null : null,
          createdAt: now,
        },
      });
      await this.prisma.whatsAppConversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: now, lastMessagePreview: previewOf(r.text), lastOutboundAt: result.status === 'sent' ? now : undefined },
      });
      if (result.status !== 'sent') return;
    }
  }
}
