import { Injectable } from '@nestjs/common';
import { AppChatConversation, AppChatMessage, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { firstName } from '../customer-account/customer-account.service';
import { AppChatAgentPicker } from './app-chat-agent-picker';
import {
  agentsOnline,
  AppChatHandoffTopic,
  appChatHours,
  AppChatStatus,
  ChatButton,
  ChatButtonKind,
  ChatKey,
  ChatParams,
  englishText,
} from './app-chat.constants';

/** A bot or system line to add (the app translates `textKey` with `params`). */
export interface ChatLine {
  sender: 'bot' | 'system';
  textKey: ChatKey;
  params?: ChatParams | null;
  buttons?: ChatButton[] | null;
}

/** Message as the customer app sees it (docs/customer-app-api.md §24). */
export interface CustomerChatMessage {
  id: string;
  sender: 'customer' | 'bot' | 'agent' | 'system';
  body: string | null;
  textKey: string | null;
  params: ChatParams | null;
  buttons: ChatButton[] | null;
  /** For a customer's tap: the button tapped (the app shows its label, appchat.btn.<id>). */
  tappedButtonId: string | null;
  createdAt: Date;
}

/** Conversation as the customer app sees it. */
export interface CustomerChatConversation {
  id: string;
  status: AppChatStatus;
  agentFirstName: string | null;
  language: string;
}

export function asParams(value: Prisma.JsonValue | null): ChatParams | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: ChatParams = {};
  for (const [key, v] of Object.entries(value)) if (typeof v === 'string' || typeof v === 'number') out[key] = v;
  return out;
}

export function asButtons(value: Prisma.JsonValue | null): ChatButton[] | null {
  if (!Array.isArray(value)) return null;
  const out: ChatButton[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const b = item as Record<string, unknown>;
    if (typeof b.id !== 'string' || typeof b.labelKey !== 'string' || typeof b.kind !== 'string') continue;
    const kind: ChatButtonKind = b.kind === 'route' ? 'route' : b.kind === 'confirm' ? 'confirm' : b.kind === 'cancel' ? 'cancel' : 'action';
    out.push(typeof b.route === 'string' ? { id: b.id, labelKey: b.labelKey, kind, route: b.route } : { id: b.id, labelKey: b.labelKey, kind });
  }
  return out;
}

export function customerMessage(row: AppChatMessage): CustomerChatMessage {
  const sender = row.sender === 'customer' || row.sender === 'agent' || row.sender === 'system' ? row.sender : 'bot';
  return {
    id: row.id,
    sender,
    body: row.body,
    textKey: row.textKey,
    params: asParams(row.params),
    buttons: asButtons(row.buttons),
    tappedButtonId: row.tappedButtonId,
    createdAt: row.createdAt,
  };
}

function jsonOrNull(value: ChatParams | ChatButton[] | null | undefined): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value === null || value === undefined) return Prisma.DbNull;
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/** A unique-index clash (P2002): the one open conversation per profile already exists. */
export function isUniqueClash(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002';
}

/**
 * The writes every part of the app chat shares: messages in order, the hand-off to a person and the
 * conversation's shape for the app. Message rows are written one by one with increasing times, so the
 * app's "after this message" polling never misses or repeats one.
 */
