import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, SalesBotLessonSet } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { notificationLink } from '../notification/notification.constants';
import { NotificationService } from '../notification/notification.service';
import { PricingService } from '../pricing/pricing.service';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { SalesBotBrainService } from './sales-bot-brain.service';
import {
  CHECK_INSTRUCTIONS, CHECK_SCHEMA, DroppedLesson, LEARN_AFTER, LEARN_SCHEMA, Lesson, REVIEWS_READ, Steps,
  checkInput, gotWorse, learnInput, learnInstructions, lessonsText, nextLessons, passedCheck, readDropped, readLessons, readSteps, sameLesson, stepsOf,
} from './sales-bot-lessons.rules';
import { salesPlaybook } from './sales-bot-prompt';
import { readMistakes } from './sales-bot-review.rules';
import { QUIET_AFTER_MS } from './sales-bot-tile.rules';
import { SalesBotTileService } from './sales-bot-tile.service';
import { SALES_BOT_LEARNING_SWITCH, SALES_BOT_SWITCH } from './sales-bot.rules';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** The first lessons come from the last day, and a set is compared with the three days before it. */
const FIRST_LOOK_MS = DAY;
const COMPARE_MS = 3 * DAY;
const READ_LATE_MS = 2 * QUIET_AFTER_MS;
const CHECK_EVERY_MS = HOUR;
const TRY_AGAIN_MS = HOUR;
const LEARN_MS = 120_000;
const CHECK_MS = 45_000;
const HISTORY = 8;
/** Lines taken out in this many sets are never written again. */
const REMEMBER_SETS = 60;
export const LESSON_REMOVED_ACTION = 'sales_bot.lesson_removed';

const json = (value: unknown) => value as Prisma.InputJsonValue;

/**
 * Inyora improves herself (owner, 31 Dec 2026, switch sales_bot_learning). After every LEARN_AFTER reviewed chats the careful model reads
 * the reviews and the steps, and writes a new set of lessons; each new line must pass the rules in code and a second look before she
 * uses it. When clearly fewer people go on, the set is taken back. It never changes prices, checks or what the software decides.
 */
@Injectable()
export class SalesBotLessonsService {
  private readonly logger = new Logger(SalesBotLessonsService.name);
  private busy = false;
  private notBefore = 0;
  private checkedAt = 0;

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

  private latest(): Promise<SalesBotLessonSet | null> {
    return this.prisma.salesBotLessonSet.findFirst({ orderBy: { version: 'desc' } });
  }

  /** The end of her script. Empty while the switch is off, and never a reason for an answer to fail. */
  async forScript(): Promise<string> {
    try {
      if (!(await this.switches.isOn(SALES_BOT_LEARNING_SWITCH))) return '';
      return lessonsText(readLessons((await this.latest())?.lessons));
    } catch (error) {
      this.logger.warn(`Her lessons could not be read: ${(error as Error).name}`);
      return '';
    }
  }

  // ------------------------------------------------------------------ learning

  /** One look at a time. What happened: nothing due, new lessons (also none new), taken back, or it did not work and is tried again later. */
  async sweep(now: Date): Promise<'off' | 'nothing' | 'learned' | 'taken_back' | 'failed'> {
    if (this.busy || now.getTime() < this.notBefore) return 'nothing';
    this.busy = true;
    try {
      if (!(await this.switches.isOn(SALES_BOT_LEARNING_SWITCH)) || (await this.switches.value(SALES_BOT_SWITCH)) === 'off') return 'off';
      const current = await this.latest();
      const since = current?.startedAt ?? new Date(now.getTime() - FIRST_LOOK_MS);
      const read = await this.readSince(since);
      const due = read >= LEARN_AFTER;
      if (!due && now.getTime() - this.checkedAt < CHECK_EVERY_MS) return 'nothing';
      this.checkedAt = now.getTime();
      const steps = current ? await this.steps(current.startedAt, now, now) : null;
      const before = current ? await this.steps(new Date(current.startedAt.getTime() - COMPARE_MS), current.startedAt, now) : null;
      if (current && steps && before && readLessons(current.lessons).some((l) => l.since === current.version) && gotWorse(steps, before)) {
        await this.takeBack(current, steps, read, now);
        return 'taken_back';
      }
      if (!due) return 'nothing';
      if (await this.learn(current, since, steps, before, read, now)) return 'learned';
      this.notBefore = now.getTime() + TRY_AGAIN_MS;
      return 'failed';
    } catch (error) {
      this.notBefore = now.getTime() + TRY_AGAIN_MS;
      throw error;
    } finally {
      this.busy = false;
    }
  }

