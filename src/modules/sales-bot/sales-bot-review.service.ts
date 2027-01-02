import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma, SalesBotReview } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { formatDateTime12IST, formatDayTime12IST } from '../../common/time/clock12';
import { getCalendarPartsInTimezone } from '../../common/time/period-boundary';
import { istDayKey } from '../ceo-portal/registrations-report';
import { scoreboardRange } from '../ceo-scoreboard/ceo-scoreboard.service';
import { toCsv } from '../finance/finance-csv';
import { BOM } from '../job-seeker-list/job-seeker-list.csv';
import { notificationLink } from '../notification/notification.constants';
import { NotificationService } from '../notification/notification.service';
import { PricingService } from '../pricing/pricing.service';
import { BOT_MESSAGE_KIND } from '../whatsapp-inbox/whatsapp-bot.service';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { SalesBotBrainService } from './sales-bot-brain.service';
import {
  DOUBTS, DOUBT_WORDS, MISTAKES, MISTAKE_WORDS, OUTCOMES, OUTCOME_WORDS, REASONS, REASON_WORDS, REVIEW_TURNS, ReviewDoubt, ReviewFilter, ReviewMood, ReviewReason, ReviewReport, ReviewRow, ReviewTurn,
  filterReviews, morningWords, outcomeOf, readMistakes, readReview, reasonFor, reviewFacts, reviewInput, reviewInstructions, reviewReport, withoutPrivateThings,
} from './sales-bot-review.rules';
import { InyoraPerson, QUIET_AFTER_MS } from './sales-bot-tile.rules';
import { SalesBotTileService } from './sales-bot-tile.service';
import { SALES_BOT_LEARNING_SWITCH, SALES_BOT_MESSAGE, SALES_BOT_REVIEWS_SWITCH } from './sales-bot.rules';

const DAY = 24 * 60 * 60_000;
const PER_RUN = 20;
const AT_ONCE = 3;
/** The 2-minute job has other work after this step: 40 seconds at most. The last ones begin after 25, and one may take 15. */
const BEGIN_FOR_MS = 25_000;
const ONE_MAY_TAKE_MS = 15_000;
/** Older chats teach nothing any more. Their words are cleared later, and a chat without words is never sent. */
const LOOK_BACK_MS = 90 * DAY;
/** A chat that could not be reviewed waits this long, and is left alone after this many tries until the server starts again. */
const TRY_AGAIN_MS = 60 * 60_000;
const TRIES = 3;

const LIST_LIMIT = 300;
const DOWNLOAD_DAYS = 31;
const CHATS_AT_A_TIME = 200;
const MORNING_HOUR = 9;
export const CHATS_EXPORT_ACTION = 'sales_bot.chats_exported';

const MESSAGE = { conversationId: true, direction: true, kind: true, templateName: true, sentByStaffId: true, body: true, mediaType: true, createdAt: true } satisfies Prisma.WhatsAppMessageSelect;
type MessageRow = Prisma.WhatsAppMessageGetPayload<{ select: typeof MESSAGE }>;
/** What was really said: never a message of ours that did not go. */
const SAID = { OR: [{ direction: 'in' }, { status: { not: 'failed' } }] } satisfies Prisma.WhatsAppMessageWhereInput;

interface Due {
  id: string;
  conversationId: string;
  side: string;
  lastMessageAt: Date;
}

/**
 * Reviews of Inyora's own chats (owner, 29 Dec 2026, switch sales_bot_reviews): the small model reads a chat that is over and
 * says why the person did not register, what they doubted and what she did wrong. Who registered, paid or stopped comes from our
 * records, never from the model. It only looks back: nothing here writes to a person or changes how she talks.
 * What the reviews say is personal data: never in a log or the audit log, cleared with the conversation.
 */
@Injectable()
export class SalesBotReviewService {
  private readonly logger = new Logger(SalesBotReviewService.name);
  private readonly failed = new Map<string, { times: number; until: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly switches: RuntimeSwitchService,
    private readonly brain: SalesBotBrainService,
    private readonly tile: SalesBotTileService,
    private readonly pricing: PricingService,
    private readonly notifications: NotificationService,
    private readonly clock: WhatsAppInboxClock,
  ) {}

  // ------------------------------------------------------------------ the 2-minute sweep

