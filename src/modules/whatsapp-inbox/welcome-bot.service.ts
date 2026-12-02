import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma, WhatsAppConversation } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER, type WhatsAppInteractive, type WhatsAppProvider, FREE_TEXT_TEMPLATE } from '../../common/whatsapp/whatsapp.interface';
import type { InboundWhatsAppMessage } from './meta-webhook';
import { BOT_ANSWER_LABELS, BOT_LANGUAGE_BUTTON, BOT_LANGUAGE_PROMPT, BOT_LANGUAGES, BOT_WORDS, type BotIntent, type BotLanguage } from './welcome-bot.texts';

/** The bot gives way to the agent after this long without an answer. */
export const BOT_IDLE_MS = 10 * 60 * 1000;
const INTENTS: BotIntent[] = ['job', 'staff', 'refer'];
const MAX_ANSWER = 200;

export function welcomeBotOn(): boolean {
  return (process.env.WHATSAPP_WELCOME_BOT ?? '').trim().toLowerCase() === 'on';
}

type Answers = Record<string, string>;

/**
 * 3 Dec 2026 (pending list item 14): the WhatsApp welcome bot (WHATSAPP_WELCOME_BOT=on).
 * Only for a number Laboura does not know yet (no job seeker, business or partner), and only
 * once: language (6), then "job / staff / refer" buttons, then up to 4 short questions. Each
 * answer waits for the agent as a draft (shown in the WhatsApp tab and used to start the
 * registration form). The conversation is assigned to an agent as usual all along; the bot
 * stops the moment an agent writes, or after 10 quiet minutes. Free-form replies inside the
 * 24-hour window (they just wrote), so no Meta template is needed.
 */
@Injectable()
export class WelcomeBotService {
  private readonly logger = new Logger(WelcomeBotService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(WHATSAPP_PROVIDER) private readonly provider: WhatsAppProvider,
  ) {}

  /** True when the bot answered this message (the off-shift auto reply is then not needed). */
  async onInbound(conversation: WhatsAppConversation, message: InboundWhatsAppMessage, now: Date): Promise<boolean> {
    try {
      if (!welcomeBotOn()) return false;
      const step = conversation.botStep;
      if (step === 'done' || step === 'handed') return false;
      if (!step) {
        if (conversation.subjectId) return false;
        // Only a first contact: never someone an agent has already written to.
        const agentWrote = await this.prisma.whatsAppMessage.findFirst({ where: { conversationId: conversation.id, direction: 'out', sentByStaffId: { not: null } }, select: { id: true } });
        if (agentWrote) return false;
        await this.save(conversation.id, { botStep: 'language', botStartedAt: now, botUpdatedAt: now, botAnswers: { firstMessage: message.body.slice(0, MAX_ANSWER) } });
        await this.sendLanguageChoice(conversation, now);
        return true;
      }
      // An agent took over since the bot started: the bot steps aside.
      const agentSince = await this.prisma.whatsAppMessage.findFirst({
        where: { conversationId: conversation.id, direction: 'out', sentByStaffId: { not: null }, createdAt: { gte: conversation.botStartedAt ?? now } },
        select: { id: true },
      });
      if (agentSince) {
        await this.save(conversation.id, { botStep: 'handed', botUpdatedAt: now });
        return false;
      }
      return await this.advance(conversation, message, now);
    } catch (error) {
      this.logger.warn(`Welcome bot skipped for conversation ${conversation.id}: ${(error as Error).message}`);
      return false;
    }
  }