  /** Chats read since then. A chat is read three hours after its last message; a much older one teaches nothing new. */
  private freshSince(since: Date): Prisma.SalesBotReviewWhereInput {
    return { updatedAt: { gt: since }, lastMessageAt: { gt: new Date(since.getTime() - READ_LATE_MS) } };
  }
  private readSince(since: Date): Promise<number> {
    return this.prisma.salesBotReview.count({ where: this.freshSince(since) });
  }

  /** The people who began in this time. Somebody of the last three hours may still be writing, and does not count yet. */
  private async steps(from: Date, to: Date, now: Date): Promise<Steps> {
    const until = new Date(Math.min(to.getTime(), now.getTime() - QUIET_AFTER_MS));
    return stepsOf(until > from ? await this.tile.peopleWhere({ createdAt: { gte: from, lt: until } }, now) : []);
  }

  private async droppedBefore(): Promise<DroppedLesson[]> {
    const sets = await this.prisma.salesBotLessonSet.findMany({ orderBy: { version: 'desc' }, take: REMEMBER_SETS, select: { dropped: true } });
    return sets.flatMap((s) => readDropped(s.dropped));
  }

  private async learn(current: SalesBotLessonSet | null, since: Date, steps: Steps | null, before: Steps | null, read: number, now: Date): Promise<boolean> {
    const [reviews, prices, dropped] = await Promise.all([
      this.prisma.salesBotReview.findMany({ where: this.freshSince(since), orderBy: { lastMessageAt: 'desc' }, take: REVIEWS_READ, include: { chat: { select: { details: true, conversation: { select: { profileName: true } } } } } }),
      this.pricing.current(),
      this.droppedBefore(),
    ]);
    const names = reviews.flatMap((r) => [(r.chat.details as { name?: unknown } | null)?.name, r.chat.conversation.profileName]).filter((n): n is string => typeof n === 'string');
    const lessonsNow = readLessons(current?.lessons);
    const input = learnInput({ now: steps ?? (await this.steps(since, now, now)), before, lessons: lessonsNow, dropped, reviews: reviews.map((r) => ({ ...r, mistakes: readMistakes(r.mistakes) })) });
    const version = (current?.version ?? 0) + 1;
    const wrote = await this.brain.study(learnInstructions(salesPlaybook(prices)), input, LEARN_SCHEMA, LEARN_MS);
    const next = wrote && nextLessons(wrote.answer, { current: lessonsNow, dropped, version, names });
    if (!next) return false;
    let { lessons, added } = next;
    if (added.length) {
      const checked = await this.brain.study(CHECK_INSTRUCTIONS, checkInput(added), CHECK_SCHEMA, CHECK_MS);
      if (!checked) return false;
      const good = passedCheck(checked.answer, added);
      added = added.filter((l) => good.has(l.id));
      lessons = lessons.filter((l) => l.since !== version || good.has(l.id));
    }
    // Switched off while the model was thinking: nothing is written.
    if (!(await this.switches.isOn(SALES_BOT_LEARNING_SWITCH))) return false;
    await this.replace(current, { version, lessons, chatsRead: read, model: wrote.model }, 'learned', steps, [], now);
    if (added.length) await this.tell(version, added.length === 1 ? 'Inyora learned 1 new thing' : `Inyora learned ${added.length} new things`, `She read ${read} chats. New: ${added[0].text}`, now);
    return true;
  }

  /** The new lines of this set go out and are never written again; the older ones stay. */
  private async takeBack(current: SalesBotLessonSet, steps: Steps, read: number, now: Date): Promise<void> {
    const lessons = readLessons(current.lessons);
    const bad = lessons.filter((l) => l.since === current.version);
    await this.replace(current, { version: current.version + 1, lessons: lessons.filter((l) => l.since !== current.version), chatsRead: read, model: current.model }, 'worse', steps, bad.map((l) => ({ text: l.text, by: 'worse' as const })), now);
    await this.tell(current.version + 1, 'Inyora took back her last lessons', 'Fewer people went on after them, so she talks the way she did before.', now);
  }