  /** Reviews what is due, then the CEO's morning bell. How many chats were reviewed. */
  async sweep(now: Date): Promise<number> {
    const [on, learning] = await Promise.all([this.switches.isOn(SALES_BOT_REVIEWS_SWITCH), this.switches.isOn(SALES_BOT_LEARNING_SWITCH)]);
    if (!on && !learning) return 0;
    const reviewed = await this.reviewDue(now);
    await this.tellOwner(now);
    return reviewed;
  }

  private async reviewDue(now: Date): Promise<number> {
    if (!(await this.brain.mayReview())) return 0;
    const due = await this.due(now);
    if (!due.length) return 0;
    const [people, prices] = await Promise.all([this.tile.peopleWhere({ id: { in: due.map((d) => d.id) } }, now), this.pricing.current()]);
    const personOf = new Map(people.map((p) => [p.conversationId, p]));
    const instructions = reviewInstructions(prices);
    const began = Date.now();
    let done = 0;
    for (let i = 0; i < due.length && Date.now() - began < BEGIN_FOR_MS; i += AT_ONCE) {
      const results = await Promise.all(due.slice(i, i + AT_ONCE).map((chat) => this.reviewOne(chat, personOf.get(chat.conversationId), instructions, now).catch((error) => {
        // Never what the chat or the review said: only that it did not work.
        this.logger.warn(`Chat ${chat.id} was not reviewed: ${(error as Error).name}`);
        return 'failed' as const;
      })));
      results.forEach((result, k) => {
        const { id } = due[i + k];
        if (result === 'failed') this.failed.set(id, { times: (this.failed.get(id)?.times ?? 0) + 1, until: now.getTime() + TRY_AGAIN_MS });
        else this.failed.delete(id);
      });
      done += results.filter((r) => r === 'saved').length;
      // The money is used up, or the AI company does not answer: the rest waits for a later run.
      if (results.every((r) => r === 'failed' || r === 'limit')) break;
    }
    return done;
  }

