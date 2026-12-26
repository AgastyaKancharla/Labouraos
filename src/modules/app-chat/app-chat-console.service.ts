import { BadRequestException, ForbiddenException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AppChatConversation, AppChatMessage, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { codedError } from '../../common/http/coded-error';
import { firstName } from '../customer-account/customer-account.service';
import { CustomerNotificationService } from '../customer-notification/customer-notification.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { AppChatClock } from './app-chat.clock';
import { AppChatStore, asParams } from './app-chat-store';
import { APP_CHAT_TEXT_MAX, BUTTON_LABELS_EN, ChatKey, englishText } from './app-chat.constants';

export interface ConsoleActor {
  id: string;
  role: string;
}

const OFFICE_ROLES = new Set(['team_lead', 'manager', 'ceo']);
const LIST_FILTERS = ['waiting', 'mine', 'all'] as const;
type ListFilter = (typeof LIST_FILTERS)[number];
/** A conversation page in the console (newest activity first). */
const LIST_LIMIT = 100;
/** Messages a chat pane shows (the whole bot history; a chat this long is rare). */
const THREAD_LIMIT = 500;
const PREVIEW_MAX = 80;

function preview(text: string | null): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  return t.length > PREVIEW_MAX ? `${t.slice(0, PREVIEW_MAX - 1)}…` : t;
}

/** A message as an agent reads it: typed text, a tapped button's label, or the bot's English. */
function englishOf(row: AppChatMessage): string {
  if (row.body) return row.body;
  if (row.tappedButtonId) return `[${BUTTON_LABELS_EN[row.tappedButtonId] ?? row.tappedButtonId}]`;
  if (row.textKey) return row.englishText ?? englishText(row.textKey as ChatKey, asParams(row.params));
  return '';
}

/**
 * The office console's "App chats" (plan, "Console API"): call agents answer the chats handed to a person.
 * Who sees what, as the WhatsApp inbox: a call agent his own chats and the waiting ones nobody has yet;
 * a Team Lead his team's (and unassigned ones), a Manager his tree's, the CEO all. Only chats that were
 * handed to a person show here (a chat that stayed with the bot is the customer's own). Agents read the
 * bot's messages in English; the customer's phone number is never in a chat. Every write is audited
 * (actor and conversation id, never the text).
 */