  private async replace(current: SalesBotLessonSet | null, next: { version: number; lessons: Lesson[]; chatsRead: number; model: string }, endReason: 'learned' | 'worse', steps: Steps | null, bad: DroppedLesson[], now: Date): Promise<void> {
    const { version, chatsRead, model } = next;
    await this.prisma.$transaction(async (tx) => {
      let { lessons } = next;
      if (current) {
        await tx.$queryRaw`SELECT "id" FROM "SalesBotLessonSet" WHERE "id" = ${current.id} FOR UPDATE`;
        const row = await tx.salesBotLessonSet.findUniqueOrThrow({ where: { id: current.id }, select: { dropped: true } });
        // The owner took a line out while the model was thinking: it stays out.
        const out = readDropped(row.dropped);
        lessons = lessons.filter((l) => !out.some((d) => sameLesson(d.text, l.text)));
        const dropped = json(out.concat(bad));
        await tx.salesBotLessonSet.update({ where: { id: current.id }, data: { endedAt: now, endReason, result: json(steps ?? {}), dropped } });
      }
      await tx.salesBotLessonSet.create({ data: { version, lessons: json(lessons), chatsRead, model, startedAt: now } });
    });
  }

  private async tell(version: number, title: string, body: string, now: Date): Promise<void> {
    const owners = await this.prisma.staff.findMany({ where: { role: 'ceo', status: 'active' }, select: { id: true } });
    for (const owner of owners) {
      await this.notifications.open({ kind: 'inyora_learned', subjectType: 'sales_bot_lessons', subjectId: String(version), recipientStaffId: owner.id, title, body, link: notificationLink('ceo', 'inyora_learned', {}), once: true }, now);
    }
  }

  // ------------------------------------------------------------------ the CEO's page

  async overview() {
    const now = this.clock.now();
    const [on, sets] = await Promise.all([this.switches.isOn(SALES_BOT_LEARNING_SWITCH), this.prisma.salesBotLessonSet.findMany({ orderBy: { version: 'desc' }, take: HISTORY })]);
    const [current, ...older] = sets;
    const read = await this.readSince(current?.startedAt ?? new Date(now.getTime() - FIRST_LOOK_MS));
    const [steps, before] = current
      ? await Promise.all([this.steps(current.startedAt, now, now), this.steps(new Date(current.startedAt.getTime() - COMPARE_MS), current.startedAt, now)])
      : [null, null];
    return {
      on,
      chatsRead: Math.min(read, LEARN_AFTER),
      learnsAfter: LEARN_AFTER,
      current: current ? { version: current.version, startedAt: current.startedAt, chatsRead: current.chatsRead, lessons: readLessons(current.lessons), steps, before } : null,
      history: older.map((s) => ({ version: s.version, startedAt: s.startedAt, endedAt: s.endedAt, endReason: s.endReason, added: readLessons(s.lessons).filter((l) => l.since === s.version).map((l) => l.text), dropped: readDropped(s.dropped), steps: readSteps(s.result) })),
    };
  }

  async remove(actorId: string, lessonId: string) {
    await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "SalesBotLessonSet" ORDER BY "version" DESC LIMIT 1 FOR UPDATE`;
      const row = locked ? await tx.salesBotLessonSet.findUnique({ where: { id: locked.id } }) : null;
      const lessons = readLessons(row?.lessons);
      const out = lessons.find((l) => l.id === lessonId);
      if (!row || !out) throw new NotFoundException('This lesson is not in her script any more.');
      const left = json(lessons.filter((l) => l.id !== lessonId));
      const dropped = json(readDropped(row.dropped).concat({ text: out.text, by: 'owner' }));
      await tx.salesBotLessonSet.update({ where: { id: row.id }, data: { lessons: left, dropped } });
    });
    await this.audit.log({ actorId, action: LESSON_REMOVED_ACTION, entityType: 'sales_bot_lesson', entityCode: lessonId, after: { removed: true } });
    return this.overview();
  }
}