  /** Chats that ended and were never reviewed, and chats where nobody wrote for 3 hours that have no review or an older one. Newest first. */
  private due(now: Date): Promise<Due[]> {
    const at = (time: number) => Prisma.sql`(${new Date(time).toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
    const quiet = Prisma.sql`w."lastMessageAt" <= ${at(now.getTime() - QUIET_AFTER_MS)}`;
    const leftAlone = [...this.failed].filter(([, f]) => f.times >= TRIES || f.until > now.getTime()).map(([id]) => id);
    return this.prisma.$queryRaw<Due[]>(Prisma.sql`
      SELECT c."id", c."conversationId", c."side", w."lastMessageAt"
      FROM "SalesBotChat" c
      JOIN "WhatsAppConversation" w ON w."id" = c."conversationId"
      LEFT JOIN "SalesBotReview" r ON r."chatId" = c."id"
      WHERE c."test" = false
        AND w."phone" NOT LIKE 'anon:%'
        AND w."lastMessageAt" >= ${at(now.getTime() - LOOK_BACK_MS)}
        AND ((r."id" IS NULL AND (c."status" <> 'active' OR ${quiet})) OR (r."lastMessageAt" < w."lastMessageAt" AND ${quiet}))
        AND EXISTS (SELECT 1 FROM "WhatsAppMessage" m WHERE m."conversationId" = w."id" AND m."direction" = 'in' AND (m."body" IS NOT NULL OR m."mediaType" IS NOT NULL))
        ${leftAlone.length ? Prisma.sql`AND c."id" NOT IN (${Prisma.join(leftAlone)})` : Prisma.empty}
      ORDER BY w."lastMessageAt" DESC, c."id"
      LIMIT ${PER_RUN}`);
  }

  private async reviewOne(chat: Due, person: InyoraPerson | undefined, instructions: string, now: Date): Promise<'saved' | 'gone' | 'limit' | 'failed'> {
    if (!person) return 'gone';
    const messages = await this.prisma.whatsAppMessage.findMany({ where: { conversationId: chat.conversationId, ...SAID }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: REVIEW_TURNS, select: MESSAGE });
    const answer = await this.brain.review(chat.id, instructions, reviewInput(reviewFacts(person, chat.side), messages.reverse().map(turnOf)), ONE_MAY_TAKE_MS);
    if (answer.review === null) return answer.why === 'failed' ? 'failed' : 'limit';
    const found = readReview(answer.review);
    if (!found) return 'failed';
    // Erased while the model was reading: nothing about this person is written down any more.
    const still = await this.prisma.whatsAppConversation.count({ where: { id: chat.conversationId, NOT: { phone: { startsWith: 'anon:' } } } });
    if (!still) return 'gone';
    const outcome = outcomeOf(person);
    const reasonNotRegistered = reasonFor(outcome, found.reason);
    const { wanted, doubts, mood, summary, suggestion } = found;
    const mistakes = found.mistakes as unknown as Prisma.InputJsonValue;
    const { lastMessageAt } = chat;
    const { model } = answer;
    await this.prisma.salesBotReview.upsert({
      where: { chatId: chat.id },
      create: { chatId: chat.id, outcome, reasonNotRegistered, wanted, doubts, mistakes, mood, summary, suggestion, lastMessageAt, model, createdAt: now, updatedAt: now },
      update: { outcome, reasonNotRegistered, wanted, doubts, mistakes, mood, summary, suggestion, lastMessageAt, model, updatedAt: now },
    });
    return 'saved';
  }

  // ------------------------------------------------------------------ the CEO's morning

  /** Once a day after 9 AM in India. The bell itself is the memory, so a restart never sends it twice. */
  private async tellOwner(now: Date): Promise<void> {
    if (getCalendarPartsInTimezone(now, 'Asia/Kolkata').hour < MORNING_HOUR) return;
    const day = istDayKey(new Date(now.getTime() - DAY));
    const about = { kind: 'inyora_yesterday' as const, subjectType: 'sales_bot_day', subjectId: day };
    const [owners, told] = await Promise.all([
      this.prisma.staff.findMany({ where: { role: 'ceo', status: 'active' }, select: { id: true } }),
      this.prisma.notification.findMany({ where: about, select: { recipientStaffId: true } }),
    ]);
    const has = new Set(told.map((t) => t.recipientStaffId));
    const waiting = owners.filter((o) => !has.has(o.id));
    if (!waiting.length) return;
    const { people, report } = await this.reportOf(day, day, now);
    const { title, body } = morningWords(report, people.filter((p) => p.registered).length, people.filter((p) => p.place === 'paid').length);
    for (const owner of waiting) {
      await this.notifications.open({ ...about, recipientStaffId: owner.id, title, body, link: notificationLink('ceo', about.kind, { day }), once: true }, now);
    }
  }

  // ------------------------------------------------------------------ the tab "What to improve"

  /** The saved reviews of these people, each beside where the person stands now. */
  private async rowsOf(people: InyoraPerson[]): Promise<ReviewRow[]> {
    const saved = await this.prisma.salesBotReview.findMany({ where: { chat: { conversationId: { in: people.map((p) => p.conversationId) } } }, include: { chat: { select: { conversationId: true } } } });
    const byChat = new Map(saved.map((r) => [r.chat.conversationId, r]));
    return people.flatMap((p) => {
      const review = byChat.get(p.conversationId);
      return review ? [rowOf(p, review)] : [];
    });
  }

  private async reportOf(from: string | undefined, to: string | undefined, now: Date): Promise<{ people: InyoraPerson[]; report: ReviewReport }> {
    const range = scoreboardRange(from, to, now);
    const people = await this.tile.people(range, now);
    return { people, report: reviewReport(range, people, await this.rowsOf(people)) };
  }

  async report(from?: string, to?: string): Promise<ReviewReport> {
    return (await this.reportOf(from, to, this.clock.now())).report;
  }

  /** The people behind a number of the report, the newest first. No phone number: the chat opens from the row. */
  async list(from: string | undefined, to: string | undefined, filter: ReviewFilter): Promise<{ count: number; rows: ReviewRow[] }> {
    for (const [name, known] of Object.entries({ outcome: OUTCOMES, reason: REASONS, doubt: DOUBTS, mistake: MISTAKES })) {
      const value = filter[name as keyof ReviewFilter];
      if (value && !(known as readonly string[]).includes(value)) throw new BadRequestException(`${name} is not one of the known values`);
    }
    const now = this.clock.now();
    const rows = filterReviews(await this.rowsOf(await this.tile.people(scoreboardRange(from, to, now), now)), filter);
    return { count: rows.length, rows: rows.slice(0, LIST_LIMIT) };
  }

  /**
   * Every chat of these days as one CSV, one line per person, also the ones not reviewed yet: the owner gives it to whoever
   * improves her. Phone numbers, long numbers, codes and links are taken out. One audit row for each download: no name, no text.
   */
  async download(actorId: string, from?: string, to?: string): Promise<{ filename: string; csv: string }> {
    const now = this.clock.now();
    const range = scoreboardRange(from, to, now);
    if (range.to.getTime() - range.from.getTime() > DOWNLOAD_DAYS * DAY) throw new BadRequestException(`Pick at most ${DOWNLOAD_DAYS} days for a download.`);
    const people = await this.tile.people(range, now);
    const reviews = new Map((await this.rowsOf(people)).map((r) => [r.conversationId, r]));
    const lines: string[][] = [];
    for (let i = 0; i < people.length; i += CHATS_AT_A_TIME) {
      const some = people.slice(i, i + CHATS_AT_A_TIME);
      const said = new Map<string, string[]>(some.map((p) => [p.conversationId, []]));
      const messages = await this.prisma.whatsAppMessage.findMany({ where: { conversationId: { in: [...said.keys()] }, ...SAID }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: MESSAGE });
      for (const m of messages) {
        const t = turnOf(m);
        said.get(m.conversationId)?.push(`${t.at} ${t.who === 'person' ? 'Person' : t.who === 'staff' ? 'Our staff' : t.who === 'automatic' ? 'Automatic message' : t.who}: ${withoutPrivateThings(t.text)}`);
      }
      for (const p of some) lines.push(fileLine(p, reviews.get(p.conversationId), said.get(p.conversationId)!));
    }
    const [first, last] = [istDayKey(range.from), istDayKey(range.lastDay)];
    await this.audit.log({ actorId, action: CHATS_EXPORT_ACTION, entityType: 'list_export', entityCode: '/sales-bot/reviews/download', after: { rows: lines.length, from: first, to: last, format: 'csv' } });
    return { filename: `inyora-chats-${first}-to-${last}.csv`, csv: BOM + toCsv(FILE_COLUMNS, lines, 'ceo') };
  }
}

const FILE_COLUMNS = ['Name', 'Code', 'She began', 'Where they are now', 'Wanted', 'Why not registered', 'What they asked or doubted', 'Mistakes she made', 'Summary', 'What could be better', 'Conversation'];

function fileLine(p: InyoraPerson, review: ReviewRow | undefined, said: string[]): string[] {
  const cells = [
    p.name ?? '',
    p.code ?? '',
    formatDateTime12IST(p.startedAt),
    OUTCOME_WORDS[outcomeOf(p)],
    review?.wanted ?? '',
    review ? REASON_WORDS[review.reason] : 'Not reviewed yet',
    review?.doubts.map((d) => DOUBT_WORDS[d]).join('; ') ?? '',
    review?.mistakes.map((m) => `${MISTAKE_WORDS[m.kind]}: ${m.what}`).join('; ') ?? '',
    review?.summary ?? '',
    review?.suggestion ?? '',
    said.join(' | '),
  ];
  // One line per person: a typed line break never splits a row in two. Trimmed, so the formula guard sees the real first letter.
  return cells.map((c) => c.replace(/\s+/g, ' ').trim());
}

function rowOf(p: InyoraPerson, review: SalesBotReview): ReviewRow {
  const outcome = outcomeOf(p);
  return {
    conversationId: p.conversationId,
    name: p.name,
    code: p.code,
    outcome,
    reason: reasonFor(outcome, review.reasonNotRegistered as ReviewReason),
    wanted: review.wanted,
    doubts: review.doubts as ReviewDoubt[],
    mistakes: readMistakes(review.mistakes),
    mood: review.mood as ReviewMood,
    summary: review.summary,
    suggestion: review.suggestion,
    reviewedAt: review.updatedAt,
    startedAt: p.startedAt,
  };
}

const MEDIA_WORDS: Record<string, string> = { audio: '[voice note]', image: '[photo]', video: '[video]', document: '[file]' };

function turnOf(m: MessageRow): ReviewTurn {
  const hers = m.kind === BOT_MESSAGE_KIND && m.templateName === SALES_BOT_MESSAGE;
  const words = m.body?.trim();
  const media = m.mediaType ? MEDIA_WORDS[m.mediaType] ?? '[file]' : null;
  return {
    who: m.direction === 'in' ? 'person' : hers ? 'Inyora' : m.sentByStaffId ? 'staff' : 'automatic',
    at: formatDayTime12IST(m.createdAt),
    text: [media, words].filter(Boolean).join(' ') || '[a message without words]',
  };
}
