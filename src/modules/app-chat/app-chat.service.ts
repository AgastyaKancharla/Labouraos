import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { AppChatConversation, AppChatMessage } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerScopeService, ScopedProfile } from '../../common/customer-auth/customer-scope.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { firstName } from '../customer-account/customer-account.service';
import { CustomerHomeService } from '../customer-app/customer-home.service';
import { CustomerJourneyService } from '../customer-app/customer-journey.service';
import { CustomerProfileDetailsService } from '../customer-app/customer-profile-details.service';
import { CustomerRequestsService } from '../customer-app/customer-requests.service';
import { CustomerFirstHireService } from '../customer-app/customer-first-hire.service';
import { AppChatClock } from './app-chat.clock';
import { AppChatStore, ChatLine, CustomerChatConversation, CustomerChatMessage, asParams, asButtons, customerMessage, isUniqueClash } from './app-chat-store';
import {
  afterAnswer,
  agentsOnline,
  APP_CHAT_LANGUAGES,
  APP_CHAT_PAGE,
  APP_CHAT_TEXT_MAX,
  AppChatHandoffTopic,
  appChatHours,
  AppChatProfileKind,
  cancelButton,
  CANCEL_BUTTON,
  ChatRefund,
  ChatStep,
  CONFIRM_BUTTON,
  confirmButton,
  FRAUD_BUTTON,
  mainMenu,
  actionButton,
  PAID_NO_BUTTON,
  PAID_YES_BUTTON,
} from './app-chat.constants';
import { recordPayerSaysPaid } from '../payment/payer-says-paid';

type Body = Record<string, unknown>;

/** The caller's own profile the chat is about. */
interface ChatSubject {
  profile: ScopedProfile;
  kind: AppChatProfileKind;
  recordId: string;
  code: string | null;
  firstName: string | null;
}

/** What the app gets back from a write: the conversation and only the new messages. */
export interface ChatWriteAnswer {
  conversation: CustomerChatConversation;
  messages: CustomerChatMessage[];
}

/** Bot messages that wait for the person to type a value (the new name). */
const ASKS_FOR_NAME = new Set(['appchat.bot.askName', 'appchat.bot.nameInvalid']);

function validation(message: string, field: string): CustomerApiError {
  return new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message, { field });
}

function stale(): CustomerApiError {
  return new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.CHAT_BUTTON_STALE, 'This button is no longer active. Use the latest buttons in the chat.');
}

function codeOf(error: unknown): string | undefined {
  if (!(error instanceof HttpException)) return undefined;
  const response = error.getResponse();
  return typeof response === 'object' && response !== null ? ((response as { code?: unknown }).code as string | undefined) : undefined;
}

/** A name typed into the chat: the same rules as Edit my details (2 to 120 characters, no numbers), spaces tidied. */
export function chatName(input: string): string | null {
  const name = input.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 120 || /\d/.test(name)) return null;
  return name;
}

/** Home's refund state as the app names it (appchat.refund.<refund>). */
export function chatRefund(state: string): ChatRefund {
  if (state === 'due') return 'due';
  if (state === 'with_finance') return 'approved';
  if (state === 'paid') return 'paid';
  if (state === 'not_owed') return 'rejected';
  return 'none';
}

/** Home's registration step (registration-journey.ts) as the app names it (appchat.step.<step>). */
export function chatStep(currentStep: string): ChatStep {
  if (currentStep === 'consent') return 'consent';
  if (currentStep === 'selfie') return 'selfie';
  if (currentStep === 'payment') return 'payment';
  return 'idCheck';
}

const editDetailsRoute = (profileId: string) => `/edit-details?profileId=${encodeURIComponent(profileId)}`;
const verifyRoute = (purpose: 'registration' | 'business_agreement', profileId: string) => `/verify/${purpose}?profileId=${encodeURIComponent(profileId)}`;

/**
 * The customer side of the in-app chat (docs/plans/app-chat-2026-12-21.md, docs/customer-app-api.md §28):
 * the button bot, typed text, the hand-off to a person, polling and closing.
 *
 * Own records only: every request starts from `CustomerScopeService.profile` (the profile id only picks among
 * the caller's own profiles) and every conversation is looked up by the caller's account AND that record.
 * The bot reads the same data Home shows (CustomerHomeService and My jobs) and acts only through the app's own
 * services: a name change through CustomerProfileDetailsService (Edit my details), a call-back through the
 * existing callback request. It never changes a mobile, UPI or bank details, never pays, refunds or deletes.
 */