  private async advance(conversation: WhatsAppConversation, message: InboundWhatsAppMessage, now: Date): Promise<boolean> {
    const step = conversation.botStep!;
    const answers: Answers = { ...((conversation.botAnswers as Answers | null) ?? {}) };
    if (step === 'language') {
      const language = this.pickLanguage(message);
      if (!language) {
        await this.sendLanguageChoice(conversation, now);
        return true;
      }
      await this.save(conversation.id, { botStep: 'intent', botLanguage: language, botUpdatedAt: now });
      await this.sendIntentChoice(conversation, language, now);
      return true;
    }
    const language = (conversation.botLanguage as BotLanguage | null) ?? 'en';
    const words = BOT_WORDS[language] ?? BOT_WORDS.en;
    if (step === 'intent') {
      const intent = this.pickIntent(message, language);
      if (!intent) {
        await this.sendText(conversation, words.pickOne, now);
        await this.sendIntentChoice(conversation, language, now);
        return true;
      }
      await this.save(conversation.id, { botStep: 'q1', botIntent: intent, botUpdatedAt: now });
      await this.sendText(conversation, words.questions[intent][0]!, now);
      return true;
    }
    const intent = (conversation.botIntent as BotIntent | null) ?? 'job';
    const index = Number(step.replace(/^q/, '')) - 1;
    const questions = words.questions[intent];
    if (!Number.isInteger(index) || index < 0 || index >= questions.length) return false;
    answers[`q${index + 1}`] = message.body.replace(/\s+/g, ' ').trim().slice(0, MAX_ANSWER);
    if (index + 1 < questions.length) {
      await this.save(conversation.id, { botStep: `q${index + 2}`, botAnswers: answers, botUpdatedAt: now });
      await this.sendText(conversation, questions[index + 1]!, now);
      return true;
    }
    await this.save(conversation.id, { botStep: 'done', botAnswers: answers, botUpdatedAt: now });
    const appLink = (process.env.LABOURA_APP_URL ?? '').trim();
    await this.sendText(conversation, appLink ? `${words.done}\n\n${words.app.replace('{link}', appLink)}` : words.done, now);
    await this.noteForAgent(conversation.id, intent, language, answers, now);
    return true;
  }

  /** Every couple of minutes (the inbox sweep): a bot waiting 10 minutes for an answer gives way to the agent. */
  async handOverIdle(now: Date): Promise<number> {
    if (!welcomeBotOn()) return 0;
    const idle = await this.prisma.whatsAppConversation.findMany({
      where: { botStep: { in: ['language', 'intent', 'q1', 'q2', 'q3', 'q4'] }, botUpdatedAt: { lt: new Date(now.getTime() - BOT_IDLE_MS) } },
      select: { id: true, botIntent: true, botLanguage: true, botAnswers: true },
      take: 200,
    });
    for (const row of idle) {
      await this.save(row.id, { botStep: 'handed', botUpdatedAt: now });
      const answers = (row.botAnswers as Answers | null) ?? {};
      if (row.botIntent && Object.keys(answers).some((k) => /^q\d$/.test(k))) {
        await this.noteForAgent(row.id, row.botIntent as BotIntent, (row.botLanguage as BotLanguage | null) ?? 'en', answers, now);
      }
    }
    return idle.length;
  }

  /** The answers, labelled in English, for the agent and for the registration form. */
  static draftOf(conversation: Pick<WhatsAppConversation, 'botIntent' | 'botLanguage' | 'botAnswers' | 'botStep'>) {
    if (!conversation.botIntent && !conversation.botLanguage) return null;
    const intent = (conversation.botIntent as BotIntent | null) ?? null;
    const answers = (conversation.botAnswers as Answers | null) ?? {};
    const labels = intent ? BOT_ANSWER_LABELS[intent] : [];
    return {
      step: conversation.botStep,
      language: conversation.botLanguage,
      intent,
      firstMessage: answers.firstMessage ?? null,
      answers: labels.map((label, i) => ({ label, value: answers[`q${i + 1}`] ?? null })).filter((row) => row.value),
      name: intent === 'staff' ? answers.q4 ?? null : answers.q1 ?? null,
    };
  }

  private pickLanguage(message: InboundWhatsAppMessage): BotLanguage | null {
    const id = message.replyId ?? '';
    const byId = BOT_LANGUAGES.find((l) => id === `lang_${l.code}`);
    if (byId) return byId.code;
    const text = message.body.trim().toLowerCase();
    const n = Number(text);
    if (Number.isInteger(n) && n >= 1 && n <= BOT_LANGUAGES.length) return BOT_LANGUAGES[n - 1]!.code;
    const byWord = BOT_LANGUAGES.find((l) => l.title.toLowerCase().split(/[ ()]+/).filter(Boolean).some((w) => w === text));
    return byWord?.code ?? null;
  }

