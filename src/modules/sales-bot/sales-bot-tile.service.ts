import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { BALANCE_PAYMENT_TYPE } from '../../common/money/two-part-fee';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { scoreboardRange } from '../ceo-scoreboard/ceo-scoreboard.service';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { istDayStart } from '../contact-outcome/contact-outcomes';
import { FIRST_HIRE_PAYMENT_TYPE } from '../first-hire/first-hire.rules';
import { BOT_MESSAGE_KIND } from '../whatsapp-inbox/whatsapp-bot.service';
import { decryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { CONVERSATION_SUBJECT } from '../whatsapp-inbox/whatsapp-inbox.service';
import { SalesBotBrainService } from './sales-bot-brain.service';
import { MessageSlot, countMessages, countStopped, flowOf, flowSteps } from './sales-bot-report.rules';
import { InyoraPerson, LastCall, PEOPLE_LINES, PeopleLine, countInyora, filterInyora, placeOf, stoppedAtOf, waitsForTeam } from './sales-bot-tile.rules';
import { SALES_BOT_MESSAGE, SALES_BOT_SWITCH, SALES_BOT_WAITING_SWITCH, SALES_BOT_FOLLOW_UPS_SWITCH, WAITING_WINDOW_MS, readDetails, spendLimits } from './sales-bot.rules';

/** Bank-confirmed money only: never an open request, a failed one or a refunded one. */
const CONFIRMED = ['succeeded', 'completed'];
const LIST_LIMIT = 300;
const MADE_WITH_LINK_MS = 5 * 60_000;
const HOUR_MS = 60 * 60_000;

type Days = { from: Date; to: Date };
const usd = (micros: number) => Math.round(micros / 10_000) / 100;
/** Some people have their phone number as their WhatsApp name: such a name is not shown (no phone number in any answer). */
const withoutNumber = (name: string | null | undefined) => (name && !/\d(?:[\s-]?\d){8,}/.test(name) ? name : null);

/** A sealed number that cannot be opened (another key) matches nobody. */
const opened = (sealed: string) => {
  try {
    return decryptDialledNumber(sealed);
  } catch {
    return '';
  }
};

/** The CEO's Inyora tile and the lists behind its numbers. Reads only. */
@Injectable()
export class SalesBotTileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly switches: RuntimeSwitchService,
    private readonly brain: SalesBotBrainService,
    private readonly clock: WhatsAppInboxClock,
  ) {}

  /** The people the bot began to talk to in these days (IST, both included), each as they stand now. */
  people(range: Days, now: Date): Promise<InyoraPerson[]> {
    return this.peopleWhere({ createdAt: { gte: range.from, lt: range.to } }, now);
  }

  /** The people of these chats, newest first, each as they stand now. Test numbers are always left out. */
  async peopleWhere(where: Prisma.SalesBotChatWhereInput, now: Date): Promise<InyoraPerson[]> {
    const chosen: Prisma.SalesBotChatWhereInput = { ...where, test: false };
    const [chats, firstMessages] = await Promise.all([
      this.prisma.salesBotChat.findMany({
        where: chosen,
        orderBy: { createdAt: 'desc' },
        select: {
          status: true, side: true, linkKind: true, linkSentAt: true, lastBotAt: true, details: true, createdAt: true, handoverReason: true,
          conversation: { select: { id: true, phone: true, profileName: true, subjectType: true, subjectId: true, lastInboundAt: true, lastMessageAt: true, waitingSince: true } },
        },
      }),
      this.prisma.whatsAppMessage.groupBy({
        by: ['conversationId'],
        where: { direction: 'out', kind: BOT_MESSAGE_KIND, templateName: SALES_BOT_MESSAGE, conversation: { salesBotChat: chosen } },
        _min: { createdAt: true },
      }),
    ]);
    const firstBotAt = new Map(firstMessages.map((m) => [m.conversationId, m._min.createdAt]));
    const ids = (type: string) => chats.filter((c) => c.conversation.subjectType === type && c.conversation.subjectId).map((c) => c.conversation.subjectId as string);
    const [seekerIds, businessIds] = [ids('job_seeker'), ids('business')];
    const [calls, seekers, businesses, consents, payments] = await Promise.all([
      this.callsWhileWaiting(chats.filter((c) => c.status === 'handed_over').map((c) => c.conversation)),
      this.prisma.jobSeeker.findMany({ where: { ...NOT_BANNED_SEEKER, id: { in: seekerIds } }, select: { id: true, code: true, name: true, createdAt: true, paymentReceivedAt: true } }),
      this.prisma.business.findMany({ where: { id: { in: businessIds } }, select: { id: true, code: true, name: true, createdAt: true, firstHirePaidAt: true, _count: { select: { agreements: true } } } }),
      this.prisma.consent.findMany({ where: { subjectType: 'job_seeker', subjectId: { in: seekerIds }, granted: true, withdrawnAt: null }, select: { subjectId: true, purpose: true } }),
      this.prisma.payment.findMany({
        where: {
          status: { in: CONFIRMED },
          OR: [{ jobSeekerId: { in: seekerIds }, type: { in: ['activation', BALANCE_PAYMENT_TYPE] } }, { businessId: { in: businessIds }, type: FIRST_HIRE_PAYMENT_TYPE }],
        },
        select: { jobSeekerId: true, businessId: true, amount: true, createdAt: true, confirmedAt: true },
      }),
    ]);
    // Looked up by person, not searched again for each one: a year can hold thousands of people.
    const given = new Set(consents.map((c) => `${c.subjectId}:${c.purpose}`));
    const agreed = (id: string) => JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.every((purpose) => given.has(`${id}:${purpose}`));
    const paymentsOf = new Map<string, typeof payments>();
    for (const p of payments) {
      const payer = (p.jobSeekerId ?? p.businessId) as string;
      paymentsOf.set(payer, [...(paymentsOf.get(payer) ?? []), p]);
    }
    const records = new Map([
      ...seekers.map((s) => [s.id, { code: s.code, name: s.name, createdAt: s.createdAt, paidAt: s.paymentReceivedAt, signed: false }] as const),
      ...businesses.map((b) => [b.id, { code: b.code, name: b.name, createdAt: b.createdAt, paidAt: b.firstHirePaidAt, signed: b._count.agreements > 0 }] as const),
    ]);
    return chats.map((chat) => {
      const c = chat.conversation;
      const record = c.subjectId ? records.get(c.subjectId) : undefined;
      const call = calls.get(c.id) ?? null;
      // Money and a record count as the bot's only when they came after it began to talk.
      const paid = Boolean(record?.paidAt && record.paidAt >= chat.createdAt);
      const paidPaise = (record ? paymentsOf.get(c.subjectId ?? '') ?? [] : []).filter((p) => (p.confirmedAt ?? p.createdAt) >= chat.createdAt).reduce((sum, p) => sum + p.amount, 0);
      const link = chat.linkSentAt ? chat.linkKind : null;
      const linkDone = Boolean(record) && (link === 'registration' ? agreed(c.subjectId as string) : link === 'agreement' ? record!.signed : link !== null && paid);
      const details = readDetails(chat.details);
      const place = placeOf({ status: chat.status, paid, link, linkDone, lastInboundAt: c.lastInboundAt, lastBotAt: chat.lastBotAt }, now);
      return {
        conversationId: c.id,
        name: withoutNumber(record?.name) ?? withoutNumber(details.name) ?? withoutNumber(c.profileName),
        code: record?.code ?? null,
        place,
        // The bot makes the record at the moment it makes the link (the link's time is taken a little before the record is saved).
        registered: Boolean(record && chat.linkSentAt && record.createdAt >= chat.createdAt && record.createdAt.getTime() <= chat.linkSentAt.getTime() + MADE_WITH_LINK_MS),
        link,
        linkDone,
        pageDone: Boolean(record) && link !== null && (record!.signed || agreed(c.subjectId as string)),
        paidPaise,
        lastAt: c.lastMessageAt,
        startedAt: chat.createdAt,
        stoppedAt: place === 'quiet' ? stoppedAtOf({ side: chat.side, details, hasRecord: Boolean(record), lastInboundAt: c.lastInboundAt, firstBotAt: firstBotAt.get(c.id) ?? chat.createdAt }) : null,
        handoverReason: chat.handoverReason,
        waitingForTeam: waitsForTeam({ status: chat.status, waitingSince: c.waitingSince, handoverReason: chat.handoverReason, lastInboundAt: c.lastInboundAt, paidAt: record?.paidAt ?? null, call }),
        lastCall: call,
        waitingSince: c.waitingSince,
      };
    });
  }

  /**
   * The calls with these people since their chat waits: placed on their record, from the chat, or by dialling the number (the sealed
   * number is opened here and never leaves the server). A call that never went out does not count, nor a missed call from them.
   */
  private async callsWhileWaiting(chats: { id: string; phone: string; subjectType: string | null; subjectId: string | null; waitingSince: Date | null }[]): Promise<Map<string, LastCall>> {
    const waiting = chats.filter((c) => c.waitingSince !== null);
    const found = new Map<string, LastCall>();
    if (!waiting.length) return found;
    const ten = (phone: string) => phone.replace(/\D/g, '').slice(-10);
    const byRecord = new Map<string, typeof waiting>();
    for (const c of waiting) if (c.subjectId) byRecord.set(c.subjectId, [...(byRecord.get(c.subjectId) ?? []), c]);
    const byChat = new Map(waiting.map((c) => [c.id, c]));
    const byNumber = new Map(waiting.map((c) => [ten(c.phone), c]));
    const calls = await this.prisma.callRecord.findMany({
      where: {
        createdAt: { gte: new Date(Math.min(...waiting.map((c) => c.waitingSince!.getTime()))) },
        providerStatus: { not: 'failed' },
        AND: [
          { OR: [{ direction: null }, { direction: { not: 'inbound' } }, { answered: true }] },
          { OR: [
            { subjectId: { in: [...byRecord.keys()] } },
            { relatedType: CONVERSATION_SUBJECT, relatedId: { in: [...byChat.keys()] } },
            { subjectId: null, dialledPhoneEncrypted: { not: null }, dialledPhoneLast4: { in: [...byNumber.keys()].map((phone) => phone.slice(-4)) } },
          ] },
        ],
      },
      orderBy: { createdAt: 'asc' },
      select: { subjectType: true, subjectId: true, relatedType: true, relatedId: true, dialledPhoneEncrypted: true, answered: true, createdAt: true },
    });
    for (const call of calls) {
      const people = call.subjectId ? (byRecord.get(call.subjectId) ?? []).filter((c) => c.subjectType === call.subjectType) : [];
      const chat = call.relatedType === CONVERSATION_SUBJECT && call.relatedId ? byChat.get(call.relatedId) : undefined;
      const dialled = !people.length && !chat && call.dialledPhoneEncrypted ? byNumber.get(ten(opened(call.dialledPhoneEncrypted))) : undefined;
      for (const c of new Set([...people, ...(chat ? [chat] : []), ...(dialled ? [dialled] : [])])) {
        if (call.createdAt > c.waitingSince!) found.set(c.id, { at: call.createdAt, answered: call.answered || Boolean(found.get(c.id)?.answered) });
      }
    }
    return found;
  }

  async tile(from?: string, to?: string) {
    const now = this.clock.now();
    return this.numbers(this.people(scoreboardRange(from, to, now), now), now);
  }

  private async numbers(asked: Promise<InyoraPerson[]>, now: Date) {
    // People nobody has answered and the bot has not begun with: all days, right now.
    const waiting = { status: 'open', subjectId: null, salesBotChat: null, waitingSince: { not: null } };
    const freeFrom = new Date(now.getTime() - WAITING_WINDOW_MS);
    const [people, canAnswer, tooOld, spent, mode, answersWaiting, reminds] = await Promise.all([
      asked,
      this.prisma.whatsAppConversation.count({ where: { ...waiting, OR: [{ botStep: null }, { botStep: { notIn: ['under_age', 'call_me'] } }], lastInboundAt: { gte: freeFrom } } }),
      this.prisma.whatsAppConversation.count({ where: { ...waiting, lastInboundAt: { lt: freeFrom } } }),
      this.brain.spentMicros(),
      this.switches.value(SALES_BOT_SWITCH),
      this.switches.isOn(SALES_BOT_WAITING_SWITCH),
      this.switches.isOn(SALES_BOT_FOLLOW_UPS_SWITCH),
    ]);
    return { ...countInyora(people), backlog: { canAnswer, tooOld }, spentUsd: usd(spent), stopsAtUsd: usd(spendLimits().stopMicros), switches: { mode, answersWaiting, reminds } };
  }

  /** The "Inyora" tab: the tile's numbers for these days and what she did in them. Counts and dollars only, no names. */
  async report(from?: string, to?: string) {
    const now = this.clock.now();
    const range = scoreboardRange(from, to, now);
    const asked = this.people(range, now);
    const [tile, people, slots, startedLastHour, spentToday] = await Promise.all([
      this.numbers(asked, now),
      asked,
      this.messageSlots(range),
      this.prisma.salesBotChat.count({ where: { test: false, createdAt: { gte: new Date(now.getTime() - HOUR_MS), lte: now } } }),
      this.prisma.salesBotCall.aggregate({ where: { createdAt: { gte: istDayStart(now) } }, _sum: { costMicros: true } }),
    ]);
    return {
      ...tile,
      messages: countMessages(slots),
      stoppedAt: countStopped(people),
      flow: flowOf(range, people, slots),
      backlog: { ...tile.backlog, startedLastHour },
      spentTodayUsd: usd(spentToday._sum.costMicros ?? 0),
      needsTeam: filterInyora(people, 'needs_team').length,
    };
  }

  /**
   * Messages of these days in all her chats (also the ones she began earlier), since she began with that person, counted by the
   * database in the chart's hours or days: one row for each, however many chats there are.
   */
  private messageSlots(range: Days): Promise<MessageSlot[]> {
    // The columns hold UTC without a zone: the times are given the same way, whatever zone the database session has.
    const at = (day: Date) => Prisma.sql`(${day.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
    const hers = Prisma.sql`m."direction" = 'out' AND m."kind" = ${BOT_MESSAGE_KIND} AND m."templateName" = ${SALES_BOT_MESSAGE}`;
    return this.prisma.$queryRaw<MessageSlot[]>(Prisma.sql`
      SELECT FLOOR(EXTRACT(EPOCH FROM (m."createdAt" - ${at(range.from)})) / ${flowSteps(range).stepMs / 1000}::int)::int AS "slot",
             (COUNT(*) FILTER (WHERE m."direction" = 'in'))::int AS "in",
             (COUNT(*) FILTER (WHERE ${hers}))::int AS "out"
      FROM "SalesBotChat" c
      JOIN "WhatsAppMessage" m ON m."conversationId" = c."conversationId"
      WHERE c."test" = false
        AND m."createdAt" >= c."createdAt"
        AND m."createdAt" >= ${at(range.from)} AND m."createdAt" < ${at(range.to)}
        AND (m."direction" = 'in' OR (${hers}))
      GROUP BY 1
      ORDER BY 1`);
  }

  /** The list behind a number of the tile or the tab. No phone number: the chat opens from the row. */
  async list(from?: string, to?: string, line?: string) {
    if (line && !(PEOPLE_LINES as readonly string[]).includes(line)) throw new BadRequestException('line is not one of the known values');
    const now = this.clock.now();
    const rows = filterInyora(await this.people(scoreboardRange(from, to, now), now), (line || undefined) as PeopleLine | undefined);
    // waitingSince only put the rows in order: an undefined field does not go out.
    return { count: rows.length, people: rows.slice(0, LIST_LIMIT).map((row) => ({ ...row, waitingSince: undefined, pageDone: undefined })) };
  }
}
