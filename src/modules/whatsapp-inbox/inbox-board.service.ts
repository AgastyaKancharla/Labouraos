import { Injectable } from '@nestjs/common';
import { notBannedChat } from '../../common/banned/banned-callers';
import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OwnTeam } from '../../common/rbac/own-team';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';

/** How many items one agent should hold at most (owner decision 1, 21 Dec 2026). Above it the agent is flagged on the board. */
export const BOARD_AGENT_CAP = 15;
/** The board is worked out at most this often per viewer (a flood must not make the board itself a load). */
export const BOARD_CACHE_MS = 30_000;

export interface FloodBoardAgent {
  id: string;
  code: string;
  name: string;
  /** Chats waiting for a reply with this agent. */
  chatsWaiting: number;
  /** Missed-call people not called back, with this agent. */
  missedCallsWaiting: number;
  /** Everything this agent holds: his open chats plus his missed-call people. */
  holds: number;
  overCap: boolean;
}

export interface FloodBoard {
  generatedAt: string;
  cap: number;
  chats: {
    /** Open chats where the last message is the person's and nobody has answered (the Waiting filter). */
    waiting: number;
    /** …of which nobody holds. */
    unassigned: number;
    oldestWaitingSince: string | null;
    oldestWaitMinutes: number | null;
  };
  missedCalls: {
    /** People (one per number) with a missed call nobody called back. */
    peopleWaiting: number;
    /** Every ring behind those people. */
    rings: number;
    /** Not called back and not answered on chat either. */
    neverCalledBack: number;
    /** Not called back, but an agent answered them in the chat after the call. Not counted as a call back. */
    answeredByChat: number;
    /** Not answered on chat, and nobody holds it. */
    unassigned: number;
    oldestWaitingSince: string | null;
    oldestWaitMinutes: number | null;
  };
  /** People in both lists: a chat waiting for a reply and a missed call not called back. */
  inBothLists: number;
  /** Chats waiting with nobody plus missed-call people with nobody who were not answered in chat: the red number. */
  unassigned: number;
  agents: FloodBoardAgent[];
}

interface MissedSummary {
  people: number;
  rings: number;
  answered: number;
  both: number;
  nobody: number;
  oldest: Date | null;
  oldestNever: Date | null;
}

/**
 * The flood board, v0 (21 Dec 2026, plan "One Inbox", PR C): what waits, how long, and who holds how many, for the Team Lead
 * (own team), the Manager (own tree) and the CEO (everyone). Built from the existing tables only; every number is a COUNT,
 * counts only (no names, no phone numbers, no rupees), and cached for 30 seconds per viewer.
 * The scopes are the ones the lists use: the chat list (WhatsAppInboxService.visibleWhere) and the missed-call list
 * (TelephonyService.missedCallList), so a count here equals the rows behind it.
 */