@Injectable()
export class AppChatConsoleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AppChatClock,
    private readonly store: AppChatStore,
    private readonly audit: AuditService,
    private readonly scope: ReportingScopeService,
    private readonly notifications: CustomerNotificationService,
  ) {}

  // ─── Visibility ─────────────────────────────────────────────────────────

  private async teamIds(actor: ConsoleActor): Promise<string[] | null> {
    if (actor.role === 'ceo') return null;
    return [actor.id, ...(await this.scope.peopleUnder(actor.id))];
  }

  /** The chats this person may see (all of them were handed to a person). */
  private async visibleWhere(actor: ConsoleActor): Promise<Prisma.AppChatConversationWhereInput> {
    const handedOff: Prisma.AppChatConversationWhereInput = { handoffAt: { not: null } };
    if (actor.role === 'call_agent') {
      return { AND: [handedOff, { OR: [{ assignedStaffId: actor.id }, { assignedStaffId: null, status: 'waiting' }] }] };
    }
    if (!OFFICE_ROLES.has(actor.role)) throw new ForbiddenException('Not allowed');
    const team = await this.teamIds(actor);
    if (!team) return handedOff;
    return { AND: [handedOff, { OR: [{ assignedStaffId: null }, { assignedStaffId: { in: team } }] }] };
  }

  /** One chat this person may see; another agent's or another team's is 404 (it is not theirs to know about). */
  private async load(actor: ConsoleActor, id: string): Promise<AppChatConversation> {
    const row = typeof id === 'string' && id.length > 0 && id.length <= 64
      ? await this.prisma.appChatConversation.findFirst({ where: { AND: [{ id }, await this.visibleWhere(actor)] } })
      : null;
    if (!row) throw new NotFoundException('Chat not found');
    return row;
  }

  /** Who may write in it: the agent it is with, or a Team Lead / Manager over him (it is in their view), or the CEO. */
  private assertCanAct(actor: ConsoleActor, row: AppChatConversation): void {
    if (actor.role === 'call_agent' && row.assignedStaffId !== actor.id) {
      throw codedError(HttpStatus.FORBIDDEN, 'NOT_YOURS', row.assignedStaffId ? 'This chat is with another agent.' : 'Take this chat first.');
    }
  }

  // ─── Reads ──────────────────────────────────────────────────────────────

  /** GET /app-chat/conversations?status=waiting|mine|all (default waiting). */
  async list(actor: ConsoleActor, status: string | undefined) {
    const filter: ListFilter = (LIST_FILTERS as readonly string[]).includes(status ?? '') ? (status as ListFilter) : 'waiting';
    const now = this.clock.now();
    await this.assignWaitingIfAny(now);
    const where: Prisma.AppChatConversationWhereInput[] = [await this.visibleWhere(actor)];
    if (filter === 'waiting') where.push({ status: 'waiting' });
    if (filter === 'mine') where.push({ assignedStaffId: actor.id, status: { in: ['waiting', 'with_agent'] } });
    const rows = await this.prisma.appChatConversation.findMany({
      where: { AND: where },
      orderBy: filter === 'waiting' ? { handoffAt: 'asc' } : { updatedAt: 'desc' },
      take: LIST_LIMIT,
    });
    const [names, people, last] = await Promise.all([
      this.staffNames(rows.map((r) => r.assignedStaffId)),
      this.peopleNames(rows),
      this.lastMessages(rows.map((r) => r.id)),
    ]);
    return {
      status: filter,
      items: rows.map((row) => {
        const message = last.get(row.id);
        return {
          id: row.id,
          profileKind: row.profileKind,
          profileCode: row.profileCode,
          displayName: people.get(row.id) ?? null,
          language: row.language,
          status: row.status,
          handoffTopic: row.handoffTopic,
          handoffAt: row.handoffAt,
          waitingSince: row.waitingSince,
          assignedStaffId: row.assignedStaffId,
          assignedAgentName: row.assignedStaffId ? (names.get(row.assignedStaffId) ?? null) : null,
          lastMessage: message ? { sender: message.sender, preview: preview(englishOf(message)), at: message.createdAt } : null,
        };
      }),
    };
  }

  /** GET /app-chat/unread — for the menu badge: chats in view waiting for a person's answer. */
  async unread(actor: ConsoleActor) {
    const now = this.clock.now();
    await this.assignWaitingIfAny(now);
    const visible = await this.visibleWhere(actor);
    const [waitingForAnswer, unassigned] = await Promise.all([
      this.prisma.appChatConversation.count({ where: { AND: [visible, { status: { in: ['waiting', 'with_agent'] } }, { waitingSince: { not: null } }] } }),
      this.prisma.appChatConversation.count({ where: { AND: [visible, { status: 'waiting' }, { assignedStaffId: null }] } }),
    ]);
    return { count: waitingForAnswer, unassigned };
  }

  /** GET /app-chat/conversations/:id — the chat and all its messages (bot ones in English). */
  async thread(actor: ConsoleActor, id: string) {
    const row = await this.load(actor, id);
    const messages = await this.prisma.appChatMessage.findMany({ where: { conversationId: row.id }, orderBy: { createdAt: 'asc' }, take: THREAD_LIMIT });
    const names = await this.staffNames([row.assignedStaffId, row.closedByStaffId, ...messages.map((m) => m.staffId)]);
    const people = await this.peopleNames([row]);
    return {
      conversation: {
        id: row.id,
        profileKind: row.profileKind,
        profileCode: row.profileCode,
        displayName: people.get(row.id) ?? null,
        language: row.language,
        status: row.status,
        handoffTopic: row.handoffTopic,
        handoffAt: row.handoffAt,
        waitingSince: row.waitingSince,
        assignedStaffId: row.assignedStaffId,
        assignedAgentName: row.assignedStaffId ? (names.get(row.assignedStaffId) ?? null) : null,
        assignedAt: row.assignedAt,
        closedAt: row.closedAt,
        closedByName: row.closedByStaffId ? (names.get(row.closedByStaffId) ?? null) : null,
        createdAt: row.createdAt,
        canReply: row.status !== 'closed' && (actor.role !== 'call_agent' || row.assignedStaffId === actor.id),
        canTake: actor.role === 'call_agent' && row.status === 'waiting' && !row.assignedStaffId,
      },
      messages: messages.map((m) => ({
        id: m.id,
        sender: m.sender,
        text: englishOf(m),
        body: m.body,
        textKey: m.textKey,
        englishText: m.textKey ? englishOf(m) : null,
        tappedButtonId: m.tappedButtonId,
        staffName: m.staffId ? (names.get(m.staffId) ?? null) : null,
        createdAt: m.createdAt,
      })),
    };
  }

  // ─── Writes ─────────────────────────────────────────────────────────────

  /** POST /app-chat/conversations/:id/take — a call agent takes a waiting chat nobody has. */
  async take(actor: ConsoleActor, id: string) {
    if (actor.role !== 'call_agent') throw new ForbiddenException('Only a call agent takes a chat');
    const row = await this.load(actor, id);
    if (row.assignedStaffId === actor.id) return { taken: true };
    if (row.status !== 'waiting') throw codedError(HttpStatus.CONFLICT, 'NOT_WAITING', 'This chat is not waiting for a person.');
    const now = this.clock.now();
    const done = await this.prisma.appChatConversation.updateMany({
      where: { id: row.id, status: 'waiting', assignedStaffId: null },
      data: { assignedStaffId: actor.id, assignedAt: now },
    });
    if (done.count === 0) throw codedError(HttpStatus.CONFLICT, 'ALREADY_TAKEN', 'Another agent already has it.');
    await this.audit.log({
      actorId: actor.id,
      action: 'app_chat.taken',
      entityType: 'app_chat_conversation',
      entityCode: row.id,
      before: { assignedStaffId: null },
      after: { assignedStaffId: actor.id },
    });
    return { taken: true };
  }

  /** POST /app-chat/conversations/:id/assign { staffId } — a Team Lead (own team), Manager (own tree) or CEO gives it to a call agent. */
  async assign(actor: ConsoleActor, id: string, staffId: unknown) {
    if (!OFFICE_ROLES.has(actor.role)) throw new ForbiddenException('Not allowed');
    const row = await this.load(actor, id);
    if (typeof staffId !== 'string' || !staffId || staffId.length > 64) throw new BadRequestException('staffId is required');
    if (row.status === 'closed') throw codedError(HttpStatus.CONFLICT, 'CHAT_CLOSED', 'This chat is closed.');
    const target = await this.prisma.staff.findFirst({ where: { id: staffId, role: 'call_agent', status: 'active' }, select: { id: true, code: true } });
    if (!target) throw new BadRequestException('Pick an active call agent');
    const team = await this.teamIds(actor);
    if (team && !team.includes(target.id)) throw new ForbiddenException('That agent is not in your team');
    const now = this.clock.now();
    await this.prisma.appChatConversation.update({
      where: { id: row.id },
      data: { assignedStaffId: target.id, assignedAt: now },
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'app_chat.assigned',
      entityType: 'app_chat_conversation',
      entityCode: row.id,
      before: { assignedStaffId: row.assignedStaffId },
      after: { assignedStaffId: target.id },
    });
    return { assigned: true, staffCode: target.code };
  }

  /**
   * POST /app-chat/conversations/:id/reply { text } — 1 to 1000 characters. The chat is now with a person
   * (status with_agent, nothing waiting). "<first name> from Laboura joined the chat" shows before an agent's
   * first reply. The customer gets an inbox item and a push once per answered turn (not for every line).
   */
  async reply(actor: ConsoleActor, id: string, text: unknown) {
    const row = await this.load(actor, id);
    this.assertCanAct(actor, row);
    if (row.status === 'closed') throw codedError(HttpStatus.CONFLICT, 'CHAT_CLOSED', 'This chat is closed.');
    if (typeof text !== 'string' || !text.trim()) throw new BadRequestException('Type a reply');
    const body = text.trim();
    if (body.length > APP_CHAT_TEXT_MAX) throw new BadRequestException(`A reply has at most ${APP_CHAT_TEXT_MAX} characters`);
    const now = this.clock.now();
    const lastAgent = await this.prisma.appChatMessage.findFirst({
      where: { conversationId: row.id, sender: 'agent' },
      orderBy: { createdAt: 'desc' },
      select: { staffId: true },
    });
    if (lastAgent?.staffId !== actor.id) {
      const me = await this.prisma.staff.findUnique({ where: { id: actor.id }, select: { name: true } });
      await this.store.addLines(row.id, [{ sender: 'system', textKey: 'appchat.sys.agentJoined', params: { name: firstName(me?.name) ?? 'Laboura' } }], now);
    }
    const message = await this.store.addAgent(row.id, actor.id, body, now);
    // The person hears about it once per turn: the first answer since they last wrote (or since the hand-off).
    const newTurn = !row.lastAgentAt || !row.lastCustomerAt || row.lastCustomerAt.getTime() > row.lastAgentAt.getTime();
    await this.prisma.appChatConversation.update({
      where: { id: row.id },
      data: { status: 'with_agent', waitingSince: null, lastAgentAt: now },
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'app_chat.replied',
      entityType: 'app_chat_conversation',
      entityCode: row.id,
      // Never the text (personal data never goes into the audit log).
      after: { messageId: message.id, status: 'with_agent' },
    });
    // Only while the profile is still the account's (a corrected number or anonymisation: nothing goes).
    const profileId = newTurn ? await this.customerProfileId(row) : null;
    if (profileId) {
      await this.notifications.notifySafely(
        { accountId: row.customerAccountId, profileId },
        'app_chat_reply',
        {},
        { dedupeKey: `app_chat_reply:${message.id}`, data: { conversationId: row.id } },
      );
    }
    return { id: message.id, createdAt: message.createdAt, status: 'with_agent' };
  }

  /** POST /app-chat/conversations/:id/close — the agent (or a senior over him) ends it; the customer sees a system message. */
  async close(actor: ConsoleActor, id: string) {
    const row = await this.load(actor, id);
    this.assertCanAct(actor, row);
    if (row.status === 'closed') return { closed: true };
    const now = this.clock.now();
    const done = await this.prisma.appChatConversation.updateMany({
      where: { id: row.id, status: { not: 'closed' } },
      data: { status: 'closed', closedAt: now, closedByStaffId: actor.id, waitingSince: null },
    });
    if (done.count === 0) return { closed: true };
    await this.store.addLines(row.id, [{ sender: 'system', textKey: 'appchat.sys.closedByAgent' }], now);
    await this.audit.log({
      actorId: actor.id,
      action: 'app_chat.closed',
      entityType: 'app_chat_conversation',
      entityCode: row.id,
      before: { status: row.status },
      after: { status: 'closed' },
    });
    return { closed: true };
  }

  // ─── Helpers ────────────────────────────────────────────────────────────

  /** The morning (or a chat that found nobody logged in) — only when something waits unassigned. */
  private async assignWaitingIfAny(now: Date): Promise<void> {
    const waiting = await this.prisma.appChatConversation.count({ where: { status: 'waiting', assignedStaffId: null } });
    if (waiting > 0) await this.store.assignWaiting(now);
  }

  private async staffNames(ids: Array<string | null>): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((v): v is string => Boolean(v)))];
    if (wanted.length === 0) return new Map();
    const rows = await this.prisma.staff.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  /** The person's first name (a business: its name), as the chat list shows it. Never a phone number. */
  private async peopleNames(rows: AppChatConversation[]): Promise<Map<string, string>> {
    const ids = (kind: string) => [...new Set(rows.filter((r) => r.profileKind === kind).map((r) => r.profileId))];
    const [seekers, businesses, partners] = await Promise.all([
      ids('job_seeker').length ? this.prisma.jobSeeker.findMany({ where: { id: { in: ids('job_seeker') } }, select: { id: true, name: true } }) : [],
      ids('business').length ? this.prisma.business.findMany({ where: { id: { in: ids('business') } }, select: { id: true, name: true } }) : [],
      ids('referral').length ? this.prisma.referral.findMany({ where: { id: { in: ids('referral') } }, select: { id: true, name: true } }) : [],
    ]);
    const byRecord = new Map<string, string>();
    for (const r of seekers) byRecord.set(`job_seeker:${r.id}`, firstName(r.name) ?? '');
    for (const r of businesses) byRecord.set(`business:${r.id}`, r.name ?? '');
    for (const r of partners) byRecord.set(`referral:${r.id}`, firstName(r.name) ?? '');
    const out = new Map<string, string>();
    for (const row of rows) {
      const name = byRecord.get(`${row.profileKind}:${row.profileId}`);
      if (name) out.set(row.id, name);
    }
    return out;
  }

  private async lastMessages(conversationIds: string[]): Promise<Map<string, AppChatMessage>> {
    const out = new Map<string, AppChatMessage>();
    for (const id of conversationIds) {
      const row = await this.prisma.appChatMessage.findFirst({ where: { conversationId: id }, orderBy: { createdAt: 'desc' } });
      if (row) out.set(id, row);
    }
    return out;
  }

  /** The app profile (CustomerProfile) the chat is about, for the notification's profile switch; null if gone. */
  private async customerProfileId(row: AppChatConversation): Promise<string | null> {
    const recordFilter: Prisma.CustomerProfileWhereInput = row.profileKind === 'job_seeker'
      ? { jobSeekerId: row.profileId }
      : row.profileKind === 'business' ? { businessId: row.profileId } : { referralId: row.profileId };
    const profile = await this.prisma.customerProfile.findFirst({
      where: { AND: [{ accountId: row.customerAccountId, status: 'active' }, recordFilter] },
      select: { id: true },
    });
    return profile?.id ?? null;
  }
}