@Injectable()
export class AppChatStore {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly picker: AppChatAgentPicker,
  ) {}

  /** Bot and system lines, in order, `now` + 1 ms each (after the latest message already there). */
  async addLines(conversationId: string, lines: ChatLine[], now: Date): Promise<AppChatMessage[]> {
    const start = await this.nextTime(conversationId, now);
    const out: AppChatMessage[] = [];
    for (const [i, line] of lines.entries()) {
      out.push(
        await this.prisma.appChatMessage.create({
          data: {
            conversationId,
            sender: line.sender,
            textKey: line.textKey,
            params: jsonOrNull(line.params),
            englishText: englishText(line.textKey, line.params),
            buttons: jsonOrNull(line.buttons),
            createdAt: new Date(start.getTime() + i),
          },
        }),
      );
    }
    return out;
  }

  /** A customer's typed text or button tap. */
  async addCustomer(conversationId: string, input: { body: string | null; tappedButtonId: string | null }, now: Date): Promise<AppChatMessage> {
    const at = await this.nextTime(conversationId, now);
    return this.prisma.appChatMessage.create({
      data: { conversationId, sender: 'customer', body: input.body, tappedButtonId: input.tappedButtonId, createdAt: at },
    });
  }

  /** An agent's reply. */
  async addAgent(conversationId: string, staffId: string, body: string, now: Date): Promise<AppChatMessage> {
    const at = await this.nextTime(conversationId, now);
    return this.prisma.appChatMessage.create({
      data: { conversationId, sender: 'agent', staffId, body, createdAt: at },
    });
  }

  /** Never before the latest message already in the chat (two requests in the same millisecond keep their order). */
  private async nextTime(conversationId: string, now: Date): Promise<Date> {
    const last = await this.prisma.appChatMessage.findFirst({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return last && last.createdAt.getTime() >= now.getTime() ? new Date(last.createdAt.getTime() + 1) : now;
  }

  /** The latest bot message (its buttons are the only ones a tap may use). */
  latestBot(conversationId: string): Promise<AppChatMessage | null> {
    return this.prisma.appChatMessage.findFirst({ where: { conversationId, sender: 'bot' }, orderBy: { createdAt: 'desc' } });
  }

  async customerConversation(row: AppChatConversation): Promise<CustomerChatConversation> {
    let agentFirstName: string | null = null;
    if (row.assignedStaffId && row.status !== 'bot') {
      const staff = await this.prisma.staff.findUnique({ where: { id: row.assignedStaffId }, select: { name: true } });
      agentFirstName = firstName(staff?.name);
    }
    const status = (['bot', 'waiting', 'with_agent', 'closed'] as const).find((s) => s === row.status) ?? 'bot';
    return { id: row.id, status, agentFirstName, language: row.language };
  }

  /**
   * Hand the chat to a person (plan, "Hand-off"): status waiting, the topic, the times, a system message.
   * Inside the agents' hours it is given at once to a call agent logged in now (language first, in turn);
   * outside them (or with nobody logged in) it waits unassigned, and the console's next request assigns it.
   * Only from `bot` (a second hand-off changes nothing). Audited `app_chat.handoff` (never the text).
   */
  async handOff(conversation: AppChatConversation, topic: AppChatHandoffTopic, now: Date, actorId: string): Promise<AppChatMessage[]> {
    const hours = appChatHours();
    const online = agentsOnline(now, hours);
    const staffId = online ? (await this.picker.round(now)).pick(conversation.language) : null;
    const moved = await this.prisma.appChatConversation.updateMany({
      where: { id: conversation.id, status: 'bot' },
      data: {
        status: 'waiting',
        handoffTopic: topic,
        handoffAt: now,
        waitingSince: now,
        lastCustomerAt: now,
        assignedStaffId: staffId,
        assignedAt: staffId ? now : null,
      },
    });
    if (moved.count === 0) return [];
    await this.audit.log({
      actorId,
      action: 'app_chat.handoff',
      entityType: 'app_chat_conversation',
      entityCode: conversation.id,
      before: { status: 'bot' },
      after: { status: 'waiting', topic, assignedStaffId: staffId, agentsOnline: online },
    });
    return this.addLines(
      conversation.id,
      [online
        ? { sender: 'system', textKey: 'appchat.sys.handoffNow' }
        : { sender: 'system', textKey: 'appchat.sys.handoffLater', params: { from: hours.from, to: hours.to } }],
      now,
    );
  }

  /**
   * Waiting chats nobody has yet, given to the call agents logged in now (inside the agents' hours only):
   * the morning picks up what waited overnight, and a chat that found nobody logged in is tried again.
   * Called by the console's list and badge requests (no scheduled job). Returns how many were given.
   */
  async assignWaiting(now: Date): Promise<number> {
    if (!agentsOnline(now, appChatHours())) return 0;
    const waiting = await this.prisma.appChatConversation.findMany({
      where: { status: 'waiting', assignedStaffId: null },
      orderBy: { handoffAt: 'asc' },
      take: 50,
      select: { id: true, language: true },
    });
    if (waiting.length === 0) return 0;
    const round = await this.picker.round(now);
    let given = 0;
    for (const chat of waiting) {
      const staffId = round.pick(chat.language);
      if (!staffId) break;
      const done = await this.prisma.appChatConversation.updateMany({
        where: { id: chat.id, status: 'waiting', assignedStaffId: null },
        data: { assignedStaffId: staffId, assignedAt: now },
      });
      if (done.count === 0) continue;
      given += 1;
      await this.audit.log({
        actorId: 'system',
        action: 'app_chat.assigned',
        entityType: 'app_chat_conversation',
        entityCode: chat.id,
        before: { assignedStaffId: null },
        after: { assignedStaffId: staffId, reason: 'fair_share' },
      });
    }
    return given;
  }
}