@Injectable()
export class InboxBoardService {
  private readonly cache = new Map<string, { at: number; board: FloodBoard }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ReportingScopeService,
    private readonly clock: WhatsAppInboxClock,
  ) {}

  async board(actor: { id: string; role: string }): Promise<FloodBoard> {
    if (!['team_lead', 'manager', 'ceo'].includes(actor.role)) throw new ForbiddenException('Not allowed');
    const now = this.clock.now();
    const key = `${actor.role}:${actor.id}`;
    const hit = this.cache.get(key);
    if (hit && now.getTime() - hit.at >= 0 && now.getTime() - hit.at < BOARD_CACHE_MS) return hit.board;
    const board = await this.build(actor, now);
    this.cache.set(key, { at: now.getTime(), board });
    if (this.cache.size > 200) for (const [k, v] of this.cache) if (now.getTime() - v.at >= BOARD_CACHE_MS) this.cache.delete(k);
    return board;
  }

  /** The chat list's reach: the viewer's team and the unassigned (a Manager also the owner accounts); null = everyone. */
  private async chatPeople(actor: { id: string; role: string }): Promise<string[] | null> {
    if (actor.role === 'ceo') return null;
    const team = [actor.id, ...(await this.scope.peopleUnder(actor.id))];
    if (actor.role === 'manager') {
      const owners = await this.prisma.staff.findMany({ where: { isOwnerAccount: true }, select: { id: true } });
      for (const o of owners) if (!team.includes(o.id)) team.push(o.id);
    }
    return team;
  }

  /** The missed-call list's reach: a Team Lead's own team, a Manager's tree, plus the unassigned; null = everyone. */
  private async missedPeople(actor: { id: string; role: string }): Promise<string[] | null> {
    if (actor.role === 'ceo') return null;
    if (actor.role === 'team_lead') return new OwnTeam(this.prisma).memberIds(actor.id);
    return [actor.id, ...(await this.scope.peopleUnder(actor.id))];
  }

  private async build(actor: { id: string; role: string }, now: Date): Promise<FloodBoard> {
    const chatPeople = await this.chatPeople(actor);
    const missedPeople = await this.missedPeople(actor);
    // 23 Dec 2026: the chats of a banned person are not counted.
    const hiddenChats = await notBannedChat(this.prisma);
    const chatScope: Prisma.WhatsAppConversationWhereInput = { AND: [chatPeople ? { OR: [{ assignedStaffId: null }, { assignedStaffId: { in: chatPeople } }] } : {}, hiddenChats] };
    const waitingWhere: Prisma.WhatsAppConversationWhereInput = { AND: [{ status: 'open', waitingSince: { not: null } }, chatScope] };
    const chatSql = chatPeople ? Prisma.sql`(c."assignedStaffId" IS NULL OR c."assignedStaffId" IN (${Prisma.join(chatPeople)}))` : Prisma.sql`TRUE`;
    // 23 Dec 2026: a banned person's missed calls are not counted (tied to him by id, or only by his number).
    const notBannedSql = Prisma.sql`(t."jobSeekerId" IS NULL OR t."jobSeekerId" NOT IN (SELECT j."id" FROM "JobSeeker" j WHERE j."status" = 'banned'))
      AND right(regexp_replace(t."phone", '[^0-9]', '', 'g'), 10) NOT IN (SELECT right(regexp_replace(j."phone", '[^0-9]', '', 'g'), 10) FROM "JobSeeker" j WHERE j."status" = 'banned' AND j."anonymisedAt" IS NULL)`;
    const missedSql = missedPeople
      ? Prisma.sql`(t."assignedToStaffId" IS NULL OR t."assignedToStaffId" IN (${Prisma.join(missedPeople)})) AND ${notBannedSql}`
      : notBannedSql;

    const [chatWaiting, chatUnassigned, chatOldest, chatOpenByAgent, chatWaitingByAgent, missedRows, missedByAgent] = await Promise.all([
      this.prisma.whatsAppConversation.count({ where: waitingWhere }),
      this.prisma.whatsAppConversation.count({ where: { AND: [waitingWhere, { assignedStaffId: null }] } }),
      this.prisma.whatsAppConversation.aggregate({ where: waitingWhere, _min: { waitingSince: true } }),
      this.prisma.whatsAppConversation.groupBy({ by: ['assignedStaffId'], where: { AND: [{ status: 'open', assignedStaffId: { not: null } }, chatScope] }, _count: { _all: true } }),
      this.prisma.whatsAppConversation.groupBy({ by: ['assignedStaffId'], where: { AND: [waitingWhere, { assignedStaffId: { not: null } }] }, _count: { _all: true } }),
      this.prisma.$queryRaw<MissedSummary[]>(Prisma.sql`
        WITH open_tasks AS (
          SELECT right(regexp_replace(t."phone", '[^0-9]', '', 'g'), 10) AS p, t."assignedToStaffId" AS holder, t."createdAt" AS at
          FROM "CallbackTask" t
          WHERE t."status" IN ('pending', 'assigned') AND ${missedSql}
        ), people AS (
          SELECT p, min(at) AS since, bool_or(holder IS NULL) AS nobody FROM open_tasks GROUP BY p
        ), flagged AS (
          SELECT pe.p, pe.since, pe.nobody,
            EXISTS (
              SELECT 1 FROM "WhatsAppConversation" c JOIN "WhatsAppMessage" m ON m."conversationId" = c."id"
              WHERE c."phone" = '+91' || pe.p AND m."direction" = 'out' AND m."sentByStaffId" IS NOT NULL
                AND m."status" IN ('sent', 'delivered', 'read') AND m."createdAt" >= pe.since
            ) AS answered,
            EXISTS (
              SELECT 1 FROM "WhatsAppConversation" c
              WHERE c."phone" = '+91' || pe.p AND c."status" = 'open' AND c."waitingSince" IS NOT NULL AND ${chatSql}
            ) AS chat_waits
          FROM people pe
        )
        SELECT count(*)::int AS people,
          (SELECT count(*)::int FROM open_tasks) AS rings,
          (count(*) FILTER (WHERE answered))::int AS answered,
          (count(*) FILTER (WHERE chat_waits))::int AS both,
          (count(*) FILTER (WHERE nobody AND NOT answered))::int AS nobody,
          min(since) AS oldest,
          min(since) FILTER (WHERE NOT answered) AS "oldestNever"
        FROM flagged`),
      this.prisma.$queryRaw<Array<{ holder: string; people: number }>>(Prisma.sql`
        SELECT t."assignedToStaffId" AS holder, count(DISTINCT right(regexp_replace(t."phone", '[^0-9]', '', 'g'), 10))::int AS people
        FROM "CallbackTask" t
        WHERE t."status" IN ('pending', 'assigned') AND t."assignedToStaffId" IS NOT NULL AND ${missedSql}
        GROUP BY t."assignedToStaffId"`),
    ]);

    const m = missedRows[0] ?? { people: 0, rings: 0, answered: 0, both: 0, nobody: 0, oldest: null, oldestNever: null };
    const minutesSince = (d: Date | null) => (d ? Math.max(0, Math.floor((now.getTime() - d.getTime()) / 60_000)) : null);
    const chatOldestAt = chatOldest._min.waitingSince ?? null;
    const oldestNever = m.oldestNever ? new Date(m.oldestNever) : null;

    const holders = new Map<string, { chatsOpen: number; chatsWaiting: number; missed: number }>();
    const slot = (id: string) => {
      let v = holders.get(id);
      if (!v) holders.set(id, (v = { chatsOpen: 0, chatsWaiting: 0, missed: 0 }));
      return v;
    };
    for (const g of chatOpenByAgent) slot(g.assignedStaffId!).chatsOpen = g._count._all;
    for (const g of chatWaitingByAgent) slot(g.assignedStaffId!).chatsWaiting = g._count._all;
    for (const g of missedByAgent) slot(g.holder).missed = Number(g.people);
    const staff = holders.size
      ? await this.prisma.staff.findMany({ where: { id: { in: [...holders.keys()] } }, select: { id: true, code: true, name: true } })
      : [];
    const agents: FloodBoardAgent[] = staff
      .map((s) => {
        const h = holders.get(s.id)!;
        const holds = h.chatsOpen + h.missed;
        return { id: s.id, code: s.code, name: s.name, chatsWaiting: h.chatsWaiting, missedCallsWaiting: h.missed, holds, overCap: holds > BOARD_AGENT_CAP };
      })
      .filter((a) => a.holds > 0)
      .sort((a, b) => b.holds - a.holds || a.code.localeCompare(b.code));

    return {
      generatedAt: now.toISOString(),
      cap: BOARD_AGENT_CAP,
      chats: {
        waiting: chatWaiting,
        unassigned: chatUnassigned,
        oldestWaitingSince: chatOldestAt?.toISOString() ?? null,
        oldestWaitMinutes: minutesSince(chatOldestAt),
      },
      missedCalls: {
        peopleWaiting: m.people,
        rings: m.rings,
        neverCalledBack: m.people - m.answered,
        answeredByChat: m.answered,
        unassigned: m.nobody,
        oldestWaitingSince: oldestNever?.toISOString() ?? null,
        oldestWaitMinutes: minutesSince(oldestNever),
      },
      inBothLists: m.both,
      unassigned: chatUnassigned + m.nobody,
      agents,
    };
  }
}
