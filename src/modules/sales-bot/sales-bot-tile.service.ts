import { BadRequestException, Injectable } from '@nestjs/common';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { BALANCE_PAYMENT_TYPE } from '../../common/money/two-part-fee';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { scoreboardRange } from '../ceo-scoreboard/ceo-scoreboard.service';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { FIRST_HIRE_PAYMENT_TYPE } from '../first-hire/first-hire.rules';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { SalesBotBrainService } from './sales-bot-brain.service';
import { INYORA_LINES, InyoraLine, InyoraPerson, countInyora, filterInyora, placeOf } from './sales-bot-tile.rules';
import { SALES_BOT_SWITCH, SALES_BOT_WAITING_SWITCH, SALES_BOT_FOLLOW_UPS_SWITCH, WAITING_WINDOW_MS, readDetails, spendLimits } from './sales-bot.rules';

/** Bank-confirmed money only: never an open request, a failed one or a refunded one. */
const CONFIRMED = ['succeeded', 'completed'];
const LIST_LIMIT = 300;
const MADE_WITH_LINK_MS = 5 * 60_000;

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
  private async people(from: string | undefined, to: string | undefined, now: Date): Promise<InyoraPerson[]> {
    const range = scoreboardRange(from, to, now);
    const chats = await this.prisma.salesBotChat.findMany({
      where: { test: false, createdAt: { gte: range.from, lt: range.to } },
      orderBy: { createdAt: 'desc' },
      select: {
        status: true, linkKind: true, linkSentAt: true, lastBotAt: true, details: true, createdAt: true,
        conversation: { select: { id: true, profileName: true, subjectType: true, subjectId: true, lastInboundAt: true, lastMessageAt: true } },
      },
    });
    const ids = (type: string) => chats.filter((c) => c.conversation.subjectType === type && c.conversation.subjectId).map((c) => c.conversation.subjectId as string);
    const [seekerIds, businessIds] = [ids('job_seeker'), ids('business')];
    const [seekers, businesses, consents, payments] = await Promise.all([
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
    const agreed = (id: string) => JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.every((purpose) => consents.some((c) => c.subjectId === id && c.purpose === purpose));
    const records = new Map([
      ...seekers.map((s) => [s.id, { code: s.code, name: s.name, createdAt: s.createdAt, paidAt: s.paymentReceivedAt, signed: false }] as const),
      ...businesses.map((b) => [b.id, { code: b.code, name: b.name, createdAt: b.createdAt, paidAt: b.firstHirePaidAt, signed: b._count.agreements > 0 }] as const),
    ]);
    return chats.map((chat) => {
      const c = chat.conversation;
      const record = c.subjectId ? records.get(c.subjectId) : undefined;
      // Money and a record count as the bot's only when they came after it began to talk.
      const paid = Boolean(record?.paidAt && record.paidAt >= chat.createdAt);
      const paidPaise = record ? payments.filter((p) => (p.jobSeekerId ?? p.businessId) === c.subjectId && (p.confirmedAt ?? p.createdAt) >= chat.createdAt).reduce((sum, p) => sum + p.amount, 0) : 0;
      const link = chat.linkSentAt ? chat.linkKind : null;
      const linkDone = Boolean(record) && (link === 'registration' ? agreed(c.subjectId as string) : link === 'agreement' ? record!.signed : link !== null && paid);
      return {
        conversationId: c.id,
        name: record?.name ?? readDetails(chat.details).name ?? c.profileName,
        code: record?.code ?? null,
        place: placeOf({ status: chat.status, paid, link, linkDone, lastInboundAt: c.lastInboundAt, lastBotAt: chat.lastBotAt }, now),
        // The bot makes the record at the moment it makes the link (the link's time is taken a little before the record is saved).
        registered: Boolean(record && chat.linkSentAt && record.createdAt >= chat.createdAt && record.createdAt.getTime() <= chat.linkSentAt.getTime() + MADE_WITH_LINK_MS),
        link,
        linkDone,
        paidPaise,
        lastAt: c.lastMessageAt,
      };
    });
  }

  async tile(from?: string, to?: string) {
    const now = this.clock.now();
    // People nobody has answered and the bot has not begun with: all days, right now.
    const waiting = { status: 'open', subjectId: null, salesBotChat: null, waitingSince: { not: null } };
    const freeFrom = new Date(now.getTime() - WAITING_WINDOW_MS);
    const [people, canAnswer, tooOld, spent, mode, answersWaiting, reminds] = await Promise.all([
      this.people(from, to, now),
      this.prisma.whatsAppConversation.count({ where: { ...waiting, OR: [{ botStep: null }, { botStep: { notIn: ['under_age', 'call_me'] } }], lastInboundAt: { gte: freeFrom } } }),
      this.prisma.whatsAppConversation.count({ where: { ...waiting, lastInboundAt: { lt: freeFrom } } }),
      this.brain.spentMicros(),
      this.switches.value(SALES_BOT_SWITCH),
      this.switches.isOn(SALES_BOT_WAITING_SWITCH),
      this.switches.isOn(SALES_BOT_FOLLOW_UPS_SWITCH),
    ]);
    const usd = (micros: number) => Math.round(micros / 10_000) / 100;
    return { ...countInyora(people), backlog: { canAnswer, tooOld }, spentUsd: usd(spent), stopsAtUsd: usd(spendLimits().stopMicros), switches: { mode, answersWaiting, reminds } };
  }

  /** The list behind a number of the tile. No phone number: the chat opens from the row. */
  async list(from?: string, to?: string, line?: string) {
    if (line && !(INYORA_LINES as readonly string[]).includes(line)) throw new BadRequestException('line is not one of the known values');
    const rows = filterInyora(await this.people(from, to, this.clock.now()), (line || undefined) as InyoraLine | undefined);
    return { count: rows.length, people: rows.slice(0, LIST_LIMIT) };
  }
}
