import { JobSeekerFlowEvents, JobSeekerPaidMessageEvent } from '../job-seeker/job-seeker-flow-events';
import { welcomeText } from './sales-bot-welcome';
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma, SalesBotChat, WhatsAppConversation } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { isOfficeOpen } from '../../common/office-hours';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { runWithOutboxSubject } from '../../common/safe-recipients/safe-recipients';
import { formatDateTime12IST } from '../../common/time/clock12';
import { getCalendarPartsInTimezone, localCalendarToUtc } from '../../common/time/period-boundary';
import { WHATSAPP_PROVIDER, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import { BusinessService } from '../business/business.service';
import type { CreateBusinessDto } from '../business/dto/create-business.dto';
import { findBan } from '../conduct/permanent-ban.check';
import { ConsentLinkService } from '../consent/consent-link.service';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { FirstHireService } from '../first-hire/first-hire.service';
import type { CreateJobSeekerDto } from '../job-seeker/dto/create-job-seeker.dto';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { inQuietHours } from '../message/quiet-hours';
import { NotificationService } from '../notification/notification.service';
import { PricingService } from '../pricing/pricing.service';
import { LeadCallService } from '../whatsapp-inbox/lead-call.service';
import { SalesBotHandler, SalesBotHook } from '../whatsapp-inbox/sales-bot.hook';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { BOT_MESSAGE_KIND, BotInboundMessage } from '../whatsapp-inbox/whatsapp-bot.service';
import { OFFICE_PHONE_TEXT } from '../whatsapp-inbox/whatsapp-bot-text';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { previewOf } from '../whatsapp-inbox/whatsapp-inbox-view';
import { ChatTurn, SalesBotBrainService } from './sales-bot-brain.service';
import { asksSomething } from './sales-bot-photos.rules';
import { SalesBotPhotosService } from './sales-bot-photos.service';
import { SalesBotLessonsService } from './sales-bot-lessons.service';
import { SalesBotReviewService } from './sales-bot-review.service';
import { SALES_BOT_CV_SWITCH } from './sales-bot-cv.rules';
import { BYE_TEXT, CALL_BACK_TEXT, DETAILS_READY_TEXT, LINK_COMING_TEXT, openJobsText, photoUnseenText, QUIET_AFTER_MONEY_NOTE, QUIET_EARLY_NOTE, FOLLOW_UP_NOTES, HANDOVER_TEXT, OpenVacancy, PersonNow, STOP_TEXT, SalesPrices, WHY_NOT_NOTE, isPhotoGotText, linkMessage, formDetailsText, personSheet, photoGotText, recentLanguage, rupeesOf, salesPlaybook } from './sales-bot-prompt';
import {
  AskGroup, BIG_ORDER, BotSide, HandoverReason, SALES_BOT_FOLLOW_UPS_SWITCH, SALES_BOT_MESSAGE, SALES_BOT_PEOPLE_SWITCH, SALES_BOT_STEP, SALES_BOT_SWITCH, SALES_BOT_WAITING_SWITCH, SalesDetails, SalesReply, WAITING_WINDOW_MS,
  ageToConfirm, birthDateLooksWrong, CALL_BACKS_PER_HOUR, CallBackSlot, callBackSlots, callBackWasOffered, correctedDetails, META_TOO_MANY, isTestPhone, isUnderAge, maxPeople, missingForLink, neededFirst, moneyTooSoon, needsCarefulModel, newPeoplePerDay, readDetails, readPractice, replyProblem, saysCharge, saysFreeToday, saysNotInterested, saysProfileMade, saysStop, spendLimits, termsWereTold, tiringQuestion, tradeOf, versionOf, wantsUsAgain, comesBackToRegister,
} from './sales-bot.rules';
import { TEAM_TOO, agreedBefore, asksAboutLink, asksForLink, asksToSendLink, asksToStop, lakhsAMonth, leavesItThere, onlyPolite, saysNothingOpen, saysYes, talksAboutThem } from './sales-bot-stay.rules';

type LinkKind = 'registration' | 'payment' | 'agreement' | 'hire_payment';
type EndStatus = 'handed_over' | 'stopped' | 'under_age' | 'finished';

/** Quick messages in a row are read together. */
const WAIT_FOR_MORE_MS = 6_000;
const WORKING_MS = 3 * 60_000;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** Follow-ups: after 3 quiet hours, and once more the next day while Meta's 24 hours are still open. Then never again. */
const FIRST_FOLLOW_UP_MS = 3 * HOUR;
const LAST_FOLLOW_UP_FROM_MS = 20 * HOUR;
const WINDOW_MARGIN_MS = 10 * 60_000;
const HISTORY = 24;
const MAX_LINKS = 3;
/** The newest open jobs she is told; more would make every answer dear. */
const MAX_JOBS = 80;
/** They speak of a link themselves (ours from the website, or one a colleague sent). */
/** "Sorry, earlier I said it is free": they heard that it changed. */
const WAS_FREE = /\bfree\b|\bfre\b|ಉಚಿತ|ಫ್ರೀ|मुफ़?्त|फ्री|नि:शुल्क/i;
const LINK_TALK = /\blink|\bpage\b|ಲಿಂಕ್|ಪೇಜ್|लिंक|पेज/i;
/** Office people who wrote in the chat this recently keep it: the bot does not start in the middle of their talk. */
const STAFF_TALK_MS = DAY;
/** People already waiting: written at least this long ago, inside WAITING_WINDOW_MS, this many per 2 minutes and this many at the same time. */
const WAITING_FROM_MS = 5 * 60_000;
const WAITING_PER_SWEEP = 20;
const WAITING_AT_ONCE = 5;
/** The same 2-minute job has other work after this one: no new person is begun after this long. */
const WAITING_FOR_MS = 50_000;
/** Read this many at a time, further back while people are skipped (our staff called them), so nobody at the end is forgotten. */
const WAITING_LOOK = 200;
/** One after the other, about 10 seconds each: the rest gets the next run. */
const CUSTOMERS_PER_SWEEP = 5;
/** Our own staff wrote in this chat and then did not answer for this long: she answers (owner, 1 Jan 2027). */
const STAFF_SILENT_MS = 30 * 60_000;
/** A person's to answer, however long it takes. */
const ONLY_A_PERSON: readonly HandoverReason[] = ['refund', 'angry_or_unsafe'];
/** An answer that did not go is tried this often before the team gets the chat. */
const TRIES = 4;
/** This many people are without a first answer because the AI company does not answer: no new ones until it does. */
const TROUBLE = 5;
/** Quiet people: at the same time, and no new one is begun after this long. */
const FOLLOW_UPS_AT_ONCE = 3;
/** On 2 January 2027 about 150 reminders went in six minutes at 9 AM, and Meta stopped every message of Laboura for four hours. */
const FOLLOW_UPS_PER_SWEEP = 3;
/** Everybody the 2-minute job writes to, all kinds together. Somebody who writes now is answered at once, outside this. */
const PEOPLE_PER_SWEEP = 20;
/** Meta said "too many": nothing goes for this long, then one message tries, and the rest follows only when that one arrived. */
const META_REST_MS = 15 * 60_000;
const META_REMEMBERED_MS = 12 * HOUR;
/** No reminders for this long after it: answers come first. */
const META_NO_REMINDERS_MS = 3 * HOUR;
/** An answer Meta did not deliver is written again until this many messages to the person were refused. */
const MISSED_MESSAGES = 8;
const FOLLOW_UPS_FOR_MS = 40_000;
/** Where the details bot ended for good: too young, or a call was promised. The team's, never the sales bot's to open again. */
const NOT_OURS_TO_OPEN = ['under_age', 'call_me'];

/** They wrote, and nobody of ours answered for half an hour. */
const leftWaiting = (conversation: Pick<WhatsAppConversation, 'waitingSince'>, now: Date) =>
  conversation.waitingSince !== null && now.getTime() - conversation.waitingSince.getTime() >= STAFF_SILENT_MS;

const TALKS_OF_LINK = /\blinks?\b|ಲಿಂಕ್|लिंक/i;

const REASON_WORDS: Record<HandoverReason, string> = {
  asked_for_person: 'wants to talk to a person',
  says_paid: 'says they have paid',
  refund: 'asks for money back',
  angry_or_unsafe: 'is upset, or reports a cheat or an unsafe job',
  big_order: `needs ${BIG_ORDER} or more people`,
  unsure: 'needs an answer the bot is not sure of',
};

interface Subject {
  type: 'job_seeker' | 'business';
  id: string;
  paid: boolean;
  signed: boolean;
  /** Consent given (job seeker). */
  agreed: boolean;
  details: SalesDetails;
}

interface ThinkInput {
  chatId: string | null;
  turns: ChatTurn[];
  /** What they wrote since our last message. */
  newWords: string;
  saved: SalesDetails;
  side: BotSide;
  group: AskGroup | null;
  subject: Subject | null;
  prices: SalesPrices;
  followUp?: keyof typeof FOLLOW_UP_NOTES;
  now: Date;
  termsTold: boolean;
  linkKind: LinkKind | null;
  linksSent: number;
  /** A payment photo of theirs is being checked with the bank. */
  photoWaits: boolean;
  /** Our team has this chat too, and why; she answers and the team keeps it. */
  teamReason?: HandoverReason | null;
  /** We told them once that registering is free, and they have not heard yet that it is not. */
  toldFree?: boolean;
  /** Our team did not find their payment in the bank. */
  notFound?: boolean;
  /** The time of a call back that is already promised, in words. */
  callBooked?: string | null;
  needsCare: boolean;
  whatsappName: string | null;
  adHeadline: string | null;
  /** Their first "not interested": she asks why, once. */
  whyNot?: boolean;
  /** The one call back time she may promise. */
  callBack?: CallBackSlot | null;
  /** What their CV said, read just now. */
  cv?: string | null;
  /** When our agent last talked with them on the phone (the last day). */
  phoneTalk?: Date | null;
  /** One of our staff wrote in this chat too. */
  staffWrote?: boolean;
}
type Thought =
  | { reply: SalesReply; details: SalesDetails; as: BotSide; underAge: boolean; termsTold: boolean; bigOrder: boolean; corrected: ReturnType<typeof correctedDetails> }
  | { reply: null; refused: boolean; why: 'limit' | 'no_key' | 'failed' };

/**
 * The WhatsApp sales bot (owner, 28 Dec 2026). It talks to people the way the owner's playbook says, registers them and
 * sends the link. Off by default (switch sales_bot); "test" answers only the numbers in SALES_BOT_TEST_PHONES; "on" answers
 * people who write to us, at most the number on the switch
 * sales_bot_people (50). It never starts a chat by itself; with sales_bot_waiting on it also answers those still waiting.
 *
 * - The model writes words and proposes one action. Everything that matters is decided here: the prices, whether a link may go
 *   (details complete, full cost and refund told in an earlier message), what may not be said (replyProblem), who is under age.
 * - A person in the team always wins: one message from staff, and the bot is out of that chat for good.
 * - A payment photo (switch sales_bot_photos) is read and shown to the CEO; it never marks anyone paid.
 * - Free messages only, inside Meta's 24 hours. Two follow-ups at most, never between 9 PM and 9 AM.
 * - What people tell it is personal data: on SalesBotChat, never in a log or the audit log.
 */
@Injectable()
export class SalesBotService implements SalesBotHandler, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SalesBotService.name);
  private readonly timers = new Set<NodeJS.Timeout>();
  /** Tests turn this off and call runDue themselves. */
  autoRun = true;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly switches: RuntimeSwitchService,
    private readonly hook: SalesBotHook,
    private readonly brain: SalesBotBrainService,
    private readonly pricing: PricingService,
    private readonly jobSeekers: JobSeekerService,
    private readonly businesses: BusinessService,
    private readonly consentLinks: ConsentLinkService,
    private readonly firstHire: FirstHireService,
    private readonly leadCalls: LeadCallService,
    private readonly notifications: NotificationService,
    private readonly clock: WhatsAppInboxClock,
    private readonly photos: SalesBotPhotosService,
    private readonly reviews: SalesBotReviewService,
    private readonly lessons: SalesBotLessonsService,
    @Inject(WHATSAPP_PROVIDER) private readonly provider: WhatsAppProvider,
    @Optional() private readonly flowEvents?: JobSeekerFlowEvents,
  ) {}

  onModuleInit() {
    this.hook.register(this);
    this.flowEvents?.onPaidMessage((event) => this.paidMessage(event));
  }

  onModuleDestroy() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  // ------------------------------------------------------------------ a message comes in

  async onInbound(conversation: WhatsAppConversation, message: BotInboundMessage, now: Date): Promise<boolean> {
    try {
      const chat = (await this.chatFor(conversation, now, message.body ?? '')) ?? (await this.openedAgain(conversation, message, now));
      if (!chat) return await this.onlyThanked(conversation.id, message.body);
      await this.prisma.salesBotChat.update({ where: { id: chat.id }, data: { dueAt: new Date(now.getTime() + WAIT_FOR_MORE_MS), followUps: 0 } });
      this.runLater(chat.id, WAIT_FOR_MORE_MS);
      return true;
    } catch (error) {
      this.logger.error(`Sales bot could not take conversation ${conversation.id}: ${(error as Error).message}`);
      return false;
    }
  }

  /**
   * The chat had ended and they write again: they are answered (owner's live chats, 29 Dec 2026). Also when our team has it (they paid,
   * wait for a call): people who paid and got silence lose their trust (owner, 31 Dec 2026). The team keeps such a chat: see `restAgain`.
   */
  private async openedAgain(conversation: WhatsAppConversation, message: BotInboundMessage, now: Date): Promise<SalesBotChat | null> {
    const ended = await this.prisma.salesBotChat.findUnique({ where: { conversationId: conversation.id } });
    if (!ended || ended.status === 'active') return null;
    const words = message.body ?? '';
    const photo = !words.trim() && message.mediaType === 'image' && ended.status === 'handed_over' && (ended.handoverReason === 'unsure' || TEAM_TOO.includes(ended.handoverReason as HandoverReason));
    if (!photo && !wantsUsAgain(words, ended.status, ended.handoverReason)) return null;
    if (!(await this.brain.mayAnswer()) || !(await this.stillOurs(ended, conversation, now))) return null;
    const teams = ended.status === 'handed_over' && TEAM_TOO.includes(ended.handoverReason as HandoverReason) && !(ended.handoverReason === 'asked_for_person' && comesBackToRegister(words));
    // endedAt stays on a chat the team keeps: it goes back to them after the answer.
    const kept = teams || ended.status === 'finished';
    const claimed = await this.prisma.salesBotChat.updateMany({
      where: { id: ended.id, status: ended.status },
      data: { status: 'active', failures: 0, endedAt: kept ? undefined : null, handoverReason: kept ? undefined : null },
    });
    return claimed.count ? this.prisma.salesBotChat.findUniqueOrThrow({ where: { id: ended.id } }) : null;
  }

  /** "Ok" or "thanks" in a chat that was hers: nothing to answer, and no automatic "our team is away, an agent will call you" either. */
  private async onlyThanked(conversationId: string, words: string): Promise<boolean> {
    if (!words?.trim() || !onlyPolite(words) || !(await this.switches.isOn(SALES_BOT_SWITCH))) return false;
    return (await this.prisma.salesBotChat.count({ where: { conversationId, OR: [{ status: { in: ['finished', 'stopped'] } }, { status: 'handed_over', handoverReason: { not: null } }] } })) > 0;
  }

  /** She answered in a chat that is the team's (or a paid customer's): it stands with them as before. A message that came meanwhile gets its own turn first. */
  private async restAgain(chatId: string, status: 'handed_over' | 'finished', now: Date): Promise<void> {
    await this.prisma.salesBotChat.updateMany({ where: { id: chatId, status: 'active', dueAt: null }, data: { status, endedAt: now } });
  }

  /**
   * The bot's row for this chat when it may answer it, made on the first message; null when the chat is not the bot's. `customerSaid`
   * is what somebody who paid just wrote: also those who paid before she began are answered (owner, 31 Dec 2026).
   */
  private async chatFor(conversation: WhatsAppConversation, now: Date, customerSaid = ''): Promise<SalesBotChat | null> {
    const mode = await this.switches.value(SALES_BOT_SWITCH);
    if (mode !== 'on' && mode !== 'test') return null;
    const test = isTestPhone(conversation.phone);
    if (mode === 'test' && !test) return null;

    const existing = await this.prisma.salesBotChat.findUnique({ where: { conversationId: conversation.id } });
    if (existing) return existing.status === 'active' ? existing : null;

    if (!(await this.brain.mayAnswer()) || (await this.blocked(conversation.phone))) return null;
    const customer = wantsUsAgain(customerSaid, 'finished') && (await this.paidSeekers([conversation])).size > 0;
    if (!customer && !(await this.mayBeSoldTo(conversation))) return null;
    if (!test) {
      // Also in the middle of the details bot's questions (owner, 29 Dec 2026: "this should explain, onboard and take payment"):
      // what they already told it is in the chat, and the details bot stops below.
      const talking = await this.prisma.whatsAppMessage.count({
        where: { conversationId: conversation.id, direction: 'out', sentByStaffId: { not: null }, createdAt: { gte: new Date(now.getTime() - STAFF_TALK_MS) } },
      });
      if (talking > 0) return null;
      // The limit is for new people: a customer is never left without an answer because of it.
      const [people, today] = await Promise.all([
        this.prisma.salesBotChat.count({ where: { test: false } }),
        this.prisma.salesBotChat.count({ where: { test: false, createdAt: { gte: startOfIndiaDay(now) } } }),
      ]);
      if (!customer && (people >= maxPeople(await this.switches.value(SALES_BOT_PEOPLE_SWITCH)) || today >= newPeoplePerDay())) return null;
    }
    try {
      // A customer had the receipt already: no second welcome.
      const chat = await this.prisma.salesBotChat.create({ data: { conversationId: conversation.id, test, createdAt: now, side: customer ? 'job_seeker' : undefined, welcomedAt: customer ? now : undefined } });
      // The older details bot stays out of this chat from now on.
      await this.prisma.whatsAppConversation.update({ where: { id: conversation.id }, data: { botStep: SALES_BOT_STEP, botDoneAt: now } });
      return chat;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      return this.prisma.salesBotChat.findUnique({ where: { conversationId: conversation.id } });
    }
  }

  /** Asked not to be contacted, a wrong number, or banned: never a word from the bot. */
  private async blocked(phone: string): Promise<boolean> {
    return (await this.leadCalls.messagesBlockedOnNumber(phone)) || Boolean(await findBan(this.prisma, { phone }));
  }

  /** Of these chats, the job seekers who paid and are active: their record's ids. */
  private async paidSeekers(conversations: Pick<WhatsAppConversation, 'subjectType' | 'subjectId'>[]): Promise<Set<string>> {
    const ids = conversations.filter((c) => c.subjectType === 'job_seeker' && c.subjectId).map((c) => c.subjectId as string);
    if (!ids.length) return new Set();
    const seekers = await this.prisma.jobSeeker.findMany({ where: { AND: [NOT_BANNED_SEEKER, { id: { in: ids }, status: 'active', paymentReceivedAt: { not: null }, anonymisedAt: null }] }, select: { id: true } });
    return new Set(seekers.map((s) => s.id));
  }

  /** New people, and registered ones who have not paid. A referral partner or a banned person is the team's; somebody who paid, see `chatFor`. */
  private async mayBeSoldTo(conversation: WhatsAppConversation): Promise<boolean> {
    if (!conversation.subjectId) return true;
    if (conversation.subjectType === 'job_seeker') {
      const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: conversation.subjectId }, select: { status: true, paymentReceivedAt: true, anonymisedAt: true } });
      return Boolean(seeker) && !seeker!.paymentReceivedAt && !seeker!.anonymisedAt && ['lead', 'consented', 'pending_activation'].includes(seeker!.status);
    }
    if (conversation.subjectType === 'business') {
      const business = await this.prisma.business.findUnique({ where: { id: conversation.subjectId }, select: { firstHirePaidAt: true, anonymisedAt: true, _count: { select: { placements: true } } } });
      return Boolean(business) && !business!.firstHirePaidAt && !business!.anonymisedAt && business!._count.placements === 0;
    }
    return false;
  }

  private runLater(chatId: string, ms: number) {
    if (!this.autoRun) return;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      void this.answerNow(chatId).catch((error) => this.logger.error(`Sales bot failed on chat ${chatId}: ${(error as Error).message}`));
    }, ms + 50);
    timer.unref();
    this.timers.add(timer);
  }

  /** While Meta takes nothing the answer stays due, and the 2-minute job sends it once messages arrive again. */
  private async answerNow(chatId: string): Promise<boolean> {
    const now = this.clock.now();
    return (await this.metaGate(now)) === 'open' ? this.answer(chatId, now) : false;
  }

  // ------------------------------------------------------------------ the 2-minute sweep

  async sweep(now: Date): Promise<Record<string, number>> {
    if (!(await this.switches.isOn(SALES_BOT_SWITCH))) return { answered: 0, followUps: 0, paid: 0 };
    await this.tieOld().catch((error) => this.logger.error(`Chats were not tied to their records: ${(error as Error).name}`));
    const meta = await this.metaGate(now);
    if (meta === 'open') await this.welcomePaid(now).catch((error) => this.logger.error(`Welcomes after payment were not sent: ${(error as Error).name}`));
    const paid = await this.finishPaid(now);
    let [answered, followUps, waiting] = [0, 0, 0];
    if (meta !== 'rest') {
      await this.missedByMeta(now).catch((error) => this.logger.error(`Answers Meta did not deliver were not taken up: ${(error as Error).name}`));
      answered = await this.runDue(now, meta === 'try' ? 1 : PEOPLE_PER_SWEEP);
    }
    if (meta === 'open') {
      waiting = (await this.answerCustomers(now)) + (await this.answerForStaff(now));
      waiting += await this.answerWaiting(now, PEOPLE_PER_SWEEP - answered - waiting);
      followUps = await this.followUps(now, PEOPLE_PER_SWEEP - answered - waiting);
    }
    const photos = meta !== 'open' ? 0 : await this.photos.readNew(now, (conversation, photoAt) => this.thankForPhoto(conversation, photoAt, now)).catch((error) => {
      this.logger.error(`Payment photos were not read: ${(error as Error).name}`);
      return 0;
    });
    // Last: looking back at finished chats never keeps a person waiting.
    let reviewed = 0;
    try {
      reviewed = await this.reviews.sweep(now);
    } catch (error) {
      this.logger.error(`Finished chats were not reviewed: ${(error as Error).name}`);
    }
    // Thinking about a set of chats takes a minute: the 2-minute job never waits for it. The tests call it themselves.
    if (this.autoRun) void this.lessons.sweep(now).catch((error) => this.logger.error(`Inyora did not learn: ${(error as Error).name}`));
    return { answered, followUps, paid, waiting, photos, reviewed };
  }

  /**
   * May anything go out now? Meta takes a message first and says "too many" a moment later, so this reads what became of our last messages,
   * the team's too. 'rest': it refused one in the last 15 minutes. 'try': it did before, and nothing has arrived since: one message tries.
   */
  private async metaGate(now: Date): Promise<'open' | 'rest' | 'try'> {
    const refused = await this.lastRefused(now, META_REMEMBERED_MS);
    if (!refused) return 'open';
    const arrived = await this.prisma.whatsAppMessage.count({ where: { direction: 'out', status: { in: ['delivered', 'read'] }, createdAt: { gt: refused } } });
    if (arrived) return 'open';
    return now.getTime() - refused.getTime() < META_REST_MS ? 'rest' : 'try';
  }

  private async lastRefused(now: Date, withinMs: number): Promise<Date | null> {
    const row = await this.prisma.whatsAppMessage.findFirst({
      where: { direction: 'out', status: 'failed', errorCode: { in: [...META_TOO_MANY] }, createdAt: { gte: new Date(now.getTime() - withinMs), lte: now } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return row?.createdAt ?? null;
  }

  /**
   * People who wrote and got nothing: Meta refused the answer after we thought it had gone (2 Jan 2027, 9 AM to 1 PM), or they wrote while she was
   * switched off. Their answer is due again, oldest first. A refused link counts as never sent.
   */
  private async missedByMeta(now: Date): Promise<number> {
    const since = new Date(now.getTime() - WAITING_WINDOW_MS);
    const rows = await this.prisma.salesBotChat.findMany({
      where: {
        status: 'active', dueAt: null, lastBotAt: { not: null }, OR: [{ workingUntil: null }, { workingUntil: { lt: this.clock.now() } }],
        conversation: {
          status: 'open', lastInboundAt: { gte: since, lte: new Date(now.getTime() - WAITING_FROM_MS) },
          OR: [{ waitingSince: { not: null } }, { messages: { some: { direction: 'out', status: 'failed', errorCode: { in: [...META_TOO_MANY] }, createdAt: { gte: since } } } }],
        },
      },
      include: { conversation: true },
      orderBy: { conversation: { lastInboundAt: 'asc' } },
      take: WAITING_LOOK,
    });
    let found = 0;
    for (const { conversation, ...chat } of rows) {
      if (found >= PEOPLE_PER_SWEEP) break;
      const messages = await this.prisma.whatsAppMessage.findMany({
        where: { conversationId: conversation.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: HISTORY,
        select: { direction: true, status: true, errorCode: true, body: true, createdAt: true },
      });
      const arrived = messages.find((m) => m.direction === 'out' && m.status !== 'failed')?.createdAt ?? null;
      const theirs = messages.find((m) => m.direction === 'in');
      const refused = messages.filter((m) => m.direction === 'out' && m.status === 'failed' && (!arrived || m.createdAt > arrived));
      const linkLost = refused.some((m) => m.body?.startsWith('[link]'));
      const unanswered = Boolean(theirs) && (!arrived || theirs!.createdAt > arrived);
      if (!theirs || !(unanswered || linkLost) || refused.length >= MISSED_MESSAGES) continue;
      if (!linkLost && theirs.body && (onlyPolite(theirs.body) || leavesItThere(theirs.body))) continue;
      if (await this.talkedOnPhone(conversation, theirs.createdAt)) continue;
      const claimed = await this.prisma.salesBotChat.updateMany({
        where: { id: chat.id, status: 'active', dueAt: null },
        data: { dueAt: now, linkSentAt: linkLost ? null : undefined, linkKind: linkLost ? null : undefined, linksSent: linkLost ? 0 : undefined },
      });
      found += claimed.count;
    }
    return found;
  }

  /**
   * Owner, 29 Dec 2026: new people who wrote in the last day and still wait for us are answered too, newest first, five at
   * the same time ("why one by one?", 29 Dec) and at most 20 every 2 minutes. Only inside Meta's free 24 hours, day and night, and never where our staff wrote or called in the last day.
   */
  async answerWaiting(now: Date, most = WAITING_PER_SWEEP): Promise<number> {
    // Day and night (owner, 29 Dec 2026: "It should work 24/7"): they wrote to us, and their free 24 hours run out while they sleep.
    if ((await this.switches.value(SALES_BOT_SWITCH)) !== 'on' || !(await this.switches.isOn(SALES_BOT_WAITING_SWITCH))) return 0;
    const people = await this.prisma.salesBotChat.count({ where: { test: false } });
    if (people >= maxPeople(await this.switches.value(SALES_BOT_PEOPLE_SWITCH)) || !(await this.brain.mayAnswer())) return 0;
    const inTrouble = await this.prisma.salesBotChat.count({ where: { status: 'active', failures: { gt: 0 }, lastBotAt: null } });
    if (inTrouble >= TROUBLE) return 0;
    let done = 0;
    let busy: Promise<unknown>[] = [];
    const began = Date.now();
    const timeLeft = () => done < most && Date.now() - began <= WAITING_FOR_MS;
    // A message of the last minutes is the details bot's or our agent's to answer first.
    let before = new Date(now.getTime() - WAITING_FROM_MS);
    while (timeLeft()) {
      const rows = await this.prisma.whatsAppConversation.findMany({
        where: {
          status: 'open', subjectId: null, salesBotChat: null, waitingSince: { not: null },
          OR: [{ botStep: null }, { botStep: { notIn: NOT_OURS_TO_OPEN } }],
          lastInboundAt: { gte: new Date(now.getTime() - WAITING_WINDOW_MS), lte: before },
        },
        orderBy: [{ lastInboundAt: 'desc' }, { id: 'desc' }],
        take: WAITING_LOOK,
      });
      for (const conversation of rows) {
        if (!timeLeft()) break;
        const called = await this.prisma.callRecord.count({
          where: { direction: 'outbound', createdAt: { gte: new Date(now.getTime() - STAFF_TALK_MS) }, OR: [{ customerPhoneHash: phoneProofHash(conversation.phone) }, { relatedType: 'whatsapp_conversation', relatedId: conversation.id }] },
        });
        // Registered since they wrote (at the office, in the app, on a call): not a new person any more.
        if (called > 0 || (await this.leadCalls.personOnNumber(conversation.phone))) continue;
        const chat = await this.chatFor(conversation, now);
        // They wrote again while we worked through the list and were answered already.
        if (!chat || chat.lastBotAt || chat.dueAt) continue;
        done += 1;
        busy.push(this.answer(chat.id, now, 'waiting').catch((error) => this.logger.error(`Sales bot failed on waiting chat ${chat.id}: ${(error as Error).message}`)));
        if (busy.length >= WAITING_AT_ONCE) {
          await Promise.all(busy);
          busy = [];
        }
      }
      const last = rows.at(-1)?.lastInboundAt;
      if (rows.length < WAITING_LOOK || !last) break;
      before = new Date(last.getTime() - 1);
    }
    await Promise.all(busy);
    return done;
  }

  /**
   * People who paid before she began, wrote in the last day and still wait (owner, 31 Dec 2026: "answering their queries after the payment ...
   * it's not like it should stop anywhere"). Never where our staff wrote or called in the last day, and never for a plain thank-you.
   */
  private async answerCustomers(now: Date): Promise<number> {
    if ((await this.switches.value(SALES_BOT_SWITCH)) !== 'on' || !(await this.switches.isOn(SALES_BOT_WAITING_SWITCH)) || !(await this.brain.mayAnswer())) return 0;
    const rows = await this.prisma.whatsAppConversation.findMany({
      where: {
        status: 'open', subjectType: 'job_seeker', subjectId: { not: null }, salesBotChat: null, waitingSince: { not: null },
        lastInboundAt: { gte: new Date(now.getTime() - WAITING_WINDOW_MS), lte: new Date(now.getTime() - WAITING_FROM_MS) },
      },
      orderBy: [{ lastInboundAt: 'desc' }, { id: 'desc' }],
      take: WAITING_LOOK,
    });
    const paid = await this.paidSeekers(rows);
    let done = 0;
    for (const conversation of rows.filter((r) => paid.has(r.subjectId as string))) {
      if (done >= CUSTOMERS_PER_SWEEP) break;
      const last = await this.prisma.whatsAppMessage.findFirst({ where: { conversationId: conversation.id, direction: 'in' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { body: true } });
      if (!wantsUsAgain(last?.body ?? '', 'finished')) continue;
      const called = await this.prisma.callRecord.count({
        where: { direction: 'outbound', createdAt: { gte: new Date(now.getTime() - STAFF_TALK_MS) }, OR: [{ customerPhoneHash: phoneProofHash(conversation.phone) }, { relatedType: 'whatsapp_conversation', relatedId: conversation.id }] },
      });
      if (called > 0) continue;
      const chat = await this.chatFor(conversation, now, last!.body!);
      if (!chat || chat.lastBotAt || chat.dueAt) continue;
      done += 1;
      // Due now, like a message that just came: a failed try is taken up by the next run.
      await this.prisma.salesBotChat.update({ where: { id: chat.id }, data: { dueAt: now } });
      await this.answer(chat.id, now).catch((error) => this.logger.error(`Sales bot failed on a customer's chat ${chat.id}: ${(error as Error).message}`));
    }
    return done;
  }

  /**
   * Our staff wrote in the chat, the person answered or asked, and nobody of ours came back for half an hour (owner, 1 Jan 2027: a
   * business asked about police checks and waited two days). She answers and stays in the chat until staff write again. Never where money
   * back or anger is a person's to answer, where an agent talked with them on the phone since, or for a plain thank-you.
   */
  private async answerForStaff(now: Date): Promise<number> {
    if ((await this.switches.value(SALES_BOT_SWITCH)) !== 'on' || !(await this.switches.isOn(SALES_BOT_WAITING_SWITCH)) || !(await this.brain.mayAnswer())) return 0;
    const rows = await this.prisma.whatsAppConversation.findMany({
      where: {
        status: 'open', waitingSince: { lte: new Date(now.getTime() - STAFF_SILENT_MS) }, lastInboundAt: { gte: new Date(now.getTime() - WAITING_WINDOW_MS) },
        salesBotChat: { is: { status: { in: ['handed_over', 'finished'] }, OR: [{ handoverReason: null }, { handoverReason: { notIn: [...ONLY_A_PERSON] } }] } },
      },
      include: { salesBotChat: true },
      orderBy: [{ lastInboundAt: 'desc' }, { id: 'desc' }],
      take: WAITING_LOOK,
    });
    let done = 0;
    for (const { salesBotChat: chat, ...conversation } of rows) {
      if (done >= CUSTOMERS_PER_SWEEP) break;
      const last = await this.prisma.whatsAppMessage.findFirst({ where: { conversationId: conversation.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { direction: true, body: true, createdAt: true } });
      // Answered already: a chat the team keeps stays in their list after her answer.
      if (!chat || last?.direction !== 'in' || !last.body?.trim() || onlyPolite(last.body) || leavesItThere(last.body)) continue;
      const talked = await this.talkedOnPhone(conversation, last.createdAt);
      if (talked || (await this.blocked(conversation.phone))) continue;
      const claimed = await this.prisma.salesBotChat.updateMany({ where: { id: chat.id, status: chat.status }, data: { status: 'active', failures: 0, dueAt: now, followUps: 2, endedAt: chat.status === 'finished' || chat.handoverReason ? undefined : null } });
      if (!claimed.count) continue;
      done += 1;
      await this.answer(chat.id, now).catch((error) => this.logger.error(`Sales bot failed on a chat our staff left ${chat.id}: ${(error as Error).message}`));
    }
    return done;
  }

  /** Every message whose answer is due (a restart lost the timer, or the first try failed). */
  async runDue(now: Date, most = PEOPLE_PER_SWEEP): Promise<number> {
    // A first answer that was cut off (the server restarted, the database hiccuped) left nothing to try again: put it back.
    const at = this.clock.now();
    await this.prisma.salesBotChat.updateMany({
      where: {
        status: 'active', lastBotAt: null, dueAt: null, failures: { lt: TRIES }, createdAt: { lt: new Date(at.getTime() - WORKING_MS) },
        OR: [{ workingUntil: null }, { workingUntil: { lt: at } }],
        conversation: { lastInboundAt: { gte: new Date(at.getTime() - WAITING_WINDOW_MS) } },
      },
      data: { dueAt: now, failures: { increment: 1 } },
    });
    const due = await this.prisma.salesBotChat.findMany({ where: { status: 'active', dueAt: { lte: now } }, orderBy: { dueAt: 'asc' }, take: most, select: { id: true } });
    let answered = 0;
    for (let i = 0; i < due.length; i += 10) {
      const done = await Promise.all(due.slice(i, i + 10).map(({ id }) => this.answer(id, now).catch((error) => {
        this.logger.error(`Sales bot failed on chat ${id}: ${(error as Error).message}`);
        return false;
      })));
      answered += done.filter(Boolean).length;
    }
    return answered;
  }

  /**
   * One welcome once the bank confirmed the payment: their ID and what we look for (owner, 30 Dec 2026). Also when the team has the
   * chat already. Only for a payment of the last day (nobody old hears from us) and inside Meta's free 24 hours; the receipt goes anyway.
   */
  private async welcomePaid(now: Date): Promise<number> {
    const dayAgo = new Date(now.getTime() - DAY);
    const chats = await this.prisma.salesBotChat.findMany({
      where: {
        welcomedAt: null, linkSentAt: { not: null }, status: { in: ['active', 'finished', 'handed_over'] },
        conversation: { subjectType: 'job_seeker', subjectId: { not: null }, lastInboundAt: { gte: new Date(dayAgo.getTime() + WINDOW_MARGIN_MS) } },
      },
      include: { conversation: true },
      take: 200,
    });
    let sent = 0;
    for (const chat of chats) {
      if (await this.welcome(chat.conversation, chat, now, { gte: dayAgo })) sent += 1;
    }
    return sent;
  }

  /** The payment was confirmed a moment ago (bank, statement or the CEO's button): one message with the receipt in it. False: the plain receipt goes. */
  private async paidMessage(event: JobSeekerPaidMessageEvent): Promise<boolean> {
    const now = this.clock.now();
    if (!(await this.switches.isOn(SALES_BOT_SWITCH))) return false;
    const conversation = await this.prisma.whatsAppConversation.findFirst({
      where: { subjectType: 'job_seeker', subjectId: event.jobSeekerId, lastInboundAt: { gte: new Date(now.getTime() - DAY + WINDOW_MARGIN_MS) } },
      orderBy: { lastInboundAt: 'desc' },
    });
    if (!conversation) return false;
    const chat = await this.prisma.salesBotChat.findUnique({ where: { conversationId: conversation.id } });
    return this.welcome(conversation, chat, now, { not: null }, { receiptLink: event.receiptLink, amountRupees: Math.round(event.amountPaise / 100) });
  }

  private async welcome(conversation: WhatsAppConversation, chat: SalesBotChat | null, now: Date, paidAt: Prisma.DateTimeNullableFilter, receipt?: { receiptLink: string; amountRupees: number }): Promise<boolean> {
    const seeker = await this.prisma.jobSeeker.findFirst({
      where: { AND: [NOT_BANNED_SEEKER, { id: conversation.subjectId!, status: 'active', paymentReceivedAt: paidAt }] },
      select: { code: true, name: true, locality: true, minSalary: true, salaryPeriod: true, trades: { where: { isPrimary: true }, take: 1, select: { trade: true, yearsExperience: true } } },
    });
    if (!seeker) return false;
    // Marked first: a failed send is never repeated.
    if (chat) {
      const took = await this.prisma.salesBotChat.updateMany({ where: { id: chat.id, welcomedAt: null }, data: { welcomedAt: now } });
      if (!took.count) return false;
    }
    const theirs = await this.prisma.whatsAppMessage.findMany({ where: { conversationId: conversation.id, direction: 'in', body: { not: null } }, orderBy: { createdAt: 'desc' }, take: 20, select: { body: true } });
    const facts = {
      firstName: seeker.name.trim().split(/\s+/)[0],
      code: seeker.code,
      // Their own word for the work, when the record has only the general trade.
      work: (chat && readDetails(chat.details).work) || (seeker.trades[0]?.trade ?? ''),
      salaryRupees: seeker.minSalary ? Math.round(seeker.minSalary / 100) : undefined,
      salaryPeriod: seeker.salaryPeriod ?? undefined,
      area: seeker.locality ?? undefined,
      yearsExperience: seeker.trades[0]?.yearsExperience,
      ...receipt,
    };
    const language = recentLanguage(theirs.reverse().map((m) => m.body as string));
    const version = versionOf(chat?.id ?? conversation.id);
    // A link is never kept in the chat.
    const kept = welcomeText(receipt ? { ...facts, receiptLink: '[link]' } : facts, language, version);
    return this.say(conversation, welcomeText(facts, language, version), now, kept, chat?.status !== 'active' && conversation.waitingSince !== null);
  }

  private async finishPaid(now: Date): Promise<number> {
    const waiting = await this.prisma.salesBotChat.findMany({ where: { status: 'active', linkSentAt: { not: null }, dueAt: null, OR: [{ workingUntil: null }, { workingUntil: { lt: this.clock.now() } }] }, include: { conversation: true }, take: 500 });
    let paid = 0;
    for (const chat of waiting) {
      const subject = await this.subjectOf(chat.conversation);
      if (!subject?.paid) continue;
      await this.end(chat.id, 'finished', now);
      paid += 1;
    }
    return paid;
  }

  private async followUps(now: Date, most = FOLLOW_UPS_PER_SWEEP): Promise<number> {
    // Its own switch: these are free answers inside Meta's 24 hours, so they need not wait for all automatic messages to be on.
    if (inQuietHours(now) || !((await this.switches.isOn('auto_messages')) || (await this.switches.isOn(SALES_BOT_FOLLOW_UPS_SWITCH)))) return 0;
    if (most <= 0 || (await this.lastRefused(now, META_NO_REMINDERS_MS))) return 0;
    const ago = (ms: number) => new Date(now.getTime() - ms);
    const windowOpen = { gte: ago(DAY - WINDOW_MARGIN_MS) };
    const quiet = { status: 'active', dueAt: null, handoverReason: null } as const;
    const rows = await this.prisma.salesBotChat.findMany({
      where: {
        ...quiet,
        OR: [
          { followUps: 0, lastBotAt: { lte: ago(FIRST_FOLLOW_UP_MS) }, conversation: { status: 'open', lastInboundAt: windowOpen } },
          { followUps: 1, lastBotAt: { lte: ago(FIRST_FOLLOW_UP_MS) }, conversation: { status: 'open', lastInboundAt: { ...windowOpen, lte: ago(LAST_FOLLOW_UP_FROM_MS) } } },
        ],
      },
      orderBy: { lastBotAt: 'asc' },
      take: Math.min(FOLLOW_UPS_PER_SWEEP, most),
      select: { id: true, followUps: true, conversation: { select: { lastInboundAt: true } } },
    });
    let sent = 0;
    let busy: Promise<unknown>[] = [];
    const began = Date.now();
    for (const row of rows) {
      if (Date.now() - began > FOLLOW_UPS_FOR_MS) break;
      // Nothing for a day-old chat that missed its first one: only the last message goes.
      const late = now.getTime() - (row.conversation.lastInboundAt?.getTime() ?? 0) >= LAST_FOLLOW_UP_FROM_MS;
      // Counted first: a failed send is never tried again.
      const took = await this.prisma.salesBotChat.updateMany({ where: { id: row.id, followUps: row.followUps, ...quiet }, data: { followUps: late ? 2 : 1 } });
      if (!took.count) continue;
      busy.push(this.answer(row.id, now, late ? 'last' : 'first').then((went) => { if (went) sent += 1; }).catch(() => undefined));
      if (busy.length >= FOLLOW_UPS_AT_ONCE) {
        await Promise.all(busy);
        busy = [];
      }
    }
    await Promise.all(busy);
    return sent;
  }

  // ------------------------------------------------------------------ one answer

  /** Writes and sends one answer. False when there was nothing to do (already answered, somebody else has it, not the bot's any more). */
  async answer(chatId: string, now: Date, followUp?: keyof typeof FOLLOW_UP_NOTES): Promise<boolean> {
    // The lock is set and read by the clock of this moment: `now` is when the 2-minute job began, which can be minutes ago.
    const at = this.clock.now();
    const free = { OR: [{ workingUntil: null }, { workingUntil: { lt: at } }] };
    const claimed = await this.prisma.salesBotChat.updateMany({
      where: { id: chatId, status: 'active', ...free, ...(followUp === 'waiting' ? { dueAt: null, lastBotAt: null } : followUp ? { dueAt: null } : { dueAt: { lte: now } }) },
      data: { dueAt: null, workingUntil: new Date(at.getTime() + WORKING_MS) },
    });
    if (!claimed.count) return false;
    try {
      return await this.work(chatId, now, followUp);
    } finally {
      const after = await this.prisma.salesBotChat.update({ where: { id: chatId }, data: { workingUntil: null } });
      // Somebody wrote while we were writing: their message gets its own turn.
      if (after.status === 'active' && after.dueAt) this.runLater(chatId, WAIT_FOR_MORE_MS);
    }
  }

  private async work(chatId: string, now: Date, asked?: keyof typeof FOLLOW_UP_NOTES): Promise<boolean> {
    const chat = await this.prisma.salesBotChat.findUniqueOrThrow({ where: { id: chatId }, include: { conversation: true } });
    const { conversation } = chat;
    if (!(await this.stillOurs(chat, conversation, now))) return false;

    const rows = await this.prisma.whatsAppMessage.findMany({
      where: { conversationId: conversation.id, OR: [{ direction: 'in' }, { status: { not: 'failed' } }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: HISTORY,
      select: { id: true, direction: true, body: true, kind: true, mediaType: true, mediaId: true, createdAt: true, sentByStaffId: true },
    });
    rows.reverse();
    const turns: ChatTurn[] = rows.map((m) => ({ from: m.direction === 'in' ? 'person' : 'us', text: m.body?.trim() || mediaWords(m.mediaType) }));
    const lastOurs = rows.map((r) => r.direction).lastIndexOf('out');
    const newWords = turns.slice(lastOurs + 1).map((t) => t.text).join('\n');
    const language = recentLanguage(rows.filter((m) => m.direction === 'in' && m.body?.trim()).map((m) => m.body as string));
    // A first answer that is tried again (the AI company was down, a restart) is still a first answer to someone waiting.
    const followUp = asked ?? (!chat.lastBotAt && !newWords ? 'waiting' : undefined);
    // A follow-up may only say one line; the first answer to someone waiting is a normal turn with a note.
    const quietTurn = Boolean(followUp) && followUp !== 'waiting';

    // The details bot does not know "stop": someone who told it so is never written to again, not even with an okay.
    const lastTheirs = turns.filter((t) => t.from === 'person').at(-1)?.text ?? '';
    if (followUp === 'waiting' && saysStop(lastTheirs)) {
      await this.end(chat.id, 'stopped', now);
      return false;
    }
    const ourLast = lastOurs >= 0 ? turns[lastOurs].text : '';
    // "Not interested" for the first time is a question for a good salesperson, not the end (owner, 30 Dec 2026).
    const whyNot = !quietTurn && lastOurs >= 0 && saysNotInterested(newWords) && !turns.slice(0, lastOurs).some((t) => t.from === 'person' && saysNotInterested(t.text));
    if (!quietTurn && !whyNot && (saysStop(newWords, ourLast) || (Boolean(newWords) && saysStop(lastTheirs, ourLast)))) {
      await this.say(conversation, STOP_TEXT[language], now);
      await this.end(chat.id, 'stopped', now);
      return true;
    }

    const prices = await this.prices();
    const subject = await this.subjectOf(conversation);
    const paid = subject?.paid ?? false;
    const teamReason = (chat.handoverReason as HandoverReason | null) ?? null;
    /** The chat stands with our team after this answer, and keeps waiting for them. */
    const teams = paid || teamReason !== null;
    const rest = () => this.restAgain(chat.id, paid ? 'finished' : 'handed_over', now);
    if (teams && quietTurn) return false;
    if (paid && !newWords) {
      await this.end(chat.id, 'finished', now);
      return false;
    }
    // Paid a moment ago: the team hears once that this person is writing. She answers all the same (owner, 31 Dec 2026).
    if (paid && !chat.endedAt) await this.giveToTeam(conversation, null, 'Has paid and is writing in the chat', now);
    const theirPhotos = rows.slice(lastOurs + 1).filter((m) => m.direction === 'in' && m.mediaType === 'image');
    if (!quietTurn && !paid && theirPhotos.length) {
      const askedToPay = Boolean(chat.linkSentAt) && (chat.linkKind === 'payment' || chat.linkKind === 'hire_payment');
      const seen = await this.photos.readInChat(conversation, theirPhotos, chat.id, now, Boolean(chat.linkSentAt));
      // The bank line was in the books already: it is paid, the receipt has gone, and the sweep ends this chat.
      if (seen?.outcome === 'paid') return true;
      const alsoAsks = asksSomething(rows.slice(lastOurs + 1).map((m) => m.body ?? '').join(' '));
      if (seen?.outcome === 'payment' || (teamReason === 'says_paid' && (!seen || seen.outcome === 'unread'))) {
        const thanked = await this.thankForPhoto(conversation, theirPhotos[theirPhotos.length - 1].createdAt, now);
        if (thanked) await this.prisma.salesBotChat.update({ where: { id: chat.id }, data: { lastBotAt: now } });
        // "Paid" with the photo is answered now; a real question, or a second photo, gets an answer of its own.
        if (thanked && !alsoAsks) {
          if (teams) await rest();
          return true;
        }
      } else if (askedToPay && (!seen || seen.outcome === 'unread') && (!subject || subject.type === 'business' || subject.agreed || (await this.photos.askedToPay(subject.type, subject.id)))) {
        // Nobody has read it, and the payment page was open to them: it may be the payment, so the team looks at once. She thanks them and stays.
        return this.handOver(chat, conversation, 'says_paid', 'Sent a photo after the payment link: maybe the payment screenshot, maybe a problem on the page. Please look at it and check the money.', photoUnseenText(await this.firstNameOf(conversation), language), now);
      }
      // No payment: where they are stuck, or something else. She hears what is known of it and helps (30 Dec 2026).
      const words = photoWords(seen, Boolean(chat.linkSentAt), subject?.agreed ?? false);
      rows.forEach((m, i) => { if (i > lastOurs && m.direction === 'in' && m.mediaType === 'image') turns[i] = { ...turns[i], text: `${m.body?.trim() ? `${m.body.trim()} ` : ''}${words}` }; });
    }
    const cv = quietTurn || chat.linksSent > 0 || subject || chat.side === 'business' ? null : await this.readCv(chat.id, chat.lastBotAt ? rows.slice(lastOurs + 1) : rows);
    if (cv) rows.forEach((m, i) => { if (m.id === cv.messageId) turns[i] = { ...turns[i], text: '[sent their CV]' }; });
    const photoWaits = Boolean(subject) && (await this.photos.waitsForCheck(subject!.type, subject!.id));
    // Nothing to remind them of: it is our turn to check the money, or they said goodbye or a clear no.
    if (quietTurn && (photoWaits || leavesItThere(lastTheirs))) return false;
    // Owner, 1 Jan 2027: "you were quiet for a while" went an hour after our agent had talked with her on the phone. Whoever talked with
    // us after their last message was not quiet: the agent has it, and no reminder goes.
    const phoneTalk = await this.talkedOnPhone(conversation, new Date(now.getTime() - STAFF_TALK_MS));
    if (quietTurn && phoneTalk && conversation.lastInboundAt && phoneTalk > conversation.lastInboundAt) return false;
    // What they typed themselves always wins over their CV.
    const saved: SalesDetails = { ...(cv?.details ?? {}), ...(subject?.details ?? {}), ...readDetails(chat.details) };
    const side: BotSide = subject?.type ?? (cv && chat.side === 'unknown' ? 'job_seeker' : (chat.side as BotSide));
    const callBack = quietTurn ? null : await this.nextCallBack(now);
    const group = side === 'business' ? null : await this.groupOf(chat);

    // Told "free" before 31 Dec 2026, and no link with the payment yet: for this person the money talk starts anew, and an old free link counts for nothing.
    const oldFree = side !== 'business' && !paid && chat.askGroup === 'at_interview' && chat.linkKind !== 'payment';
    const lastFree = oldFree ? turns.map((t) => t.from === 'us' && saysFreeToday(t.text)).lastIndexOf(true) : -1;
    const newTerms = oldFree && termsWereTold(turns.slice(lastFree + 1).filter((t) => t.from === 'us').map((t) => t.text).join('\n'), this.termsOf(prices)) && turns.slice(lastFree + 1).some((t) => t.from === 'us' && WAS_FREE.test(t.text));

    const thought = await this.think({
      chatId: chat.id, turns, newWords, saved, side, group, subject, prices, followUp, now, toldFree: oldFree && !newTerms,
      termsTold: oldFree ? newTerms : Boolean(chat.termsToldAt), linkKind: oldFree ? null : (chat.linkKind as LinkKind | null) ?? null, linksSent: oldFree ? 0 : chat.linksSent, photoWaits, needsCare: chat.needsCare,
      teamReason, notFound: teamReason === 'says_paid' && subject ? await this.photos.notFound(subject.type, subject.id) : false, callBooked: chat.callBackAt ? callBackWords(chat.callBackAt, now) : null,
      whatsappName: conversation.profileName, adHeadline: conversation.adHeadline, whyNot, callBack, cv: cv?.words ?? null, phoneTalk, staffWrote: rows.some((m) => m.direction === 'out' && m.sentByStaffId !== null),
    });
    if (!thought.reply) {
      if (quietTurn) return false;
      if (thought.refused) return this.handOver(chat, conversation, 'unsure', 'The bot could not write a safe answer.', HANDOVER_TEXT[language], now);
      return this.noAnswer(chat, conversation, thought.why, language, now);
    }
    const { reply, details, as, underAge } = thought;
    const bigOrder = thought.bigOrder && teamReason !== 'big_order';

    // A newer message came while this was written: answer everything together instead (the next turn reads it all).
    const fresh = await this.prisma.salesBotChat.findUniqueOrThrow({ where: { id: chat.id }, select: { dueAt: true, status: true } });
    if (fresh.dueAt || fresh.status !== 'active' || !(await this.stillOurs(chat, conversation, now))) return false;

    await this.prisma.salesBotChat.update({
      where: { id: chat.id },
      data: {
        side: as,
        // The two halves of the ₹99 test are job seekers only.
        askGroup: as === 'business' ? null : undefined,
        details: details as Prisma.InputJsonValue,
        needsCare: reply.needsCare,
        failures: 0,
        termsToldAt: chat.termsToldAt ?? (thought.termsTold ? now : null),
      },
    });
    if (subject && Object.keys(thought.corrected).length) await this.correctRecord(conversation, subject.id, thought.corrected);
    await this.showToAgents(conversation.id, as, details, underAge, reply.action === 'handover' && reply.handoverReason === 'asked_for_person');

    if (underAge || reply.action === 'under_age') {
      await this.say(conversation, underAgeWords(reply, prices.adultMinimumAge), now);
      await this.end(chat.id, 'under_age', now);
      return true;
    }
    if (reply.action === 'stop') {
      await this.say(conversation, STOP_TEXT[language], now);
      await this.end(chat.id, 'stopped', now);
      return true;
    }
    // The team was told already, and has the chat: only her words go.
    const toldAlready = reply.action === 'handover' && teams && (paid ? chat.endedAt !== null && reply.handoverReason === 'says_paid' : reply.handoverReason === teamReason || reply.handoverReason === 'unsure');
    if ((reply.action === 'handover' && !toldAlready) || bigOrder) {
      const booked = !bigOrder && reply.handoverReason === 'asked_for_person' ? callBack : null;
      const said = reply.messages.join('\n');
      // The time is always told, in her words or in fixed ones, and it is the time the agent gets.
      const words = bigOrder ? HANDOVER_TEXT[language] : booked && !namesTheTime(said, booked) ? `${said}\n${CALL_BACK_TEXT[language](booked.words)}` : said;
      if (booked) await this.prisma.salesBotChat.update({ where: { id: chat.id }, data: { callBackAt: booked.start } });
      return this.handOver(chat, conversation, bigOrder ? 'big_order' : reply.handoverReason, booked ? `Call back ${booked.words}. ${reply.summary}` : reply.summary, words, now, booked);
    }
    if (reply.action === 'send_link') return this.sendLink(chat, conversation, as, group, details, reply, prices, language, now);

    // Every detail is there: their form is filled now, so "your profile is created" is true when they read it (owner, 30 Dec 2026).
    let words = reply.messages;
    if (as === 'job_seeker' && !subject && !quietTurn && !missingForLink(as, details).length) {
      const made = await this.makeProfile(conversation.id, details);
      if (!made && saysProfileMade(words.join('\n'))) words = [DETAILS_READY_TEXT[language]];
    }

    let went = 0;
    for (const message of words) {
      if (!(await this.say(conversation, message, now, undefined, teams))) break;
      went += 1;
    }
    // WhatsApp took nothing: the person must not be lost (a reminder is simply left out).
    if (!went) return quietTurn ? false : this.tryAgain(chat, conversation, 'WhatsApp did not take the bot\'s message.', now);
    await this.prisma.salesBotChat.update({ where: { id: chat.id }, data: { lastBotAt: now } });
    if (teams) await rest();
    return true;
  }

  // ------------------------------------------------------------------ thinking (nothing is saved or sent here)

  /** One safe answer for this moment of the talk, or none. The real chats and the owner's practice chat use the same one. */
  private async think(input: ThinkInput): Promise<Thought> {
    const { turns, newWords, saved, side, group, subject, prices, followUp, now, termsTold, linksSent } = input;
    const teamReason = input.teamReason ?? null;
    const paid = subject?.paid ?? false;
    const saysPaid = !paid && teamReason === 'says_paid';
    const language = recentLanguage(turns.filter((t) => t.from === 'person').map((t) => t.text));
    const ourLast = turns.filter((t) => t.from === 'us').at(-1)?.text ?? '';
    const allJobs = await this.openVacancies();
    const quietTurn = Boolean(followUp) && followUp !== 'waiting';
    const trades = await this.tradeNames();
    /** A yes of this turn, and one from before that still stands. */
    const saidYes = !quietTurn && ((asksToSendLink(ourLast) && saysYes(newWords)) || asksForLink(newWords));
    const agreed = !paid && !saysPaid && linksSent === 0 && side !== 'business' && !input.toldFree && agreedBefore(turns, saysFreeToday)
      && (termsTold || termsWereTold(turns.filter((t) => t.from === 'us').map((t) => t.text).join('\n'), this.termsOf(prices)));
    const sheetFor = async (details: SalesDetails, as: BotSide, note?: string) => {
      const vacancies = as === 'business' ? [] : allJobs.filter((v) => v.trade === exactTrade(details.work, trades));
      const person: PersonNow = {
        side: as,
        group,
        toldFree: input.toldFree ?? false,
        details,
        whatsappName: input.whatsappName,
        missing: subject ? [] : missingForLink(as, details),
        first: subject ? [] : neededFirst(as, details),
        saidYes: agreed || saidYes,
        vacancies,
        peopleForWork: as === 'business' && details.work ? await this.peopleFor(details.work) : null,
        moneyAsked: linksSent > 0 || termsTold,
        chargeMentioned: saysCharge(turns.filter((t) => t.from === 'us').map((t) => t.text).join('\n')),
        linkSent: input.linkKind ?? 'none',
        linkDone: input.linkKind === 'registration' ? subject?.agreed ?? false : input.linkKind === 'agreement' ? subject?.signed ?? false : false,
        permissionDone: subject?.type === 'job_seeker' && subject.agreed,
        photoWaits: input.photoWaits,
        saysPaid,
        notFound: input.notFound ?? false,
        teamHasIt: teamReason === 'asked_for_person' ? `they wait for a call back${input.callBooked ? ` ${input.callBooked}` : ''}` : teamReason === 'big_order' ? 'a big order, Agastya talks to them himself' : null,
        staffWrote: input.staffWrote ?? false,
        phoneTalk: input.phoneTalk ? formatDateTime12IST(input.phoneTalk) : null,
        paid,
        agreementSigned: subject?.signed ?? false,
        officeOpen: isOfficeOpen(now),
        today: formatDateTime12IST(now),
        fromAd: input.adHeadline,
        version: versionOf(input.chatId ?? turns[0]?.text ?? ''),
        callBack: input.callBack?.words ?? null,
        cv: input.cv ?? null,
      };
      return { jobs: as === 'business' ? '' : openJobsText(allJobs), text: note ? `${personSheet(prices, person)}\n\nNOTE FOR THIS TURN\n${note}` : personSheet(prices, person) };
    };

    const playbook = `${salesPlaybook(prices)}${await this.lessons.forScript()}`;
    const ask = async (details: SalesDetails, as: BotSide, careful: boolean, note?: string) => {
      const sheet = await sheetFor(details, as, note);
      const answer = await this.brain.ask({ chatId: input.chatId, playbook, jobs: sheet.jobs, sheet: sheet.text, turns, careful });
      return { answer };
    };
    // Terms with "free" in them are not the terms of the link that goes now.
    const saidBefore = input.toldFree ? '' : turns.filter((t) => t.from === 'us').map((t) => t.text).join('\n');
    /** They said yes to the link and nothing stands in the way: it goes, whatever the model writes (owner, 31 Dec 2026). */
    const yesNow = (details: SalesDetails, as: BotSide) => (saidYes || (agreed && !quietTurn)) && as !== 'unknown' && !paid && !saysPaid && !input.photoWaits && linksSent < MAX_LINKS
      && (subject ? true : !missingForLink(as, details).length && !isUnderAge(details, prices.adultMinimumAge, now))
      && (as === 'business' ? asksToSendLink(ourLast) : linksSent > 0 || termsTold || termsWereTold(saidBefore, this.termsOf(prices)));
    const theLink = (as: BotSide, details: SalesDetails): SalesReply => ({ messages: [LINK_COMING_TEXT[language]], side: as, action: 'send_link', handoverReason: 'unsure', needsCare: true, vacancyCode: '', details, summary: 'Said yes to the link.' });
    const problemOf = (reply: SalesReply, details: SalesDetails, as: BotSide): string | null => {
      const said = reply.messages.join('\n');
      const wrong = replyProblem(reply, {
        prices: this.amountsWeMaySay(prices, details),
        known: [...turns.map((t) => t.text), ...(as === 'business' ? [] : allJobs).map((v) => v.line), details.salaryRupees ?? ''].join('\n'),
        vacancyCodes: as === 'business' ? [] : allJobs.map((v) => v.code),
        paid,
        ownPhone: OFFICE_PHONE_TEXT,
      });
      if (wrong) return wrong;
      if (talksAboutThem(said)) return 'You wrote about them as "they", a note to yourself. Speak to them directly.';
      if (reply.action !== 'send_link' && linksSent === 0 && !paid && !teamReason && !LINK_TALK.test(newWords) && asksAboutLink(said)) return 'No link was sent to them yet: do not ask whether it opened. Go on with what is still needed.';
      if (as !== 'business' && !paid && group === 'at_registration' && saysFreeToday(reply.messages.join('\n'))) {
        return `Registering is NOT free for this person: ₹${rupeesOf(prices.firstPaymentPaise)} is paid now. Never say "free" or "nothing is paid now".`;
      }
      if (quietTurn) return reply.action === 'none' ? null : 'action must be "none" for this message.';
      if (reply.action === 'stop' && !asksToStop(newWords)) return 'They did not ask us to stop: a thank-you, a goodbye or a "no" closes nothing. Answer with one warm short line and set action to "none".';
      if (yesNow(details, as) && !['send_link', 'under_age', 'stop'].includes(reply.action)) return 'They said YES to the link, and everything needed is known. Set action to "send_link" now: answer what they asked in one line, then say that the link is coming. Ask nothing more and do not hand over.';
      const [firstNeeded, stillNeeded] = as === 'job_seeker' && !subject ? [neededFirst(as, details), missingForLink(as, details)] : [[], []];
      if (firstNeeded.length && asksToSendLink(said)) return `Do not offer the link yet. First ask only for: ${firstNeeded[0]}.`;
      if (stillNeeded.length && saysProfileMade(said)) return `Their profile is not created yet: ${stillNeeded.join(', ')} is still missing. Do not say it is created.`;
      if (input.whyNot && reply.action !== 'none') return 'They said "not interested" for the first time: do not end the talk. Ask ONE kind question about the reason, and set action to "none".';
      if (reply.action === 'handover' && !paid && reply.handoverReason === 'asked_for_person' && teamReason !== 'asked_for_person' && !callBackWasOffered(turns.filter((t) => t.from !== 'person').map((t) => t.text))) {
        return 'They asked for a call for the first time: do not pass them on yet. Say they can register right here in the chat with you, it is easy; if they still want to talk to someone you will arrange a call back, which can take some time because we are a bit busy with many calls. Use the words "call back". Ask which they want, and set action to "none".';
      }
      if (as !== 'business' && !paid) {
        // Nobody is turned away on a number that may be years of work, a joining date or a slip: the full date of birth comes first.
        if (reply.action === 'under_age' && !isUnderAge(details, prices.adultMinimumAge, now)) return `Do not refuse them yet: a number or date in the chat can be years of work, a joining date or a slip. Ask only for their full date of birth (day, month and year), and set action to "none".`;
        if (ageToConfirm(details, prices.adultMinimumAge) && /₹|\brs\b/i.test(reply.messages.join(' '))) return 'First be sure they are an adult: ask only for their full date of birth (day, month and year), no money talk, and set action to "none".';
      }
      if (reply.action !== 'send_link') return null;
      if (paid) return 'They have paid already: no link. Answer what they asked and set action to "none".';
      if (saysPaid) return 'They say they have paid: no link now. Say our team is checking it with the bank, and set action to "none".';
      if (input.photoWaits) return 'Their payment photo is being checked with our bank: no link now. Say we are checking it, and set action to "none".';
      const missing = subject ? [] : missingForLink(as, details);
      if (missing.length) return as === 'job_seeker' && !neededFirst(as, details).length
        ? `The link cannot go yet: their form still needs ${missing.join(', ')}. Ask for all of it in ONE friendly line (step 8) and set action to "none".`
        : `The link cannot go yet. Still needed: ${missing.join(', ')}. Ask for the first one and set action to "none".`;
      if (as !== 'business' && linksSent === 0 && !termsTold && !termsWereTold(saidBefore, this.termsOf(prices))) {
        return 'The link cannot go yet: the total, the first payment and the refund days were not told in an earlier message. Tell them now, ask if that is fine, and set action to "none".';
      }
      if (linksSent >= MAX_LINKS) return 'The link was sent several times already. Set action to "handover", reason "unsure".';
      return null;
    };

    const careful = !quietTurn && (input.needsCare || needsCarefulModel(newWords));
    /** Nothing was said yet of a link or a charge: the reminder goes back to our own last question. */
    const linkUnknown = quietTurn && linksSent === 0 && !termsTold && !TALKS_OF_LINK.test(turns.filter((t) => t.from === 'us').map((t) => t.text).join('\n'));
    const note = followUp === 'first' && linkUnknown ? QUIET_EARLY_NOTE : followUp === 'first' && termsTold && linksSent === 0 ? QUIET_AFTER_MONEY_NOTE : followUp ? FOLLOW_UP_NOTES[followUp] : input.whyNot ? WHY_NOT_NOTE : undefined;
    let tried = await ask(saved, side, careful, note);
    let reply = tried.answer.reply;
    let details = saved;
    let as = side;
    let corrected: ReturnType<typeof correctedDetails> = {};
    const take = (r: SalesReply) => {
      // Before the link goes, what they correct changes the record too; after it, the team does that.
      corrected = subject?.type === 'job_seeker' && !subject.paid && !teamReason && linksSent === 0 ? correctedDetails(subject.details, saved, r.details, newWords) : {};
      if (corrected.dateOfBirth && birthDateLooksWrong({ ...r.details, ...corrected }, prices.adultMinimumAge, now)) delete corrected.dateOfBirth;
      details = subject ? { ...r.details, ...subject.details, ...corrected } : { ...saved, ...r.details };
      as = subject?.type ?? (r.side === 'unknown' ? side : r.side);
      // "1.5 lac", "18.5 LPA": worked out here when the model did not.
      if (!subject && as !== 'business' && details.salaryRupees === undefined) {
        const lakhs = lakhsAMonth(newWords);
        if (lakhs) details = { ...details, salaryRupees: lakhs, salaryPeriod: 'monthly' };
      }
      // A date that cannot be a birthday is not kept: it is asked again.
      if (!subject && birthDateLooksWrong(details, prices.adultMinimumAge, now)) details = { ...details, dateOfBirth: undefined };
    };
    if (reply) {
      take(reply);
      const unsafe = problemOf(reply, details, as);
      const strangeLink = () => (linkUnknown && reply && TALKS_OF_LINK.test(reply.messages.join('\n')) ? 'They never heard of any link from you. Do not speak of a link: go back to your own last question.' : null);
      // Tiring, but not wrong: written again once, and the second draft goes as it is.
      const justComplete = as === 'job_seeker' && !subject && !termsTold && neededFirst(as, saved).length > 0 && !neededFirst(as, details).length;
      const tooSoon = moneyTooSoon(reply.messages, justComplete, newWords, this.termsOf(prices)) ? 'You just got their name, work and area: send only step 5 (how we help), with no price. The money comes after their answer.' : null;
      const sameWork = as === 'business' ? undefined : allJobs.find((v) => details.work && v.trade === exactTrade(details.work, trades));
      const hides = sameWork && saysNothingOpen(reply.messages.join('\n')) ? `This is open today for exactly this work: ${sameWork.line}. Do not say that nothing is open: tell them this job.` : null;
      const problem = unsafe ?? strangeLink() ?? (quietTurn || reply.action !== 'none' ? null : tooSoon ?? hides ?? tiringQuestion(reply.messages, subject ? [] : neededFirst(as, details)));
      if (problem) {
        const before = { reply, details, as };
        const again = await ask(details, as, true, `${note ? `${note}\n` : ''}Your last draft could not be sent: ${problem} Write it again.`);
        reply = again.answer.reply;
        tried = again;
        if (!reply && !unsafe) ({ reply, details, as } = before);
        else if (reply) {
          take(reply);
          const still = problemOf(reply, details, as);
          if (still && !unsafe) ({ reply, details, as } = before);
          else if (still) {
            this.logger.warn(`Sales bot draft refused twice${input.chatId ? ` on chat ${input.chatId}` : ''}`);
            // A yes never ends in "our team will take this": the link goes, or the one missing detail is asked for.
            const missing = as === 'job_seeker' && !subject && (reply.action === 'send_link' || saysProfileMade(reply.messages.join('\n')) || asksToSendLink(reply.messages.join('\n'))) ? missingForLink(as, details) : [];
            const first = missing.length > 0;
            if (yesNow(details, as)) reply = theLink(as, details);
            else if (!first && reply.action === 'stop' && !asksToStop(newWords)) reply = { ...reply, action: 'none', messages: [BYE_TEXT[language]] };
            else if (!first) return { reply: null, refused: true, why: 'failed' };
            else reply = { ...reply, action: 'none', vacancyCode: '', messages: [formDetailsText(neededFirst(as, details).length ? missing.slice(0, 1) : missing, language)] };
          }
        }
      }
    }
    // A reminder of something they never heard is worse than none.
    if (reply && linkUnknown && TALKS_OF_LINK.test(reply.messages.join('\n'))) return { reply: null, refused: false, why: 'failed' };
    // The AI company did not answer, and all they said was yes: the link needs no words of hers.
    if (!reply && yesNow(saved, side)) reply = theLink(side, details);
    if (!reply) return { reply: null, refused: false, why: tried.answer.reply ? 'failed' : tried.answer.why };
    return {
      reply, details, as,
      underAge: as !== 'business' && isUnderAge(details, prices.adultMinimumAge, now),
      termsTold: termsTold || (as !== 'business' && termsWereTold([saidBefore, ...reply.messages].join('\n'), this.termsOf(prices))),
      bigOrder: as === 'business' && (details.headcount ?? 0) >= BIG_ORDER && reply.action !== 'handover',
      corrected,
    };
  }

  /**
   * The owner's practice chat (28 Dec 2026): he types as a customer and the real brain answers. Nothing goes to WhatsApp, nobody
   * is registered, no link is made and no chat is kept: the page holds the talk and sends it along. Only the cost is written down.
   */
  async practice(body: unknown) {
    const talk = readPractice(body);
    if (!this.brain.hasKey) return { ...talk.state, messages: [], note: 'no_key' as const };
    const now = this.clock.now();
    const lastOurs = talk.turns.map((t) => t.from).lastIndexOf('us');
    const newWords = talk.turns.slice(lastOurs + 1).map((t) => t.text).join('\n');
    const language = recentLanguage(talk.turns.filter((t) => t.from === 'person').map((t) => t.text));
    const whyNot = lastOurs >= 0 && saysNotInterested(newWords) && !talk.turns.slice(0, lastOurs).some((t) => t.from === 'person' && saysNotInterested(t.text));
    if (!whyNot && saysStop(newWords, lastOurs >= 0 ? talk.turns[lastOurs].text : '')) return { ...talk.state, messages: [STOP_TEXT[language]], note: 'stopped' as const };
    const prices = await this.prices();
    const { state } = talk;
    const thought = await this.think({
      chatId: null, turns: talk.turns.slice(-HISTORY), newWords, saved: state.details, side: state.side, group: state.side === 'business' ? null : state.group, subject: null, prices, now,
      termsTold: state.termsTold, linkKind: state.linkKind, linksSent: state.linksSent, photoWaits: false, needsCare: state.needsCare, whatsappName: null, adHeadline: null,
      whyNot, callBack: callBackSlots(now, 1)[0] ?? null,
    });
    if (!thought.reply) {
      const note = thought.refused ? 'refused' as const : thought.why;
      return { ...state, messages: thought.refused ? [HANDOVER_TEXT[language]] : [], note };
    }
    const { reply, details, as, bigOrder } = thought;
    const next = { ...state, details, side: as, termsTold: thought.termsTold, needsCare: reply.needsCare };
    if (thought.underAge || reply.action === 'under_age') return { ...next, messages: [underAgeWords(reply, prices.adultMinimumAge)], note: 'under_age' as const };
    if (reply.action === 'stop') return { ...next, messages: [STOP_TEXT[language]], note: 'stopped' as const };
    if (bigOrder) return { ...next, messages: [HANDOVER_TEXT[language]], note: 'to_team' as const };
    if (reply.action === 'handover') return { ...next, messages: reply.messages, note: 'to_team' as const };
    if (reply.action === 'send_link') {
      const kind: LinkKind = as === 'business' ? 'agreement' : 'payment';
      return { ...next, linkKind: kind, linksSent: state.linksSent + 1, messages: [...reply.messages, linkMessage(kind, '[the link comes here]', prices, language)], note: 'link' as const };
    }
    return { ...next, messages: reply.messages, note: null };
  }

  /** The next hour with room for one more call back. */
  private async nextCallBack(now: Date): Promise<CallBackSlot | null> {
    const slots = callBackSlots(now, 30);
    const full = await this.prisma.salesBotChat.groupBy({ by: ['callBackAt'], where: { callBackAt: { in: slots.map((s) => s.start) } }, _count: { _all: true } });
    const taken = new Map(full.map((f) => [f.callBackAt?.getTime(), f._count._all]));
    return slots.find((s) => (taken.get(s.start.getTime()) ?? 0) < CALL_BACKS_PER_HOUR) ?? null;
  }

  /** The newest file of this turn, when it is their CV. A failure leaves everything as before: she asks them to type. */
  private async readCv(chatId: string, rows: { id: string; direction: string; mediaType: string | null; mediaId: string | null }[]) {
    const file = rows.filter((m) => m.direction === 'in' && m.mediaId && (m.mediaType === 'document' || m.mediaType === 'image')).at(-1);
    if (!file || !this.provider.downloadMedia || !(await this.switches.isOn(SALES_BOT_CV_SWITCH))) return null;
    try {
      const media = await this.provider.downloadMedia(file.mediaId!);
      const cv = media ? await this.brain.readCv(chatId, media) : null;
      return cv ? { ...cv, messageId: file.id } : null;
    } catch (error) {
      this.logger.warn(`A file in chat ${chatId} was not read: ${(error as Error).name}`);
      return null;
    }
  }

  /** The chat stays the bot's: switch on, no message from staff since it began, not blocked, Meta's 24 hours open. */
  /** The last phone call that was picked up, theirs or ours, since then. */
  private async talkedOnPhone(conversation: WhatsAppConversation, since: Date): Promise<Date | null> {
    const call = await this.prisma.callRecord.findFirst({
      where: {
        answered: true, createdAt: { gte: since },
        OR: [
          { customerPhoneHash: phoneProofHash(conversation.phone) },
          { relatedType: 'whatsapp_conversation', relatedId: conversation.id },
          ...(conversation.subjectId ? [{ subjectId: conversation.subjectId }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return call?.createdAt ?? null;
  }

  private async stillOurs(chat: SalesBotChat, conversation: WhatsAppConversation, now: Date): Promise<boolean> {
    const mode = await this.switches.value(SALES_BOT_SWITCH);
    if (mode !== 'on' && !(mode === 'test' && isTestPhone(conversation.phone))) return false;
    const staff = await this.prisma.whatsAppMessage.findFirst({
      where: { conversationId: conversation.id, direction: 'out', sentByStaffId: { not: null }, createdAt: { gte: chat.createdAt } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    // Whoever of ours wrote last has the chat; but not when they then left the person waiting (owner, 1 Jan 2027: "why did it not reply?").
    if (staff && !(chat.lastBotAt && chat.lastBotAt > staff.createdAt) && !leftWaiting(conversation, now)) {
      await this.end(chat.id, 'handed_over', now);
      return false;
    }
    if (await this.blocked(conversation.phone)) {
      await this.end(chat.id, 'stopped', now);
      return false;
    }
    return conversation.lastInboundAt !== null && now.getTime() - conversation.lastInboundAt.getTime() < DAY - WINDOW_MARGIN_MS;
  }

  /** The AI company did not answer: tried again for half an hour, then the team. At the money limit: the team at once. */
  private async noAnswer(chat: SalesBotChat, conversation: WhatsAppConversation, why: 'limit' | 'no_key' | 'failed', language: 'kn' | 'hi' | 'en', now: Date): Promise<boolean> {
    if (why === 'failed') return this.tryAgain(chat, conversation, 'The sales bot could not answer.', now);
    if (!chat.lastBotAt) return this.giveUpQuietly(chat, conversation, 'The sales bot is not working now.', now);
    return this.handOver(chat, conversation, 'unsure', why === 'limit' ? 'The sales bot reached its money limit.' : 'The sales bot could not answer.', HANDOVER_TEXT[language], now);
  }

  /** After 2, 4, 8 and 16 minutes. Then the team has it, and the person gets no empty "our team will take this" in the middle of an outage. */
  private async tryAgain(chat: SalesBotChat, conversation: WhatsAppConversation, summary: string, now: Date): Promise<boolean> {
    if (chat.failures >= TRIES) return this.giveUpQuietly(chat, conversation, summary, now);
    await this.prisma.salesBotChat.updateMany({ where: { id: chat.id, dueAt: null }, data: { failures: { increment: 1 }, dueAt: new Date(now.getTime() + 2 ** (chat.failures + 1) * 60_000) } });
    return false;
  }

  private async giveUpQuietly(chat: SalesBotChat, conversation: WhatsAppConversation, summary: string, now: Date): Promise<boolean> {
    const reason = (chat.handoverReason as HandoverReason | null) ?? 'unsure';
    await this.end(chat.id, 'handed_over', now, reason);
    await this.giveToTeam(conversation, reason, summary, now);
    return false;
  }

  // ------------------------------------------------------------------ the link

  private async sendLink(chat: SalesBotChat, conversation: WhatsAppConversation, side: BotSide, group: AskGroup | null, details: SalesDetails, reply: SalesReply, prices: SalesPrices, language: 'kn' | 'hi' | 'en', now: Date): Promise<boolean> {
    let made: { kind: LinkKind; link: string };
    try {
      made = await this.makeLink(conversation.id, side, group, details);
    } catch (error) {
      this.logger.warn(`Sales bot link not made on chat ${chat.id}: ${(error as Error).message}`);
      return this.handOver(chat, conversation, 'unsure', 'Said yes to the link, but it could not be made. Please send it by hand.', HANDOVER_TEXT[language], now);
    }
    for (const message of reply.messages) if (!(await this.say(conversation, message, now))) return false;
    // The link opens the person's own page: it is never kept in the chat we store.
    if (!(await this.say(conversation, linkMessage(made.kind, made.link, prices, language), now, linkMessage(made.kind, '[link]', prices, language)))) return false;
    await this.prisma.salesBotChat.update({ where: { id: chat.id }, data: { lastBotAt: now, linkKind: made.kind, linkSentAt: now, linksSent: { increment: 1 } } });
    if (chat.handoverReason) await this.restAgain(chat.id, 'handed_over', now);
    await this.audit.log({ actorId: 'system', action: 'sales_bot.link_sent', entityType: 'whatsapp_conversation', entityCode: conversation.id, after: { kind: made.kind, group } });
    return true;
  }

  private async makeLink(conversationId: string, side: BotSide, group: AskGroup | null, details: SalesDetails): Promise<{ kind: LinkKind; link: string }> {
    const conversation = await this.prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: conversationId } });
    const agent = await this.agentOf(conversation);
    if (!agent) throw new Error('no call agent has this chat yet');
    const actor = { id: agent.id, role: 'call_agent' };
    const subject = await this.subjectOf(conversation);
    if (side === 'business') {
      const id = subject?.id ?? (await this.registerBusiness(conversation, details, agent.id));
      if (subject?.signed) return { kind: 'hire_payment', link: (await this.firstHire.copyPaymentLink(id, actor)).link };
      return { kind: 'agreement', link: (await this.consentLinks.copyableAgreementLink(id, actor)).link };
    }
    const id = subject?.id ?? (await this.registerJobSeeker(conversation, details, agent.id));
    // Always the link with the first payment: there is no free link (owner, 31 Dec 2026).
    const { link } = await this.consentLinks.copyableLink(id, 'first_payment', actor);
    return { kind: 'payment', link };
  }

  /** The profile as soon as every detail is known. When it cannot be made now, the link step tries again. */
  private async makeProfile(conversationId: string, details: SalesDetails): Promise<boolean> {
    try {
      const conversation = await this.prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: conversationId } });
      if (conversation.subjectId) return true;
      const agent = await this.agentOf(conversation);
      if (!agent) return false;
      await this.registerJobSeeker(conversation, details, agent.id);
      return true;
    } catch (error) {
      this.logger.warn(`Sales bot profile not made on conversation ${conversationId}: ${(error as Error).message}`);
      return false;
    }
  }

  private async correctRecord(conversation: WhatsAppConversation, jobSeekerId: string, d: ReturnType<typeof correctedDetails>): Promise<void> {
    const agent = await this.agentOf(conversation);
    if (!agent) return;
    const salary = d.salaryRupees ? d.salaryRupees * 100 : undefined;
    try {
      await this.jobSeekers.update(jobSeekerId, {
        name: d.name, locality: d.area, dateOfBirth: d.dateOfBirth, minSalary: salary, maxSalary: salary, reason: 'Corrected by the person in the WhatsApp chat',
      }, agent.id);
    } catch (error) {
      this.logger.warn(`A corrected detail was not saved on conversation ${conversation.id}: ${(error as Error).name}`);
    }
  }

  /** The call agent who has the chat: a registration is theirs. */
  private async agentOf(conversation: WhatsAppConversation): Promise<{ id: string } | null> {
    return conversation.assignedStaffId
      ? this.prisma.staff.findFirst({ where: { id: conversation.assignedStaffId, status: 'active', role: 'call_agent' }, select: { id: true } })
      : null;
  }

  /** Saved like an agent's own registration, with only what the person said. Their WhatsApp message proves the number. */
  private async registerJobSeeker(conversation: WhatsAppConversation, d: SalesDetails, agentId: string): Promise<string> {
    const trades = await this.tradeNames();
    const salary = (d.salaryRupees ?? 0) * 100;
    const form: Partial<CreateJobSeekerDto> = {
      name: d.name,
      phone: conversation.phone,
      proofMethod: 'whatsapp_inbound',
      dateOfBirth: d.dateOfBirth,
      heardFrom: conversation.adSourceId ? 'ad' : 'whatsapp',
      locality: d.area,
      trades: [{ trade: tradeOf(d.work ?? '', trades), yearsExperience: d.yearsExperience ?? 0 }],
      minSalary: salary,
      maxSalary: salary,
      salaryPeriod: d.salaryPeriod ?? 'monthly',
      ...(d.shift ? { shiftPreference: d.shift } : {}),
    };
    const { id } = await this.jobSeekers.create(form as CreateJobSeekerDto, agentId);
    await this.tie(conversation.id, 'job_seeker', id);
    return id;
  }

  /**
   * The chat belongs to the new record at once. (With the number check off nothing else ties them until a person opens the chat:
   * on 30 Dec 2026 half of the people with a link were not tied, so she could not see that they had opened it or paid.)
   */
  private async tie(conversationId: string, subjectType: 'job_seeker' | 'business', subjectId: string): Promise<void> {
    await this.prisma.whatsAppConversation.updateMany({ where: { id: conversationId, subjectId: null }, data: { subjectType, subjectId } });
  }

  /** People who got a link before that was done: tied to the record with the same number. */
  private async tieOld(): Promise<void> {
    const loose = await this.prisma.salesBotChat.findMany({ where: { linkSentAt: { not: null }, conversation: { subjectId: null } }, take: 200, select: { side: true, conversation: { select: { id: true, phone: true } } } });
    for (const { side, conversation } of loose) {
      const where = { phone: conversation.phone };
      const record = side === 'business'
        ? await this.prisma.business.findFirst({ where, select: { id: true }, orderBy: { createdAt: 'desc' } })
        : await this.prisma.jobSeeker.findFirst({ where, select: { id: true } });
      if (record) await this.tie(conversation.id, side === 'business' ? 'business' : 'job_seeker', record.id);
    }
  }

  private async registerBusiness(conversation: WhatsAppConversation, d: SalesDetails, agentId: string): Promise<string> {
    const form: CreateBusinessDto = {
      name: d.businessName ?? '',
      phone: conversation.phone,
      proofMethod: 'whatsapp_inbound',
      contactPersonName: d.name,
      contactPersonRole: d.contactRole,
      locality: d.area,
      heardFrom: conversation.adSourceId ? 'ad' : 'whatsapp',
      staffNeeded: [tradeOf(d.work ?? '', await this.tradeNames())],
    };
    const { id } = await this.businesses.create(form, agentId);
    await this.tie(conversation.id, 'business', id);
    return id;
  }

  // ------------------------------------------------------------------ handing over and ending

  private async handOver(chat: SalesBotChat, conversation: WhatsAppConversation, reason: HandoverReason, summary: string, words: string, now: Date, callBack: CallBackSlot | null = null): Promise<boolean> {
    await this.say(conversation, words, now);
    await this.prisma.salesBotChat.update({ where: { id: chat.id }, data: { lastBotAt: now, handoverReason: reason } });
    // Something they wrote in these seconds is answered first, then the chat rests with the team.
    const rests = await this.prisma.salesBotChat.updateMany({ where: { id: chat.id, status: 'active', ...(TEAM_TOO.includes(reason) ? { dueAt: null } : {}) }, data: { status: 'handed_over', endedAt: now, dueAt: null } });
    if (!rests.count) await this.prisma.salesBotChat.updateMany({ where: { id: chat.id, status: 'active' }, data: { endedAt: now } });
    await this.giveToTeam(conversation, reason, summary, now, callBack);
    return true;
  }

  private async end(chatId: string, status: EndStatus, now: Date, reason: HandoverReason | null = null) {
    await this.prisma.salesBotChat.update({ where: { id: chatId }, data: { status, endedAt: now, dueAt: null, handoverReason: reason } });
  }

  /** The chat stands as waiting for the agent again, with a bell; a big order also rings the CEO. */
  private async giveToTeam(conversation: WhatsAppConversation, reason: HandoverReason | null, summary: string, now: Date, callBack: CallBackSlot | null = null) {
    const latest = await this.prisma.whatsAppConversation.update({
      where: { id: conversation.id },
      data: {
        waitingSince: now, waitCountedAt: now, waitingWorkSeconds: 0, ownerWaitSeconds: 0, ownerWaitCountedAt: null, teamLeadAlertedAt: null, managerAlertedAt: null,
        urgentAt: reason === 'asked_for_person' || reason === 'angry_or_unsafe' ? now : undefined,
      },
    });
    const owners = reason === 'big_order' ? await this.prisma.staff.findMany({ where: { role: 'ceo', status: 'active' }, select: { id: true } }) : [];
    const to = new Set([...(latest.assignedStaffId ? [latest.assignedStaffId] : []), ...owners.map((o) => o.id)]);
    for (const recipientStaffId of to) {
      await this.notifications.open({
        recipientStaffId,
        kind: 'whatsapp_waiting',
        title: `Sales bot: ${conversation.profileName ?? 'someone'} ${callBack ? `call back ${callBack.words}` : reason ? REASON_WORDS[reason] : 'has paid and is writing'}`,
        body: summary.slice(0, 300) || null,
        subjectType: 'whatsapp_conversation',
        subjectId: conversation.id,
      }, now);
    }
  }

  /** What the bot learned, where agents already look ("Details from the bot"). */
  private async showToAgents(conversationId: string, side: BotSide, d: SalesDetails, underAge: boolean, wantsCall: boolean) {
    const answers = {
      v: 2,
      ...(side === 'unknown' ? {} : { kind: side === 'business' ? 'staff' : 'job' }),
      ...(d.name ? { name: d.name } : {}),
      ...(d.work && side !== 'business' ? { work: d.work } : {}),
      ...(d.businessName ? { businessName: d.businessName } : {}),
      ...(side === 'business' && d.work ? { staffNeeded: `${d.headcount ?? ''} ${d.work}`.trim() } : {}),
      ...(d.area ? (side === 'business' ? { area: d.area } : { stayArea: d.area }) : {}),
      ...(d.age ? { age: d.age } : {}),
      ...(underAge ? { ended: 'under_age' } : wantsCall ? { ended: 'call_me' } : {}),
    };
    await this.prisma.whatsAppConversation.update({ where: { id: conversationId }, data: { botAnswers: answers as Prisma.InputJsonValue } });
  }

  // ------------------------------------------------------------------ sending

  /** Sends one free message and saves it as the bot's. `kept` is what the chat shows when it differs (a link is never stored). `stillWaiting`: a staff member has the chat and still has to answer it. */
  private async say(conversation: Pick<WhatsAppConversation, 'id' | 'phone'>, body: string, now: Date, kept: string = body, stillWaiting = false): Promise<boolean> {
    const send = this.provider.sendTextMessage?.bind(this.provider);
    if (!send || !body) return false;
    const result = await runWithOutboxSubject({ subjectType: 'whatsapp_conversation', subjectId: conversation.id }, () => send(conversation.phone, body));
    const sent = result.status === 'sent';
    const answered = sent && !stillWaiting;
    // Real time, so two messages of one answer keep their order.
    const at = new Date(Math.max(now.getTime(), (await this.lastAt(conversation.id)) + 1));
    await this.prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: 'out',
        kind: BOT_MESSAGE_KIND,
        body: kept,
        templateName: SALES_BOT_MESSAGE,
        providerMessageId: sent && result.messageId ? result.messageId : null,
        status: result.status,
        errorCode: result.status === 'failed' ? result.errorCode ?? null : null,
        createdAt: at,
      },
    });
    await this.prisma.whatsAppConversation.update({
      where: { id: conversation.id },
      data: {
        lastMessageAt: at,
        lastMessagePreview: previewOf(kept),
        // Answered: the chat does not stand in the team's waiting list while the bot is talking.
        lastOutboundAt: sent ? now : undefined,
        waitingSince: answered ? null : undefined,
        waitCountedAt: answered ? null : undefined,
        waitingWorkSeconds: answered ? 0 : undefined,
        teamLeadAlertedAt: answered ? null : undefined,
        managerAlertedAt: answered ? null : undefined,
        unreadCount: answered ? 0 : undefined,
      },
    });
    return sent;
  }

  private async lastAt(conversationId: string): Promise<number> {
    return (await this.prisma.whatsAppMessage.aggregate({ where: { conversationId }, _max: { createdAt: true } }))._max.createdAt?.getTime() ?? 0;
  }

  /**
   * The one fixed answer to a payment photo (owner, 29 Dec 2026), also in a chat a staff member has: only inside Meta's 24 hours,
   * once a day for one person, and not when a staff member wrote after the photo. True when it went.
   */
  private async thankForPhoto(conversation: WhatsAppConversation, photoAt: Date, now: Date): Promise<boolean> {
    if (!conversation.lastInboundAt || now.getTime() - conversation.lastInboundAt.getTime() >= DAY - WINDOW_MARGIN_MS) return false;
    const rows = await this.prisma.whatsAppMessage.findMany({
      where: { conversationId: conversation.id, OR: [{ direction: 'in' }, { status: { not: 'failed' } }], createdAt: { gte: new Date(Math.min(photoAt.getTime(), now.getTime() - DAY)) } },
      orderBy: { createdAt: 'asc' },
      select: { direction: true, body: true, sentByStaffId: true, templateName: true, createdAt: true },
    });
    if (rows.some((m) => m.direction === 'out' && m.sentByStaffId && m.createdAt > photoAt)) return false;
    if (rows.some((m) => m.templateName === SALES_BOT_MESSAGE && now.getTime() - m.createdAt.getTime() < DAY && isPhotoGotText(m.body))) return false;
    if (await this.blocked(conversation.phone)) return false;
    const theirs = await this.prisma.whatsAppMessage.findMany({ where: { conversationId: conversation.id, direction: 'in', body: { not: null } }, orderBy: { createdAt: 'desc' }, take: HISTORY, select: { body: true } });
    const language = recentLanguage(theirs.reverse().map((m) => m.body as string));
    const mine = await this.prisma.salesBotChat.count({ where: { conversationId: conversation.id, status: 'active' } });
    return this.say(conversation, photoGotText(await this.firstNameOf(conversation), language), now, undefined, mine === 0);
  }

  private async firstNameOf(conversation: WhatsAppConversation): Promise<string | null> {
    const where = { where: { id: conversation.subjectId ?? '' } };
    const name = conversation.subjectType === 'business'
      ? (await this.prisma.business.findUnique({ ...where, select: { ownerName: true } }))?.ownerName
      : (await this.prisma.jobSeeker.findUnique({ ...where, select: { name: true } }))?.name;
    return name?.trim().split(/\s+/)[0] || null;
  }

  // ------------------------------------------------------------------ what is true

  private async prices(): Promise<SalesPrices> {
    return this.pricing.current();
  }

  private termsOf(p: SalesPrices) {
    return { totalRupees: rupeesOf(p.activationFeePaise), firstRupees: rupeesOf(p.firstPaymentPaise), refundDays: p.jobSeekerGuaranteeDays };
  }

  /** Our prices, and for a business the percentage worked out on the salary it gives. */
  private amountsWeMaySay(p: SalesPrices, d: SalesDetails): number[] {
    const hire = rupeesOf(p.firstHireFeePaise);
    const share = d.salaryRupees && d.salaryPeriod !== 'daily' ? Math.round((d.salaryRupees * p.placementFeePercent) / 100) : null;
    return [
      rupeesOf(p.activationFeePaise), rupeesOf(p.firstPaymentPaise), rupeesOf(p.activationFeePaise - p.firstPaymentPaise), hire,
      ...(share ? [share, Math.max(0, share - hire)] : []),
    ];
  }

  /** Everybody pays the first part at registration. The mark on an old chat stays: it says that this person was told "free" once. */
  private async groupOf(chat: SalesBotChat): Promise<AskGroup> {
    if (!chat.askGroup) await this.prisma.salesBotChat.update({ where: { id: chat.id }, data: { askGroup: 'at_registration' } });
    return 'at_registration';
  }

  private async subjectOf(conversation: WhatsAppConversation): Promise<Subject | null> {
    if (!conversation.subjectId) return null;
    if (conversation.subjectType === 'job_seeker') {
      const s = await this.prisma.jobSeeker.findUnique({
        where: { id: conversation.subjectId },
        select: { id: true, name: true, locality: true, minSalary: true, salaryPeriod: true, dateOfBirth: true, paymentReceivedAt: true, trades: { where: { isPrimary: true }, take: 1, select: { trade: true, yearsExperience: true } } },
      });
      if (!s) return null;
      const details = readDetails({
        name: s.name, work: s.trades[0]?.trade, yearsExperience: s.trades[0]?.yearsExperience, area: s.locality, salaryPeriod: s.salaryPeriod,
        salaryRupees: s.minSalary ? Math.round(s.minSalary / 100) : undefined, dateOfBirth: s.dateOfBirth?.toISOString().slice(0, 10),
      });
      const given = await this.prisma.consent.findMany({ where: { subjectType: 'job_seeker', subjectId: s.id, granted: true, withdrawnAt: null }, select: { purpose: true } });
      const agreed = JOB_SEEKER_REQUIRED_CONSENT_PURPOSES.every((purpose) => given.some((c) => c.purpose === purpose));
      return { type: 'job_seeker', id: s.id, paid: Boolean(s.paymentReceivedAt), signed: false, agreed, details };
    }
    if (conversation.subjectType === 'business') {
      const b = await this.prisma.business.findUnique({ where: { id: conversation.subjectId }, select: { id: true, name: true, locality: true, firstHirePaidAt: true, _count: { select: { agreements: true } } } });
      if (!b) return null;
      return { type: 'business', id: b.id, paid: Boolean(b.firstHirePaidAt), signed: b._count.agreements > 0, agreed: false, details: readDetails({ businessName: b.name, area: b.locality }) };
    }
    return null;
  }

  private async tradeNames(): Promise<string[]> {
    return (await this.prisma.trade.findMany({ where: { active: true }, select: { name: true } })).map((t) => t.name);
  }

  /** Every real open job, oldest first so the text stays the same between two people. Never the business's name, address or phone. */
  private async openVacancies(): Promise<(OpenVacancy & { trade: string })[]> {
    const trades = await this.tradeNames();
    const rows = await this.prisma.vacancy.findMany({
      where: { status: 'open', business: { anonymisedAt: null } },
      orderBy: { createdAt: 'desc' },
      take: MAX_JOBS,
      select: { code: true, city: true, tradeSkill: true, roleTitle: true, headcount: true, experienceRequiredYears: true, locality: true, salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true, shift: true, workingHours: true, weeklyOff: true, extras: true },
    });
    const rupees = (paise: number) => `₹${rupeesOf(paise).toLocaleString('en-IN')}`;
    const same = (a: string | null, b: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
    return rows.reverse().map((v) => ({
      code: v.code,
      trade: exactTrade(v.tradeSkill, trades),
      line: [
        v.roleTitle && !same(v.roleTitle, v.tradeSkill) ? `${v.tradeSkill} (${v.roleTitle})` : v.tradeSkill,
        v.locality ? `in ${v.locality}${v.city && !same(v.city, v.locality) ? `, ${v.city}` : ''}` : v.city ? `in ${v.city}` : 'area not written',
        v.salaryMinPaise ? `${rupees(v.salaryMinPaise)}${v.salaryMaxPaise && v.salaryMaxPaise !== v.salaryMinPaise ? ` to ${rupees(v.salaryMaxPaise)}` : ''} ${v.salaryPeriod === 'daily' ? 'a day' : 'a month'}` : 'salary not written',
        v.experienceRequiredYears ? `${v.experienceRequiredYears} years of experience asked` : null,
        v.headcount > 1 ? `${v.headcount} people needed` : null,
        v.shift ? `shift ${v.shift}` : null,
        v.workingHours ? `hours ${v.workingHours}` : null,
        v.weeklyOff ? `weekly off ${v.weeklyOff}` : null,
        v.extras.length ? `with ${v.extras.join(', ')}` : null,
      ].filter(Boolean).join(', '),
    }));
  }

  /**
   * Everyone registered for this work: paid ('active') and consent given but not paid yet ('consented'), who are in the pool too
   * (owner, 21 Dec 2026). Counting only the paid ones told a business "nobody is registered" while waiters were (29 Dec 2026).
   */
  private async peopleFor(work: string): Promise<number> {
    const trade = tradeOf(work, await this.tradeNames());
    return this.prisma.jobSeeker.count({ where: { ...NOT_BANNED_SEEKER, AND: [{ status: { in: ['active', 'consented'] } }], anonymisedAt: null, trades: { some: { trade: { equals: trade, mode: 'insensitive' } } } } });
  }

  // ------------------------------------------------------------------ the CEO's numbers

  /** How far people came, for each half of the test, and what it cost. Counts only: no name, no number. */
  async summary() {
    const chats = await this.prisma.salesBotChat.findMany({
      where: { test: false },
      select: { side: true, askGroup: true, status: true, termsToldAt: true, linkSentAt: true, conversation: { select: { subjectType: true, subjectId: true } } },
    });
    const ids = (type: string) => chats.filter((c) => c.conversation.subjectType === type && c.conversation.subjectId).map((c) => c.conversation.subjectId as string);
    const [paidSeekers, came, paidBusinesses, spent] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { ...NOT_BANNED_SEEKER, id: { in: ids('job_seeker') }, paymentReceivedAt: { not: null } }, select: { id: true } }),
      this.prisma.interview.findMany({ where: { jobSeekerId: { in: ids('job_seeker') }, status: 'completed' }, select: { jobSeekerId: true }, distinct: ['jobSeekerId'] }),
      this.prisma.business.findMany({ where: { id: { in: ids('business') }, firstHirePaidAt: { not: null } }, select: { id: true } }),
      this.brain.spentMicros(),
    ]);
    const paid = new Set([...paidSeekers, ...paidBusinesses].map((r) => r.id));
    const attended = new Set(came.map((r) => r.jobSeekerId));
    const count = (rows: typeof chats) => ({
      people: rows.length,
      heardCharges: rows.filter((c) => c.termsToldAt).length,
      linkSent: rows.filter((c) => c.linkSentAt).length,
      paid: rows.filter((c) => c.conversation.subjectId && paid.has(c.conversation.subjectId)).length,
      cameToInterview: rows.filter((c) => c.conversation.subjectId && attended.has(c.conversation.subjectId)).length,
      withTeam: rows.filter((c) => c.status === 'handed_over').length,
      saidStop: rows.filter((c) => c.status === 'stopped').length,
    });
    const limits = spendLimits();
    const usd = (micros: number) => Math.round(micros / 10_000) / 100;
    return {
      payAtRegistration: count(chats.filter((c) => c.side !== 'business' && c.askGroup === 'at_registration')),
      payAtInterview: count(chats.filter((c) => c.side !== 'business' && c.askGroup === 'at_interview')),
      businesses: count(chats.filter((c) => c.side === 'business')),
      spentUsd: usd(spent),
      smallModelOnlyFromUsd: usd(limits.smallOnlyMicros),
      stopsAtUsd: usd(limits.stopMicros),
    };
  }
}

function startOfIndiaDay(now: Date): Date {
  const { year, month, day } = getCalendarPartsInTimezone(now, 'Asia/Kolkata');
  return localCalendarToUtc(year, month, day, 0, 0, 0, 0, 'Asia/Kolkata');
}

/** "between 4 and 5", in any language: both hours stand in the text. */
function namesTheTime(text: string, slot: CallBackSlot): boolean {
  const [from, to] = [...slot.words.matchAll(/(\d+) [AP]M/g)].map((m) => m[1]);
  return new RegExp(`(^|\\D)${from}(\\D[^]*?\\D|\\D)${to}(\\D|$)`).test(text);
}

function mediaWords(type: string | null): string {
  if (type === 'audio') return '[sent a voice note: you cannot listen to it, ask them kindly to type a few words]';
  if (type === 'image' || type === 'video') return '[sent a photo or video: you cannot see it here]';
  return type ? '[sent a file: you cannot open it here]' : '[sent something without words]';
}

/** The one name a kind of work is known by, small letters: "DATA ENTTRY" and "Data entry" meet when the list knows them. */
const exactTrade = (work: string | undefined, trades: readonly string[]) => (work ? tradeOf(work, trades).trim().toLowerCase() : '');

/** What she is told of a photo that is not a payment. */
function photoWords(seen: { outcome: string; screen: string | null } | null, gotLink: boolean, agreed: boolean): string {
  if (seen?.outcome === 'failed_payment') return '[sent a photo. The software read it: their payment app says the payment FAILED or was declined. No money came. Say so kindly, ask what the app says, and that they can try again or pay at our office]';
  if (seen?.outcome === 'not_payment') return seen.screen ? `[sent a screenshot. The software read it: ${seen.screen}. It is not a payment. Help them with exactly this]` : '[sent a photo. It is not a payment. Ask what it is, or what they need]';
  if (gotLink && !agreed) return '[sent a photo: you cannot see it. They have not finished our permission page yet, so it is NOT a payment: most likely the screen where they are stuck. Ask what stands on the screen and help them]';
  return mediaWords('image');
}

/** "tomorrow between 9 AM and 10 AM" for a call back that is booked; "soon" once that hour is over. */
function callBackWords(start: Date, now: Date): string {
  if (start.getTime() + HOUR < now.getTime()) return 'which was due already: say sorry that it did not come yet, our team is told';
  return callBackSlots(new Date(Math.min(now.getTime(), start.getTime() - HOUR)), 60).find((s) => s.start.getTime() === start.getTime())?.words ?? 'soon';
}

/** The model's own kind words when it saw the age itself; fixed ones when only the date showed it. */
function underAgeWords(reply: SalesReply, minimumAge: number): string {
  return reply.action === 'under_age' ? reply.messages.join('\n') : `Thank you for telling me. We can register only people who are ${minimumAge} or above, so I can't take this forward now.`;
}
