import { ConflictException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AppChat, Prisma } from '@prisma/client';
import { BusyGate } from '../../common/busy-gate';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { CustomerNotificationService } from '../customer-notification/customer-notification.service';
import { AppAssistantService } from './app-assistant.service';
import {
  APP_CHAT_TOPICS, ASSISTANT_PER_DAY, ASSISTANT_PER_HOUR, type HandoverReason, MAX_MESSAGE, MESSAGES_PER_HOUR, nextOpening, QUIET_CLOSE_HOURS, teamIsOpen,
} from './app-chat.constants';

type Body = Record<string, unknown>;
const HOUR_MS = 3600_000;
const OPEN = { not: 'closed' } as const;
const LANGUAGES: Record<string, string> = { en: 'English', hi: 'Hindi', kn: 'Kannada', te: 'Telugu', ta: 'Tamil', ml: 'Malayalam' };

function invalid(message: string, field: string): CustomerApiError {
  return new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message, { field });
}
const unique = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * The Contact page of the Laboura app (owner, 27 Dec 2026): the assistant answers first; a person takes over when it is
 * asked for, unsure, about money or upset. One open chat per account. The team's side is AppChatDeskService.
 */
@Injectable()
export class AppChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
    private readonly assistant: AppAssistantService,
  ) {}

  /** The open chat (or the last one, so the person can read it again), who answers now, and whether the assistant may be used. */
  async mine(accountId: string) {
    const now = this.clock.now();
    await this.closeQuiet(accountId, now);
    const [chat, assistantOn, agreed] = await Promise.all([
      this.prisma.appChat.findFirst({ where: { accountId }, orderBy: { createdAt: 'desc' } }),
      this.assistant.isOn(),
      this.prisma.appChat.findFirst({ where: { accountId, assistantAgreedAt: { not: null } }, select: { id: true } }),
    ]);
    const messages = chat
      ? await this.prisma.appChatMessage.findMany({
          where: { chatId: chat.id }, orderBy: { createdAt: 'desc' }, take: 100,
          select: { id: true, sender: true, text: true, reportedAt: true, createdAt: true, staff: { select: { name: true } } },
        })
      : [];
    const unread = messages.filter((m) => m.sender === 'staff' && (!chat?.customerReadAt || m.createdAt > chat.customerReadAt)).length;
    return {
      assistant: { on: assistantOn, agreed: Boolean(agreed), company: 'Anthropic' },
      team: { open: teamIsOpen(now), nextOpensAt: teamIsOpen(now) ? null : nextOpening(now) },
      unread,
      chat: chat
        ? {
            id: chat.id,
            status: chat.status,
            messages: messages.reverse().map((m) => ({
              id: m.id, sender: m.sender, text: m.text, at: m.createdAt, reported: Boolean(m.reportedAt),
              name: m.sender === 'staff' ? (m.staff?.name.trim().split(/\s+/)[0] ?? null) : null,
            })),
          }
        : null,
    };
  }

  /** How many answers of the team wait unread (the dot on the Contact tab). */
  async unread(accountId: string) {
    const chat = await this.prisma.appChat.findFirst({ where: { accountId }, orderBy: { createdAt: 'desc' }, select: { id: true, customerReadAt: true } });
    if (!chat) return { unread: 0 };
    return { unread: await this.prisma.appChatMessage.count({ where: { chatId: chat.id, sender: 'staff', ...(chat.customerReadAt ? { createdAt: { gt: chat.customerReadAt } } : {}) } }) };
  }

  /** One message of an account at a time, in order: taps in a row can neither pass the limits nor cross each other's answers. */
  private readonly turns = new Map<string, BusyGate>();

  async send(accountId: string, body: Body) {
    const turn = this.turns.get(accountId) ?? new BusyGate(1, 3);
    this.turns.set(accountId, turn);
    try {
      return await turn.run(() => this.sendInTurn(accountId, body));
    } finally {
      if (turn.idle) this.turns.delete(accountId);
    }
  }

  private async sendInTurn(accountId: string, body: Body) {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) throw invalid('Write a message first', 'text');
    if (text.length > MAX_MESSAGE) throw invalid(`A message can have ${MAX_MESSAGE} letters at most`, 'text');
    const now = this.clock.now();
    const mineSince = (since: Date, sender: string) => this.prisma.appChatMessage.count({ where: { sender, createdAt: { gte: since }, chat: { accountId } } });
    if ((await mineSince(new Date(now.getTime() - HOUR_MS), 'customer')) >= MESSAGES_PER_HOUR) {
      throw new CustomerApiError(HttpStatus.TOO_MANY_REQUESTS, CUSTOMER_ERROR_CODES.LIMIT_REACHED, 'Too many messages in one hour. Try again later or call us.');
    }
    const profile = typeof body.profileId === 'string' && body.profileId ? await this.scope.profile(accountId, body.profileId) : null;
    const chat = await this.openChat(accountId, profile, body.assistantAgreed === true, now);
    await this.write(chat.id, 'customer', text, now);

    if (chat.status !== 'assistant') {
      // Somebody of the team has it, or it waits for one: the wait starts with the first unanswered message.
      if (!chat.waitingSince) await this.prisma.appChat.update({ where: { id: chat.id }, data: { waitingSince: now } });
      return this.mine(accountId);
    }

    const agreed = chat.assistantAgreedAt !== null;
    const [hour, day] = await Promise.all([mineSince(new Date(now.getTime() - HOUR_MS), 'assistant'), mineSince(new Date(now.getTime() - 24 * HOUR_MS), 'assistant')]);
    if (body.toTeam === true) {
      await this.handOver(chat.id, 'asked', now);
      return this.mine(accountId);
    }
    if (!agreed || !(await this.assistant.isOn()) || hour >= ASSISTANT_PER_HOUR || day >= ASSISTANT_PER_DAY) {
      await this.handOver(chat.id, 'assistant_off', now);
      return this.mine(accountId);
    }

    const [turns, known, account] = await Promise.all([
      this.prisma.appChatMessage.findMany({ where: { chatId: chat.id, sender: { in: ['customer', 'assistant', 'staff'] } }, orderBy: { createdAt: 'desc' }, take: 12, select: { sender: true, text: true } }),
      this.assistant.facts(profile, now),
      this.prisma.customerAccount.findUnique({ where: { id: accountId }, select: { language: true } }),
    ]);
    const language = LANGUAGES[typeof body.language === 'string' ? body.language : (account?.language ?? 'en')] ?? 'English';
    const answer = await this.assistant.answer({ kind: chat.kind, firstName: known.firstName, facts: known.facts, language }, turns.reverse());
    // Always after the question, so the two never change places.
    const after = new Date(Math.max(this.clock.now().getTime(), now.getTime() + 1));
    // The team may have taken the chat, or the person closed it, while the computer was thinking.
    const still = await this.prisma.appChat.findUnique({ where: { id: chat.id }, select: { status: true } });
    if (still?.status !== 'assistant') return this.mine(accountId);
    if (!answer) {
      await this.handOver(chat.id, 'unsure', after);
      return this.mine(accountId);
    }
    await this.write(chat.id, 'assistant', answer.text, after);
    await this.prisma.appChat.update({ where: { id: chat.id }, data: { topic: answer.topic, summary: answer.summary || null } });
    if (answer.needPerson) await this.handOver(chat.id, answer.reason, after);
    return this.mine(accountId);
  }

  /** "Talk to our team". */
  async askForPerson(accountId: string) {
    const chat = await this.prisma.appChat.findFirst({ where: { accountId, status: 'assistant' } });
    if (chat) await this.handOver(chat.id, 'asked', this.clock.now());
    return this.mine(accountId);
  }

  async read(accountId: string) {
    const chat = await this.prisma.appChat.findFirst({ where: { accountId }, orderBy: { createdAt: 'desc' }, select: { id: true } });
    if (chat) await this.prisma.appChat.update({ where: { id: chat.id }, data: { customerReadAt: this.clock.now() } });
    return { unread: 0 };
  }

  /** "This is solved": the next message opens a new chat. */
  async close(accountId: string) {
    await this.prisma.appChat.updateMany({ where: { accountId, status: OPEN }, data: { status: 'closed', closedAt: this.clock.now(), closedBy: 'customer', waitingSince: null } });
    return this.mine(accountId);
  }

  /** "Report" under an answer of the assistant (Google Play's rule for AI answers): kept, and the team looks at it. */
  async report(accountId: string, messageId: string) {
    const message = await this.prisma.appChatMessage.findFirst({ where: { id: messageId, sender: 'assistant', chat: { accountId } }, select: { id: true, reportedAt: true } });
    if (!message) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.VALIDATION, 'Message not found');
    if (!message.reportedAt) await this.prisma.appChatMessage.update({ where: { id: message.id }, data: { reportedAt: this.clock.now() } });
    return this.mine(accountId);
  }

  private async openChat(accountId: string, profile: { id: string; kind: string } | null, agreedNow: boolean, now: Date): Promise<AppChat> {
    await this.closeQuiet(accountId, now);
    const existing = await this.prisma.appChat.findFirst({ where: { accountId, status: OPEN } });
    if (existing) {
      if (agreedNow && !existing.assistantAgreedAt) return this.prisma.appChat.update({ where: { id: existing.id }, data: { assistantAgreedAt: now } });
      return existing;
    }
    const agreedBefore = agreedNow ? null : await this.prisma.appChat.findFirst({ where: { accountId, assistantAgreedAt: { not: null } }, orderBy: { createdAt: 'desc' }, select: { assistantAgreedAt: true } });
    try {
      return await this.prisma.appChat.create({
        data: { accountId, profileId: profile?.id ?? null, kind: profile?.kind ?? null, assistantAgreedAt: agreedNow ? now : (agreedBefore?.assistantAgreedAt ?? null), lastMessageAt: now, createdAt: now },
      });
    } catch (error) {
      if (!unique(error)) throw error;
      return this.prisma.appChat.findFirstOrThrow({ where: { accountId, status: OPEN } });
    }
  }

  private async write(chatId: string, sender: 'customer' | 'assistant', text: string, at: Date) {
    await this.prisma.appChatMessage.create({ data: { chatId, sender, text, createdAt: at } });
    await this.prisma.appChat.update({ where: { id: chatId }, data: { lastMessageAt: at } });
  }

  private async handOver(chatId: string, reason: HandoverReason, now: Date) {
    await this.prisma.appChat.updateMany({ where: { id: chatId, status: 'assistant' }, data: { status: 'waiting', handoverReason: reason, waitingSince: now } });
  }

  /** Nothing said for a day and nobody waits for us: closed, so a new question starts clean. */
  private async closeQuiet(accountId: string, now: Date) {
    await this.prisma.appChat.updateMany({
      where: { accountId, status: OPEN, waitingSince: null, lastMessageAt: { lt: new Date(now.getTime() - QUIET_CLOSE_HOURS * HOUR_MS) } },
      data: { status: 'closed', closedAt: now, closedBy: 'quiet' },
    });
  }
}