@Injectable()
export class AppChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AppChatClock,
    private readonly scope: CustomerScopeService,
    private readonly store: AppChatStore,
    private readonly homes: CustomerHomeService,
    private readonly journeys: CustomerJourneyService,
    private readonly details: CustomerProfileDetailsService,
    private readonly requests: CustomerRequestsService,
    private readonly firstHire: CustomerFirstHireService,
  ) {}

  // ─── Routes ─────────────────────────────────────────────────────────────

  /** GET /me/chat?profileId= — the open conversation (else the latest closed one), its last 100 messages and the hours. */
  async view(accountId: string, profileId: unknown) {
    const subject = await this.subject(accountId, profileId);
    const row = (await this.openFor(accountId, subject)) ?? (await this.prisma.appChatConversation.findFirst({
      where: { customerAccountId: accountId, profileId: subject.recordId },
      orderBy: { createdAt: 'desc' },
    }));
    const hours = appChatHours();
    const messages = row
      ? (await this.prisma.appChatMessage.findMany({ where: { conversationId: row.id }, orderBy: { createdAt: 'desc' }, take: APP_CHAT_PAGE })).reverse()
      : [];
    return {
      conversation: row ? await this.store.customerConversation(row) : null,
      messages: messages.map(customerMessage),
      hours: { from: hours.from, to: hours.to, openNow: agentsOnline(this.clock.now(), hours) },
    };
  }

  /** POST /me/chat/start — the open conversation, or a new one with the greeting and the main menu. */
  async start(accountId: string, body: Body): Promise<ChatWriteAnswer> {
    const subject = await this.subject(accountId, body?.profileId);
    const language = this.language(body?.language);
    const open = await this.openFor(accountId, subject);
    if (open) {
      const messages = (await this.prisma.appChatMessage.findMany({ where: { conversationId: open.id }, orderBy: { createdAt: 'desc' }, take: APP_CHAT_PAGE })).reverse();
      return { conversation: await this.store.customerConversation(open), messages: messages.map(customerMessage) };
    }
    const { conversation, messages } = await this.create(accountId, subject, language);
    return { conversation: await this.store.customerConversation(conversation), messages: messages.map(customerMessage) };
  }

  /** POST /me/chat/tap — a bot button. 409 CHAT_BUTTON_STALE unless it is on the latest bot message of an open bot chat. */
  async tap(accountId: string, body: Body): Promise<ChatWriteAnswer> {
    const subject = await this.subject(accountId, body?.profileId);
    const buttonId = body?.buttonId;
    if (typeof buttonId !== 'string' || !buttonId || buttonId.length > 64) throw validation('buttonId is required', 'buttonId');
    const conversation = await this.openFor(accountId, subject);
    if (!conversation || conversation.status !== 'bot') throw stale();
    const latest = await this.store.latestBot(conversation.id);
    const offered = latest ? (asButtons(latest.buttons) ?? []) : [];
    // "Talk to a person" is always one tap away (owner, 21 Dec 2026), also in the middle of a name change.
    if (!latest || (buttonId !== 'talk_to_person' && !offered.some((b) => b.id === buttonId))) throw stale();
    const now = this.clock.now();
    const out: AppChatMessage[] = [await this.store.addCustomer(conversation.id, { body: null, tappedButtonId: buttonId }, now)];
    await this.touchCustomer(conversation.id, now);
    out.push(...(await this.runButton(conversation, subject, buttonId, latest, now, accountId)));
    return this.answer(conversation.id, out);
  }

  /** POST /me/chat/message — typed text (1 to 1000 characters). */
  async message(accountId: string, body: Body): Promise<ChatWriteAnswer> {
    const subject = await this.subject(accountId, body?.profileId);
    const raw = body?.text;
    if (typeof raw !== 'string' || !raw.trim()) throw validation('Type a message', 'text');
    const text = raw.trim();
    if (text.length > APP_CHAT_TEXT_MAX) throw validation(`A message has at most ${APP_CHAT_TEXT_MAX} characters`, 'text');
    const now = this.clock.now();
    const out: AppChatMessage[] = [];
    let conversation = await this.openFor(accountId, subject);
    if (!conversation) {
      // No open chat (none yet, or it was closed): a new one starts, then the text is read as usual.
      const created = await this.create(accountId, subject, this.language(body?.language));
      conversation = created.conversation;
      out.push(...created.messages);
    }
    out.push(await this.store.addCustomer(conversation.id, { body: text, tappedButtonId: null }, now));
    if (conversation.status !== 'bot') {
      // Saved for the agent: the chat waits for a person's answer from the first unanswered message.
      await this.prisma.appChatConversation.updateMany({
        where: { id: conversation.id, waitingSince: null },
        data: { waitingSince: now },
      });
      await this.touchCustomer(conversation.id, now);
      return this.answer(conversation.id, out);
    }
    await this.touchCustomer(conversation.id, now);
    const latest = await this.store.latestBot(conversation.id);
    if (latest?.textKey && ASKS_FOR_NAME.has(latest.textKey)) {
      const name = chatName(text);
      out.push(...(await this.store.addLines(conversation.id, [name
        ? { sender: 'bot', textKey: 'appchat.bot.confirmName', params: { value: name }, buttons: [confirmButton(), cancelButton()] }
        : { sender: 'bot', textKey: 'appchat.bot.nameInvalid', buttons: [cancelButton()] }], now)));
      return this.answer(conversation.id, out);
    }
    out.push(...(await this.store.addLines(conversation.id, [{ sender: 'bot', textKey: 'appchat.bot.notUnderstood', buttons: mainMenu(subject.kind) }], now)));
    return this.answer(conversation.id, out);
  }

  /** GET /me/chat/updates?profileId=&after= — messages after that one (the app polls). An unknown id: the latest page. */
  async updates(accountId: string, profileId: unknown, after: unknown) {
    const subject = await this.subject(accountId, profileId);
    const found = typeof after === 'string' && after.length <= 64
      ? await this.prisma.appChatMessage.findUnique({ where: { id: after }, select: { id: true, createdAt: true, conversationId: true } })
      : null;
    // Only a message of the caller's own chat about this profile is an anchor (anything else: the latest page).
    const mine = found
      ? await this.prisma.appChatConversation.findFirst({ where: { id: found.conversationId, customerAccountId: accountId, profileId: subject.recordId }, select: { id: true } })
      : null;
    const anchor = found && mine ? found : null;
    if (!anchor) {
      const view = await this.view(accountId, profileId);
      return { conversation: view.conversation, messages: view.messages };
    }
    const conversation = await this.prisma.appChatConversation.findFirst({ where: { id: anchor.conversationId, customerAccountId: accountId } });
    const rows = await this.prisma.appChatMessage.findMany({
      where: {
        conversationId: anchor.conversationId,
        OR: [{ createdAt: { gt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { gt: anchor.id } }],
      },
      orderBy: { createdAt: 'asc' },
      take: APP_CHAT_PAGE,
    });
    return {
      conversation: conversation ? await this.store.customerConversation(conversation) : null,
      messages: rows.map(customerMessage),
    };
  }

  /** POST /me/chat/close — the person ends the chat. Nothing open: answered as it is (no error). */
  async close(accountId: string, body: Body): Promise<{ conversation: CustomerChatConversation | null; messages: CustomerChatMessage[] }> {
    const subject = await this.subject(accountId, body?.profileId);
    const conversation = await this.openFor(accountId, subject);
    if (!conversation) return { conversation: null, messages: [] };
    const now = this.clock.now();
    const done = await this.prisma.appChatConversation.updateMany({
      where: { id: conversation.id, status: { not: 'closed' } },
      data: { status: 'closed', closedAt: now, waitingSince: null },
    });
    const out = done.count ? await this.store.addLines(conversation.id, [{ sender: 'system', textKey: 'appchat.sys.closedByYou' }], now) : [];
    return this.answer(conversation.id, out);
  }

  // ─── The bot ────────────────────────────────────────────────────────────

  /** One tap: the bot's answer (and a hand-off when the button asks for a person). */
  private async runButton(
    conversation: AppChatConversation,
    subject: ChatSubject,
    buttonId: string,
    latest: AppChatMessage,
    now: Date,
    accountId: string,
  ): Promise<AppChatMessage[]> {
    const add = (lines: ChatLine[]) => this.store.addLines(conversation.id, lines, now);
    const actor = `customer:${accountId}`;
    if (buttonId === 'talk_to_person') {
      // After a refund answer or a locked name, the person is about that (plan: "Always a person").
      const topic: AppChatHandoffTopic = latest.textKey === 'appchat.bot.js.refundStatus'
        ? 'refund'
        : latest.textKey === 'appchat.bot.nameLocked' ? 'locked_detail' : 'talk_to_person';
      return this.store.handOff(conversation, topic, now, actor);
    }
    if (buttonId === FRAUD_BUTTON) {
      const said = await add([{ sender: 'bot', textKey: 'appchat.bot.fraud' }]);
      return [...said, ...(await this.store.handOff(conversation, 'fraud', now, actor))];
    }
    if (buttonId === 'menu') return add([{ sender: 'bot', textKey: 'appchat.bot.menuPrompt', buttons: mainMenu(subject.kind) }]);
    if (buttonId === 'call_me_back') {
      await this.requests.requestCallback(accountId, { topic: 'other', profileId: subject.profile.id, note: 'Asked in the app chat' });
      return add([
        { sender: 'system', textKey: 'appchat.sys.callbackBooked' },
        { sender: 'bot', textKey: 'appchat.bot.menuPrompt', buttons: mainMenu(subject.kind) },
      ]);
    }
    if (buttonId === CANCEL_BUTTON) {
      return add([{ sender: 'bot', textKey: 'appchat.bot.cancelled', buttons: mainMenu(subject.kind) }]);
    }
    if (buttonId === CONFIRM_BUTTON) return add(await this.confirmName(subject, latest, accountId));
    if (buttonId === 'js_change_name' || buttonId === 'ref_change_name') {
      return add([{ sender: 'bot', textKey: 'appchat.bot.askName', buttons: [cancelButton()] }]);
    }
    // A route button the app also reported: the chat carries on from the menu.
    if (buttonId === 'open_screen') return add([{ sender: 'bot', textKey: 'appchat.bot.menuPrompt', buttons: mainMenu(subject.kind) }]);
    const lines = subject.kind === 'job_seeker'
      ? await this.jobSeekerAnswer(subject, buttonId)
      : subject.kind === 'business' ? await this.businessAnswer(subject, buttonId, accountId) : await this.partnerAnswer(subject, buttonId);
    return add(lines);
  }

  /** "Confirm" under "Change your name to …?": through Edit my details (the same rules: applied, or kept for the team). */
  private async confirmName(subject: ChatSubject, latest: AppChatMessage, accountId: string): Promise<ChatLine[]> {
    const value = latest.textKey === 'appchat.bot.confirmName' ? asParams(latest.params)?.value : undefined;
    if (typeof value !== 'string' || subject.kind === 'business') {
      return [{ sender: 'bot', textKey: 'appchat.bot.menuPrompt', buttons: mainMenu(subject.kind) }];
    }
    try {
      const result = await this.details.update(accountId, subject.profile.id, { name: value });
      const applied = typeof result.values.name === 'string' && result.values.name === value;
      return [{
        sender: 'bot',
        textKey: !applied && result.pending.name ? 'appchat.bot.nameSentForCheck' : 'appchat.bot.nameChanged',
        buttons: afterAnswer(),
      }];
    } catch (error) {
      const code = codeOf(error);
      if (code === CUSTOMER_ERROR_CODES.FIELD_LOCKED) {
        return [{ sender: 'bot', textKey: 'appchat.bot.nameLocked', buttons: afterAnswer() }];
      }
      if (code === CUSTOMER_ERROR_CODES.VALIDATION) {
        return [{ sender: 'bot', textKey: 'appchat.bot.nameInvalid', buttons: [cancelButton()] }];
      }
      throw error;
    }
  }

  private async jobSeekerAnswer(subject: ChatSubject, buttonId: string): Promise<ChatLine[]> {
    const profileId = subject.profile.id;
    if (buttonId === 'js_change_other') {
      return [{ sender: 'bot', textKey: 'appchat.bot.openScreen', buttons: afterAnswer(editDetailsRoute(profileId)) }];
    }
    const home = await this.homes.jobSeekerHome(subject.profile);
    switch (buttonId) {
      case 'js_signup_status': {
        if (home.currentStep === 'complete') return [{ sender: 'bot', textKey: 'appchat.bot.js.signupDone', buttons: afterAnswer() }];
        if (home.currentStep === 'payment' && home.payment.state === 'confirming') {
          return [{ sender: 'bot', textKey: 'appchat.bot.js.paidConfirming', buttons: afterAnswer() }];
        }
        // 21 Dec 2026: never straight to "pay ₹499" — he may have paid without typing the reference.
        if (home.currentStep === 'payment') {
          return [{ sender: 'bot', textKey: 'appchat.bot.js.askPaid', buttons: [actionButton(PAID_YES_BUTTON), actionButton(PAID_NO_BUTTON), actionButton('talk_to_person')] }];
        }
        return [{
          sender: 'bot',
          textKey: 'appchat.bot.js.signupNext',
          params: { step: chatStep(home.currentStep) },
          buttons: afterAnswer(verifyRoute('registration', profileId)),
        }];
      }
      case 'js_interview': {
        const iv = home.interview;
        if (!iv) return [{ sender: 'bot', textKey: 'appchat.bot.js.noInterview', buttons: afterAnswer('/jobs') }];
        if (iv.state === 'booked') {
          return [{
            sender: 'bot',
            textKey: 'appchat.bot.js.interview',
            params: { business: iv.businessName ?? '', at: iv.at.toISOString() },
            buttons: afterAnswer('/jobs'),
          }];
        }
        // An offer (or one he said yes to, waiting for the details): the job and area as My jobs shows them, never the business.
        const journey = await this.journeys.journeyFor(subject.recordId);
        const entry = journey.entries.find((e) => e.interviewId === iv.id);
        return [{
          sender: 'bot',
          textKey: 'appchat.bot.js.offer',
          params: { job: entry?.trade ?? '', area: entry?.area ?? '', at: iv.at.toISOString() },
          buttons: afterAnswer('/jobs'),
        }];
      }
      case 'js_guarantee': {
        const lines: ChatLine[] = [];
        if (home.guarantee.active && home.guarantee.day !== null) {
          lines.push({ sender: 'bot', textKey: 'appchat.bot.js.guaranteeDay', params: { day: home.guarantee.day, total: home.guarantee.days } });
        } else if (!home.guarantee.startedAt) {
          lines.push({ sender: 'bot', textKey: 'appchat.bot.js.guaranteeNotStarted' });
        }
        lines.push({ sender: 'bot', textKey: 'appchat.bot.js.refundStatus', params: { refund: chatRefund(home.refund.state) } });
        // Only the last line carries the buttons (the latest bot message holds the active ones).
        lines[lines.length - 1] = { ...lines[lines.length - 1], buttons: afterAnswer() };
        return lines;
      }
      case PAID_NO_BUTTON:
        return [{ sender: 'bot', textKey: 'appchat.bot.js.signupNext', params: { step: 'payment' }, buttons: afterAnswer(verifyRoute('registration', profileId)) }];
      case PAID_YES_BUTTON: {
        // His word, saved on his open ₹499 request exactly like the app's "I have paid" tap (never proof).
        const request = await this.prisma.payment.findFirst({
          where: { jobSeekerId: subject.recordId, type: 'activation', status: 'pending', method: 'upi_direct' },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (!request || !(await recordPayerSaysPaid(this.prisma, request.id, this.clock.now()))) {
          return [{ sender: 'bot', textKey: 'appchat.bot.js.paidNoRequest', buttons: afterAnswer() }];
        }
        return [{ sender: 'bot', textKey: 'appchat.bot.js.paidNoted', buttons: afterAnswer() }];
      }
      case 'js_hits':
        return [{ sender: 'bot', textKey: 'appchat.bot.js.hits', params: { count: home.hits.count }, buttons: afterAnswer('/jobs') }];
      case 'js_refund':
        return [{ sender: 'bot', textKey: 'appchat.bot.js.refundStatus', params: { refund: chatRefund(home.refund.state) }, buttons: afterAnswer('/payments') }];
      default:
        return [{ sender: 'bot', textKey: 'appchat.bot.menuPrompt', buttons: mainMenu('job_seeker') }];
    }
  }

  private async businessAnswer(subject: ChatSubject, buttonId: string, accountId: string): Promise<ChatLine[]> {
    const profileId = subject.profile.id;
    if (buttonId === 'biz_change_details') {
      return [{ sender: 'bot', textKey: 'appchat.bot.openScreen', buttons: afterAnswer(editDetailsRoute(profileId)) }];
    }
    if (buttonId === 'biz_pay_fee') {
      const status = await this.firstHire.status(accountId, profileId);
      return status.upfrontDue && !status.paid
        ? [{ sender: 'bot', textKey: 'appchat.bot.biz.payFirstHire', buttons: afterAnswer('/first-hire') }]
        : [{ sender: 'bot', textKey: 'appchat.bot.openScreen', buttons: afterAnswer('/biz/payments') }];
    }
    const home = await this.homes.businessHome(subject.profile);
    switch (buttonId) {
      case 'biz_status': {
        if (!home.tracker.agreement) {
          const canSign = home.nextAction === 'sign_agreement';
          return [{ sender: 'bot', textKey: 'appchat.bot.biz.signAgreement', buttons: afterAnswer(canSign ? verifyRoute('business_agreement', profileId) : null) }];
        }
        if (!home.tracker.verified) return [{ sender: 'bot', textKey: 'appchat.bot.biz.waitingCheck', buttons: afterAnswer() }];
        const status = await this.firstHire.status(accountId, profileId);
        if (status.upfrontDue && !status.paid) return [{ sender: 'bot', textKey: 'appchat.bot.biz.payFirstHire', buttons: afterAnswer('/first-hire') }];
        return [{ sender: 'bot', textKey: 'appchat.bot.biz.ready', buttons: afterAnswer() }];
      }
      case 'biz_interviews': {
        const due = home.interviews.filter((iv) => iv.state === 'result_due').length;
        const next = home.interviews
          .filter((iv) => iv.state === 'upcoming' || iv.state === 'waiting_for_candidate')
          .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
        const lines: ChatLine[] = [];
        if (due > 0) lines.push({ sender: 'bot', textKey: 'appchat.bot.biz.resultsDue', params: { count: due } });
        if (next) lines.push({ sender: 'bot', textKey: 'appchat.bot.biz.nextInterview', params: { name: next.candidate.firstName ?? '', at: next.startsAt.toISOString() } });
        if (lines.length === 0) lines.push({ sender: 'bot', textKey: 'appchat.bot.biz.noInterviews' });
        lines[lines.length - 1] = { ...lines[lines.length - 1], buttons: afterAnswer('/hiring') };
        return lines;
      }
      case 'biz_vacancies': {
        const open = home.vacancies.filter((v) => v.status === 'open').length;
        const draft = home.vacancies.filter((v) => v.status === 'draft').length + home.drafts.length;
        return [{ sender: 'bot', textKey: 'appchat.bot.biz.vacancies', params: { open, draft }, buttons: afterAnswer('/hiring') }];
      }
      default:
        return [{ sender: 'bot', textKey: 'appchat.bot.menuPrompt', buttons: mainMenu('business') }];
    }
  }

  private async partnerAnswer(subject: ChatSubject, buttonId: string): Promise<ChatLine[]> {
    switch (buttonId) {
      case 'ref_earnings': {
        const home = await this.homes.referralHome(subject.profile);
        const lines: ChatLine[] = [{
          sender: 'bot',
          textKey: 'appchat.bot.ref.earnings',
          params: { duePaise: home.money.duePaise, approvedPaise: home.money.approvedPaise, paidPaise: home.money.paidPaise },
        }];
        // A payout the bank refused is still owed: say so with its amount, never ₹0 (partner test, 21 Dec 2026).
        if (home.money.failedPaise > 0) lines.push({ sender: 'bot', textKey: 'appchat.bot.ref.payoutFailed', params: { amountPaise: home.money.failedPaise } });
        lines[lines.length - 1] = { ...lines[lines.length - 1], buttons: afterAnswer('/earnings') };
        return lines;
      }
      case 'ref_people':
        return [{ sender: 'bot', textKey: 'appchat.bot.openScreen', buttons: afterAnswer('/referrals') }];
      case 'ref_change_upi':
        // The bot never changes UPI or bank details: the screen keeps its code and 48-hour rules.
        return [{ sender: 'bot', textKey: 'appchat.bot.ref.upiInfo', buttons: afterAnswer('/earnings') }];
      default:
        return [{ sender: 'bot', textKey: 'appchat.bot.menuPrompt', buttons: mainMenu('referral') }];
    }
  }

  // ─── Helpers ────────────────────────────────────────────────────────────

  /** The caller's own profile (404 PROFILE_NOT_FOUND for anyone else's) and the record it is about. */
  private async subject(accountId: string, profileId: unknown): Promise<ChatSubject> {
    if (typeof profileId !== 'string' || !profileId) throw validation('profileId is required', 'profileId');
    const profile = await this.scope.profile(accountId, profileId);
    if (profile.jobSeekerId) {
      const row = await this.prisma.jobSeeker.findUnique({ where: { id: profile.jobSeekerId }, select: { code: true, name: true } });
      return { profile, kind: 'job_seeker', recordId: profile.jobSeekerId, code: row?.code ?? null, firstName: firstName(row?.name) };
    }
    if (profile.businessId) {
      const row = await this.prisma.business.findUnique({ where: { id: profile.businessId }, select: { code: true, name: true } });
      return { profile, kind: 'business', recordId: profile.businessId, code: row?.code ?? null, firstName: row?.name?.trim() || null };
    }
    if (profile.referralId) {
      const row = await this.prisma.referral.findUnique({ where: { id: profile.referralId }, select: { code: true, name: true } });
      return { profile, kind: 'referral', recordId: profile.referralId, code: row?.code ?? null, firstName: firstName(row?.name) };
    }
    throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'Profile not found');
  }

  private openFor(accountId: string, subject: ChatSubject): Promise<AppChatConversation | null> {
    return this.prisma.appChatConversation.findFirst({
      where: { customerAccountId: accountId, profileId: subject.recordId, status: { not: 'closed' } },
      orderBy: { createdAt: 'desc' },
    });
  }

  private language(value: unknown): string {
    return typeof value === 'string' && (APP_CHAT_LANGUAGES as readonly string[]).includes(value) ? value : 'en';
  }

  /** A new conversation with the greeting and the main menu (two starts at once: the one open conversation wins). */
  private async create(accountId: string, subject: ChatSubject, language: string): Promise<{ conversation: AppChatConversation; messages: AppChatMessage[] }> {
    const now = this.clock.now();
    let conversation: AppChatConversation;
    try {
      conversation = await this.prisma.appChatConversation.create({
        data: {
          customerAccountId: accountId,
          profileKind: subject.kind,
          profileId: subject.recordId,
          profileCode: subject.code,
          language,
          status: 'bot',
          createdAt: now,
        },
      });
    } catch (error) {
      if (!isUniqueClash(error)) throw error;
      const open = await this.openFor(accountId, subject);
      if (!open) throw error;
      return { conversation: open, messages: [] };
    }
    const messages = await this.store.addLines(conversation.id, [
      { sender: 'bot', textKey: 'appchat.bot.greeting', params: { name: subject.firstName ?? '' } },
      { sender: 'bot', textKey: 'appchat.bot.menuPrompt', buttons: mainMenu(subject.kind) },
    ], now);
    return { conversation, messages };
  }

  private async touchCustomer(conversationId: string, now: Date): Promise<void> {
    await this.prisma.appChatConversation.updateMany({ where: { id: conversationId }, data: { lastCustomerAt: now } });
  }

  private async answer(conversationId: string, messages: AppChatMessage[]): Promise<ChatWriteAnswer> {
    const row = await this.prisma.appChatConversation.findUniqueOrThrow({ where: { id: conversationId } });
    return { conversation: await this.store.customerConversation(row), messages: messages.map(customerMessage) };
  }
}