  private pickIntent(message: InboundWhatsAppMessage, language: BotLanguage): BotIntent | null {
    const id = message.replyId ?? '';
    const byId = INTENTS.find((intent) => id === `intent_${intent}`);
    if (byId) return byId;
    const text = message.body.trim().toLowerCase();
    const n = Number(text);
    if (Number.isInteger(n) && n >= 1 && n <= 3) return INTENTS[n - 1]!;
    const words = BOT_WORDS[language];
    return INTENTS.find((intent) => words[intent].toLowerCase() === text) ?? null;
  }

  private async sendLanguageChoice(conversation: WhatsAppConversation, now: Date) {
    const rows = BOT_LANGUAGES.map((l) => ({ id: `lang_${l.code}`, title: l.title }));
    await this.sendChoice(conversation, { kind: 'list', body: BOT_LANGUAGE_PROMPT, button: BOT_LANGUAGE_BUTTON, rows }, now);
  }

  private async sendIntentChoice(conversation: WhatsAppConversation, language: BotLanguage, now: Date) {
    const words = BOT_WORDS[language];
    await this.sendChoice(conversation, { kind: 'buttons', body: words.intro, buttons: INTENTS.map((intent) => ({ id: `intent_${intent}`, title: words[intent] })) }, now);
  }

  /** Buttons or a list when the provider can; numbered text otherwise. */
  private async sendChoice(conversation: WhatsAppConversation, interactive: WhatsAppInteractive, now: Date) {
    const options = interactive.kind === 'list' ? interactive.rows : interactive.buttons;
    const asText = `${interactive.body}\n\n${options.map((o, i) => `${i + 1}. ${o.title}`).join('\n')}`;
    const result = this.provider.sendInteractive
      ? await this.provider.sendInteractive(conversation.phone, interactive)
      : this.provider.sendTextMessage
        ? await this.provider.sendTextMessage(conversation.phone, asText)
        : null;
    if (result) await this.record(conversation, asText, result, now);
  }

  private async sendText(conversation: WhatsAppConversation, text: string, now: Date) {
    if (!this.provider.sendTextMessage) return;
    const result = await this.provider.sendTextMessage(conversation.phone, text);
    await this.record(conversation, text, result, now);
  }

  private async record(conversation: WhatsAppConversation, text: string, result: { status: string; messageId?: string }, now: Date) {
    await this.prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: 'out',
        kind: 'auto',
        body: text,
        templateName: FREE_TEXT_TEMPLATE,
        providerMessageId: result.status === 'sent' && result.messageId ? result.messageId : null,
        status: result.status,
        createdAt: now,
      },
    });
  }

  /** One line in the thread with what the person told the bot (no message is sent). */
  private async noteForAgent(conversationId: string, intent: BotIntent, language: BotLanguage, answers: Answers, now: Date) {
    const labels = BOT_ANSWER_LABELS[intent];
    const lines = labels.map((label, i) => (answers[`q${i + 1}`] ? `${label}: ${answers[`q${i + 1}`]}` : null)).filter(Boolean);
    const intentWords: Record<BotIntent, string> = { job: 'Needs a job', staff: 'Needs staff', refer: 'Wants to refer people' };
    await this.prisma.whatsAppMessage.create({
      data: {
        conversationId,
        direction: 'in',
        kind: 'other',
        body: `[Welcome bot] ${intentWords[intent]} · language ${language}${lines.length ? ` · ${lines.join(' · ')}` : ''}`,
        status: 'received',
        createdAt: new Date(now.getTime() + 1),
      },
    });
  }

  private async save(id: string, data: { botStep?: string; botLanguage?: string; botIntent?: string; botAnswers?: Answers; botStartedAt?: Date; botUpdatedAt?: Date }) {
    await this.prisma.whatsAppConversation.update({
      where: { id },
      data: {
        botStep: data.botStep,
        botLanguage: data.botLanguage,
        botIntent: data.botIntent,
        botAnswers: data.botAnswers as Prisma.InputJsonValue | undefined,
        botStartedAt: data.botStartedAt,
        botUpdatedAt: data.botUpdatedAt,
      },
    });
  }
}