/** The team's side: the chats that wait, taking one, answering, closing, and the CEO's numbers. */
@Injectable()
export class AppChatDeskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly notifications: CustomerNotificationService,
    private readonly lines: ReportingScopeService,
  ) {}

  /** Whose chats this person may open: nobody's yet and their own; a lead or manager also their people's; the CEO all. */
  private async mayOpen(staff: { id: string; role: string }): Promise<string[] | null> {
    if (staff.role === 'ceo') return null;
    return staff.role === 'call_agent' ? [staff.id] : [staff.id, ...(await this.lines.peopleUnder(staff.id))];
  }

  async list(staff: { id: string; role: string }, view: unknown) {
    const now = this.clock.now();
    const ids = await this.mayOpen(staff);
    const theirs: Prisma.AppChatWhereInput = ids ? { OR: [{ assignedStaffId: null }, { assignedStaffId: { in: ids } }] } : {};
    const where: Prisma.AppChatWhereInput =
      view === 'closed'
        ? { status: 'closed', handoverReason: { not: null }, ...theirs }
        : view === 'assistant'
          ? { status: 'assistant' }
          : { status: { in: ['waiting', 'with_staff'] }, ...theirs };
    const chats = await this.prisma.appChat.findMany({
      where,
      // Who waits longest comes first; the ones we answered come after.
      orderBy: view === 'closed' || view === 'assistant' ? [{ lastMessageAt: 'desc' }] : [{ waitingSince: { sort: 'asc', nulls: 'last' } }, { lastMessageAt: 'desc' }],
      take: 100,
      include: { assignedStaff: { select: { id: true, name: true } }, messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { sender: true, text: true } } },
    });
    const people = await this.people(chats);
    return {
      teamOpen: teamIsOpen(now),
      chats: chats.map((c) => ({ ...this.row(c, people.get(c.profileId ?? '') ?? null), assignedTo: c.assignedStaff, last: c.messages[0] ?? null })),
    };
  }

  /** For the menu's red number: chats that wait for a person's answer. */
  async waiting(staff: { id: string; role: string }) {
    const ids = await this.mayOpen(staff);
    return {
      waiting: await this.prisma.appChat.count({
        where: { status: { in: ['waiting', 'with_staff'] }, waitingSince: { not: null }, ...(ids ? { OR: [{ assignedStaffId: null }, { assignedStaffId: { in: ids } }] } : {}) },
      }),
    };
  }

  async one(staff: { id: string; role: string }, id: string) {
    const chat = await this.visible(staff, id);
    const [messages, people, assigned] = await Promise.all([
      this.prisma.appChatMessage.findMany({ where: { chatId: id }, orderBy: { createdAt: 'asc' }, take: 500, select: { id: true, sender: true, text: true, createdAt: true, reportedAt: true, staff: { select: { name: true } } } }),
      this.people([chat]),
      chat.assignedStaffId ? this.prisma.staff.findUnique({ where: { id: chat.assignedStaffId }, select: { id: true, name: true } }) : null,
    ]);
    return {
      ...this.row(chat, people.get(chat.profileId ?? '') ?? null),
      assignedTo: assigned,
      mine: chat.assignedStaffId === staff.id,
      messages: messages.map((m) => ({ id: m.id, sender: m.sender, text: m.text, at: m.createdAt, reported: Boolean(m.reportedAt), staffName: m.staff?.name ?? null })),
    };
  }

  /** The first who takes it has it. A lead, manager or the CEO can take over from an agent. */
  async take(staff: { id: string; role: string }, id: string) {
    const chat = await this.visible(staff, id);
    if (chat.status === 'closed') throw new ConflictException('This chat is closed');
    const taken = await this.prisma.appChat.updateMany({
      // Still as it was a moment ago: two people who tap at once cannot both get it.
      where: { id, status: OPEN, assignedStaffId: chat.assignedStaffId },
      data: { status: 'with_staff', assignedStaffId: staff.id },
    });
    if (taken.count !== 1) throw new ConflictException('Someone else has just taken this chat');
    // Taken from the assistant by a person of the team: it counts as handed over.
    if (!chat.handoverReason) await this.prisma.appChat.update({ where: { id }, data: { handoverReason: 'asked' } });
    return this.one(staff, id);
  }

  async reply(staff: { id: string; role: string }, id: string, body: Body) {
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > MAX_MESSAGE) throw invalid(`Write a message of up to ${MAX_MESSAGE} letters`, 'text');
    const before = await this.visible(staff, id);
    if (before.assignedStaffId !== staff.id || before.status !== 'with_staff') await this.take(staff, id);
    const now = this.clock.now();
    const message = await this.prisma.appChatMessage.create({ data: { chatId: id, sender: 'staff', staffId: staff.id, text, createdAt: now } });
    await this.prisma.appChat.update({ where: { id }, data: { waitingSince: null, lastMessageAt: now, firstStaffReplyAt: before.firstStaffReplyAt ?? now } });
    // The phone rings with "Laboura answered you"; the words themselves are read in the app.
    await this.notifications.notifySafely({ accountId: before.accountId }, 'chat_reply', {}, { dedupeKey: `chat:${message.id}` });
    return this.one(staff, id);
  }

  async close(staff: { id: string; role: string }, id: string, body: Body) {
    const chat = await this.visible(staff, id);
    const topic = body?.topic;
    if (topic !== undefined && !(APP_CHAT_TOPICS as readonly unknown[]).includes(topic)) throw invalid('Choose what it was about', 'topic');
    await this.prisma.appChat.updateMany({
      where: { id, status: OPEN },
      data: { status: 'closed', closedAt: this.clock.now(), closedBy: 'staff', waitingSince: null, assignedStaffId: chat.assignedStaffId ?? staff.id, topic: typeof topic === 'string' ? topic : chat.topic },
    });
    return this.one(staff, id);
  }

  /** The CEO's numbers: how many, how many the assistant solved alone, how long people waited, what they ask, bad answers. */
  async numbers(days: number) {
    const now = this.clock.now();
    const since = new Date(now.getTime() - days * 24 * HOUR_MS);
    const [chats, reported, waiting] = await Promise.all([
      this.prisma.appChat.findMany({ where: { createdAt: { gte: since } }, select: { kind: true, status: true, topic: true, handoverReason: true, createdAt: true, firstStaffReplyAt: true }, take: 20_000 }),
      this.prisma.appChatMessage.findMany({
        where: { reportedAt: { gte: since } }, orderBy: { reportedAt: 'desc' }, take: 50, select: { id: true, chatId: true, text: true, reportedAt: true },
      }),
      this.prisma.appChat.count({ where: { status: { in: ['waiting', 'with_staff'] }, waitingSince: { not: null } } }),
    ]);
    const handed = chats.filter((c) => c.handoverReason !== null);
    const waits = handed.flatMap((c) => (c.firstStaffReplyAt ? [c.firstStaffReplyAt.getTime() - c.createdAt.getTime()] : [])).sort((a, b) => a - b);
    const count = <T extends string>(values: (T | null)[]) =>
      Object.entries(values.reduce<Record<string, number>>((all, v) => ({ ...all, [v ?? 'other']: (all[v ?? 'other'] ?? 0) + 1 }), {})).map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n);
    return {
      days, waiting,
      chats: chats.length,
      solvedByAssistant: chats.filter((c) => c.handoverReason === null && c.status === 'closed').length,
      handedOver: handed.length,
      answeredByTeam: waits.length,
      middleWaitMinutes: waits.length ? Math.round(waits[Math.floor(waits.length / 2)]! / 60_000) : null,
      topics: count(chats.map((c) => c.topic)),
      reasons: count(handed.map((c) => c.handoverReason)),
      kinds: count(chats.map((c) => c.kind ?? 'none')),
      reported,
    };
  }

  private async visible(staff: { id: string; role: string }, id: string): Promise<AppChat> {
    const chat = await this.prisma.appChat.findUnique({ where: { id } });
    const ids = await this.mayOpen(staff);
    if (!chat || (ids && chat.assignedStaffId && !ids.includes(chat.assignedStaffId))) throw new NotFoundException('Chat not found');
    return chat;
  }

  private row(c: AppChat, person: { code: string; name: string } | null) {
    return {
      id: c.id, status: c.status, kind: c.kind, person, topic: c.topic, reason: c.handoverReason, summary: c.summary,
      waitingSince: c.waitingSince, lastMessageAt: c.lastMessageAt, createdAt: c.createdAt,
    };
  }

  /** Who it is, from the record the chat is about. No phone number here: the record page has it, with its own rules. */
  private async people(chats: { profileId: string | null }[]) {
    const ids = [...new Set(chats.flatMap((c) => (c.profileId ? [c.profileId] : [])))];
    const rows = ids.length
      ? await this.prisma.customerProfile.findMany({
          where: { id: { in: ids } },
          select: { id: true, jobSeeker: { select: { code: true, name: true } }, business: { select: { code: true, name: true } }, referral: { select: { code: true, name: true } } },
        })
      : [];
    return new Map(
      rows.map((r) => {
        return [r.id, r.jobSeeker ?? r.business ?? r.referral ?? null];
      }),
    );
  }
}
