import { NIGHT_REPLY_TEMPLATE_NAME, NIGHT_REPLY_TEXT, nightStartOf } from '../missed-call-rule/night-reply';
import { smsCodesAvailable } from '../../common/otp/sms-availability';
import { notBannedChat } from '../../common/banned/banned-callers';
import { ContactOutcomeService } from '../contact-outcome/contact-outcome.service';
import { extraNumberOwners } from '../../common/phone/extra-contact-numbers';
import { CONTACT_OUTCOME_CODES, OutcomeInput, outcomeOptions, isContactOutcome, mapOldOutcome, validateOutcome } from '../contact-outcome/contact-outcomes';
import {
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { LiveEventsService } from '../../common/live/live-events.service';
import { OTP_PROVIDER, OtpProvider } from '../../common/otp/otp.interface';
import { Prisma, WhatsAppConversation } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { codedError } from '../../common/http/coded-error';
import { pickNumber } from '../extra-number/extra-number.rules';
import { FREE_TEXT_TEMPLATE, WHATSAPP_PROVIDER, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import { mobileLookupValues, normaliseIndianMobile } from '../../common/phone/indian-mobile';
import { MessagingService } from '../message/messaging.service';
import { agentTemplates, renderTemplate, whatsappTemplate } from '../message/whatsapp-templates';
import { NotificationService } from '../notification/notification.service';
import { notificationLink } from '../notification/notification.constants';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { ConsentLinkService, LINK_SENT_BY_STAFF } from '../consent/consent-link.service';
import { canAdvanceMessageStatus } from '../message/message-status';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { LeadCallService, issueRegistrationPrefill } from './lead-call.service';
import { WhatsAppEventsService } from './whatsapp-events.service';
import { WhatsAppBotService } from './whatsapp-bot.service';
import { SalesBotHook } from './sales-bot.hook';
import { botDetailsOf } from './whatsapp-bot';
import { OwnTeam } from '../../common/rbac/own-team';
import { takesChats } from '../staff/work-queue';
import { chatFollowsCall } from './chat-follows-call';
import { decryptDialledNumber } from './dialled-number';
import { AUTO_CHAT_REASONS, LeadAgent, MORNING_SHARE_WAIT_MINUTES, OWNER_ESCALATION_SECONDS, callAgentHolders, loadLeadAgents, morningShare, ownAgentsOf, pickLeadAgent } from './lead-assignment';
import { shiftFor, shiftStartOn } from '../attendance/staff-shift';
import { istDateKey } from '../signup-tracker/signup-timing';
import { PricingService } from '../pricing/pricing.service';
import { InboundReaction, InboundWhatsAppMessage, ParsedWhatsAppWebhook } from './meta-webhook';
import { LIVE_PREVIEW_MAX, decodeCursor, decodeWaitingCursor, displayNameOf, encodeCursor, errorTextOf, initialsOf, istDayStart, median, previewOf } from './whatsapp-inbox-view';
import { phoneSearchTerm } from '../../common/phone/indian-mobile';
import { recordFullNumberSearch } from '../../common/phone/full-number-search';
import { markAppLeadContacted, pickUpAppLeads } from '../referral/referral-lead-sync';
import { OutboxSubject, runWithOutboxSubject } from '../../common/safe-recipients/safe-recipients';
import { shownNumber } from '../../common/phone/shown-number';
import { TwoPartFeeService } from '../payment/two-part-fee.service';
import { FirstHireService } from '../first-hire/first-hire.service';
import { PaymentProofService } from '../payment-proof/payment-proof.service';
import { utrsInChatText } from '../payment-proof/payment-proof.rules';
import { aroundLimit, aroundPage, chatSearchTerm, quotedProviderId, searchChatMessages } from './whatsapp-reply-search';
import { orderedLabels, parseWhatsAppLabel } from './whatsapp-labels';

/** WhatsApp lets a business reply freely for 24 hours after the person's last message; after that only templates. */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The record a reply is about, for a reply the test site's safety list holds (TEST_SAFE_RECIPIENTS). */
export function outboxSubjectOf(conversation: Pick<WhatsAppConversation, 'id' | 'subjectType' | 'subjectId'>): OutboxSubject {
  return conversation.subjectType && conversation.subjectId
    ? { subjectType: conversation.subjectType, subjectId: conversation.subjectId }
    : { subjectType: 'whatsapp_conversation', subjectId: conversation.id };
}
/** Team Lead bell after 15 working minutes unanswered; the Manager after 2 hours (rev 202). */
export const TEAM_LEAD_ALERT_SECONDS = 15 * 60;
/**
 * Team Lead redesign (owner, 21 Dec 2026): a chat shows RED on the Team Lead's screen once it has waited 5 working
 * minutes (the scorecard's metric 7). The Team Lead's bell stays at 15 minutes (`TEAM_LEAD_ALERT_SECONDS`).
 */
export const SCREEN_RED_SECONDS = 5 * 60;
export const MANAGER_ALERT_SECONDS = 2 * 60 * 60;
/** The off-shift reply goes at most once in this time per conversation. */
export const AUTO_REPLY_GAP_MS = 12 * 60 * 60 * 1000;
/** One sweep adds at most this much waiting time (the sweep runs every 2 minutes; a stalled worker never jumps the clock). */
const MAX_WAIT_STEP_SECONDS = 10 * 60;

export const CONVERSATION_SUBJECT = 'whatsapp_conversation';
export const WAITING_NOTIFICATION_KIND = 'whatsapp_waiting' as const;
export const LINK_FAILED_NOTIFICATION_KIND = 'whatsapp_link_failed' as const;
export const LEAD_WAITING_NOTIFICATION_KIND = 'referral_lead_waiting' as const;
/** 9 Dec 2026: an owner-assigned item waited 2 working hours untouched: the Team Lead gets this bell once and the item stays with its owner (kind names kept from the first version, which moved it). */
export const ESCALATED_NOTIFICATION_KIND = 'whatsapp_escalated' as const;
export const LEAD_ESCALATED_NOTIFICATION_KIND = 'referral_lead_escalated' as const;
export const REFERRAL_LEAD_SUBJECT = 'referral_lead';
/** "Send on WhatsApp": live links one person may get in 24 hours. */
export const WHATSAPP_LINKS_PER_DAY = 12; // Owner, 18 Dec 2026: "links sent … change it to 1–12" (was 3).
/** The typing indicator goes to Meta at most this often per chat. */
export const TYPING_GAP_MS = 20_000;

/** Link templates "Send on WhatsApp" uses, and which link each is. */
const LINK_TEMPLATE_KIND: Record<string, LinkKind> = {
  consent_link: 'registration',
  first_payment_link: 'registration',
  js_pay_first: 'registration',
  js_pay_full: 'registration',
  js_consent_link: 'registration',
  agreement_link: 'agreement',
  referral_terms_link: 'referral_terms',
};

/** A chat the person has not answered for 48 hours (owner, 21 Dec 2026): labelled, never closed by itself. */
const NO_REPLY_MS = 48 * 60 * 60 * 1000;
export function isNoReply48h(c: { status: string; lastOutboundAt: Date | null; lastInboundAt: Date | null }, now: Date): boolean {
  if (c.status !== 'open' || !c.lastOutboundAt) return false;
  const limit = now.getTime() - NO_REPLY_MS;
  return c.lastOutboundAt.getTime() <= limit && (!c.lastInboundAt || c.lastInboundAt.getTime() <= limit);
}

/** How an agent closes a WhatsApp lead (the six old values; the new list is in contact-outcomes.ts, and both work). */
export const CONVERSATION_OUTCOMES = [
  'registered',
  'call_booked',
  'answered_question',
  'not_interested',
  'wrong_number',
  'spam',
] as const;
export type ConversationOutcome = (typeof CONVERSATION_OUTCOMES)[number];

/** Owner, 28 Dec 2026: one button per link (Consent, Rs 99, Rs 499, Rs 400; a business's agreement and first hire). */
export type LinkKind = 'registration' | 'first_payment' | 'full_payment' | 'balance' | 'agreement' | 'first_hire' | 'referral_terms';

const LINK_KINDS: Record<LinkKind, { subject: 'job_seeker' | 'business' | 'referral'; label: string; template: string }> = {
  registration: { subject: 'job_seeker', label: 'Registration link', template: 'consent_link' },
  first_payment: { subject: 'job_seeker', label: '₹99 payment link', template: 'js_pay_first' },
  full_payment: { subject: 'job_seeker', label: '₹499 payment link', template: 'js_pay_full' },
  balance: { subject: 'job_seeker', label: '₹400 balance link', template: 'js_pay_balance' },
  agreement: { subject: 'business', label: 'Agreement link', template: 'agreement_link' },
  first_hire: { subject: 'business', label: 'First-hire payment link', template: 'biz_pay_link' },
  referral_terms: { subject: 'referral', label: 'Partner terms link', template: 'referral_terms_link' },
};

export interface InboxActor {
  id: string;
  role: string;
}

type Subject = { type: 'job_seeker' | 'business' | 'referral'; id: string; code: string; name: string };

const OFFICE_ROLES = new Set(['team_lead', 'manager', 'ceo']);
/** Start a WhatsApp chat (owner, 19 Dec 2026): the approved first message. */
export const START_CHAT_TEMPLATE = 'laboura_reach_out';

function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] || 'there';
}

/** An agent's message that WhatsApp accepted (the Replied / Not replied yet filters). */
const AGENT_REPLY_WENT_OUT: Prisma.WhatsAppMessageWhereInput = { direction: 'out', sentByStaffId: { not: null }, status: { in: ['sent', 'delivered', 'read'] } };

/** Reasons the software chose (not a Team Lead's hand-out or an agent's own take). */
const AUTO_REASONS = new Set(AUTO_CHAT_REASONS);

@Injectable()
export class WhatsAppInboxService {
  private readonly logger = new Logger(WhatsAppInboxService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
    private readonly notifications: NotificationService,
    private readonly scope: ReportingScopeService,
    private readonly consentLinks: ConsentLinkService,
    private readonly clock: WhatsAppInboxClock,
    @Inject(WHATSAPP_PROVIDER) private readonly provider: WhatsAppProvider,
    private readonly leadCalls: LeadCallService,
    private readonly events: WhatsAppEventsService,
    private readonly pricing: PricingService,
    private readonly bot: WhatsAppBotService,
    /** Login and confirmation codes on WhatsApp (rev 211): a failed one goes by SMS. */
    @Optional() private readonly live?: LiveEventsService,
    @Optional() @Inject(OTP_PROVIDER) private readonly otpProvider?: OtpProvider & { onWhatsAppFailed?(providerMessageId: string, errorCode: string | null): Promise<boolean> },
    // 21 Dec 2026: the outcome history (ContactOutcome); optional only for specs built by hand.
    @Optional() private readonly contactOutcomes?: ContactOutcomeService,
    // 22 Dec 2026: "All WhatsApp chats to"; optional only for specs built by hand.
    @Optional() private readonly switches?: RuntimeSwitchService,
    // 27 Dec 2026 (money build 1): a 12-digit UPI number typed in the chat while a payment waits is saved as a payment proof (a hint).
    @Optional() private readonly paymentProofs?: PaymentProofService,
    // 28 Dec 2026: the Rs 400 balance and first-hire buttons in the chat; optional only for specs built by hand.
    @Optional() private readonly twoPartFee?: TwoPartFeeService,
    @Optional() private readonly firstHire?: FirstHireService,
    @Optional() private readonly salesBot?: SalesBotHook,
  ) {}

  /** Every call agent with whether they are on shift now (their own shift, 21 Nov). */
  private async leadAgentsAt(now: Date): Promise<LeadAgent[]> {
    return loadLeadAgents(this.prisma, now, await this.pricing.current());
  }

  // ------------------------------------------------------------------ inbound

  /** Everything one webhook delivery carried. A message seen before (same provider id) adds nothing. */
  async receive(parsed: ParsedWhatsAppWebhook): Promise<{ received: number; duplicates: number; statuses: number }> {
    let received = 0;
    let duplicates = 0;
    for (const message of parsed.messages) {
      if (await this.receiveOne(message)) received += 1;
      else duplicates += 1;
    }
    for (const reaction of parsed.reactions ?? []) await this.applyReaction(reaction);
    let statuses = 0;
    for (const s of parsed.statuses) {
      if (s.status !== 'sent') {
        const applied = await this.messaging.applyProviderStatus(s.providerMessageId, s.status, s.errorCode ?? null, this.clock.now());
        if (applied && !applied.isCode && !applied.unchanged && s.status === 'failed') await this.onLinkMessageFailed(applied.id, Boolean(applied.backupHandled));
        // A login or confirmation code that went on WhatsApp: its SMS goes now.
        if ((!applied || (applied.isCode && !applied.unchanged)) && s.status === 'failed') await this.otpFailed(s.providerMessageId, s.errorCode ?? null);
      }
      const row = await this.prisma.whatsAppMessage.findUnique({
        where: { providerMessageId: s.providerMessageId },
        select: { id: true, status: true, conversationId: true, conversation: { select: { assignedStaffId: true } } },
      });
      if (row && canAdvanceMessageStatus(row.status, s.status)) {
        await this.prisma.whatsAppMessage.update({
          where: { id: row.id },
          data: { status: s.status, errorCode: s.status === 'failed' && s.errorCode ? s.errorCode : undefined },
        });
        statuses += 1;
        this.publishUpdate(row.conversation.assignedStaffId, row.conversationId);
      }
    }
    return { received, duplicates, statuses };
  }

  private async receiveOne(message: InboundWhatsAppMessage): Promise<boolean> {
    const now = this.clock.now();
    const first = await this.conversationFor(message.phone, message.profileName);
    const subject = first.subjectId ? null : await this.matchByPhone(message.phone);
    // The message row and the conversation change in one transaction, under a row lock
    // (two deliveries for one number never interleave); a repeat delivery changes nothing.
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "WhatsAppConversation" WHERE "id" = ${first.id} FOR UPDATE`;
      const conversation = await tx.whatsAppConversation.findUniqueOrThrow({ where: { id: first.id } });
      const seen = await tx.whatsAppMessage.findUnique({ where: { providerMessageId: message.providerMessageId }, select: { id: true } });
      if (seen) return null;
      await tx.whatsAppMessage.create({
        data: {
          conversationId: conversation.id,
          direction: 'in',
          kind: message.kind,
          body: message.body,
          mediaId: message.media?.id ?? null,
          mediaType: message.media?.type ?? null,
          providerMessageId: message.providerMessageId,
          status: 'received',
          replyToProviderId: message.replyToProviderId ?? null,
          interactiveId: message.interactiveId ?? null,
          forwarded: message.forwarded ?? false,
          latitude: message.location?.latitude ?? null,
          longitude: message.location?.longitude ?? null,
          locationName: message.location?.name ?? null,
          locationAddress: message.location?.address ?? null,
          createdAt: message.receivedAt,
        },
      });
      // Inbox v2: newest activity (never backwards when deliveries arrive out of order), unread count, the ad.
      const newest = !conversation.lastMessageAt || message.receivedAt >= conversation.lastMessageAt;
      const ad = message.referral && message.referral.sourceType === 'ad' && !conversation.adSourceId ? message.referral : null;
      const reopening = conversation.status === 'closed';
      const keepsWaiting = Boolean(conversation.waitingSince) && !reopening;
      // Deliveries can arrive out of order: the last inbound time never moves backwards.
      const lastInboundAt = conversation.lastInboundAt && conversation.lastInboundAt > message.receivedAt ? conversation.lastInboundAt : message.receivedAt;
      return tx.whatsAppConversation.update({
        where: { id: conversation.id },
        data: {
          profileName: message.profileName ?? conversation.profileName,
          lastInboundAt,
          waitingSince: keepsWaiting ? conversation.waitingSince : message.receivedAt,
          waitCountedAt: keepsWaiting ? conversation.waitCountedAt : now,
          waitingWorkSeconds: keepsWaiting ? conversation.waitingWorkSeconds : 0,
          teamLeadAlertedAt: keepsWaiting ? conversation.teamLeadAlertedAt : null,
          managerAlertedAt: keepsWaiting ? conversation.managerAlertedAt : null,
          // A fresh wait starts a fresh 2-hour owner clock and gives the item back to its owner.
          ownerWaitSeconds: keepsWaiting ? conversation.ownerWaitSeconds : 0,
          ownerWaitCountedAt: keepsWaiting ? conversation.ownerWaitCountedAt : null,
          escalatedAt: keepsWaiting ? conversation.escalatedAt : null,
          escalatedFromStaffId: keepsWaiting ? conversation.escalatedFromStaffId : null,
          subjectType: !conversation.subjectId && subject ? subject.type : conversation.subjectType,
          subjectId: !conversation.subjectId && subject ? subject.id : conversation.subjectId,
          // A new message after closing opens the lead again.
          status: 'open',
          openedAt: reopening ? message.receivedAt : conversation.openedAt,
          outcome: reopening ? null : conversation.outcome,
          outcomeNote: reopening ? null : conversation.outcomeNote,
          closedAt: reopening ? null : conversation.closedAt,
          closedByStaffId: reopening ? null : conversation.closedByStaffId,
          lastMessageAt: newest ? message.receivedAt : conversation.lastMessageAt,
          lastMessagePreview: newest ? previewOf(message.body, message.media?.type) : undefined,
          unreadCount: { increment: 1 },
          adSourceId: ad ? ad.sourceId : undefined,
          adHeadline: ad ? ad.headline : undefined,
          adBody: ad ? ad.body : undefined,
          adCtwaClid: ad ? ad.ctwaClid : undefined,
          adAt: ad ? message.receivedAt : undefined,
        },
      });
    });
    if (!updated) return false;
    if (updated.subjectType && updated.subjectId) {
      await this.logHistory(updated, 'whatsapp_inbound', 'received');
    }
    await this.captureTypedUtr(updated, message);
    // A new person is greeted and asked for their details by the bot (day and night); its closing message
    // replaces the off-shift reply. A person with a record gets the existing reply rules, unchanged.
    // Sales bot (owner, 28 Dec 2026, switch sales_bot, default off): when it has the chat, no other automatic reply goes.
    const inbound = { kind: message.kind, body: message.body, interactiveId: message.interactiveId ?? null, mediaType: message.media?.type ?? null };
    const botHandled = (await this.salesBot?.onInbound(updated, inbound, now)) || await this.bot.onInbound(
      updated,
      inbound,
      now,
      { ad: updated.adSourceId ? { sourceId: updated.adSourceId, headline: updated.adHeadline, body: updated.adBody } : null },
    );
    // Switch night_reply (default off): outside office hours ONE plain-text reply with our hours; it stands in for the off-shift reply.
    const nightReplied = !botHandled && (await this.maybeNightReply(updated, now));
    const assigned = await this.assign(updated, now, { allowAutoReply: !botHandled && !nightReplied, inbound: true });
    await this.publishIncoming(assigned, message, now);
    return true;
  }

  /**
   * A person who types the 12 digits of a UPI transaction number in the chat ("paid, 431212008877"): saved as a payment proof for the
   * chat's person (a hint only: it never marks anyone paid). Skipped when the chat has no single person or no payment is waiting.
   * Never throws: nothing here may lose an incoming message.
   */
  private async captureTypedUtr(conversation: WhatsAppConversation, message: InboundWhatsAppMessage): Promise<void> {
    if (!this.paymentProofs || !message.body || (message.kind !== 'text' && message.media?.type !== 'image')) return;
    try {
      const utrs = utrsInChatText(message.body);
      if (!utrs.length) return;
      const row = await this.prisma.whatsAppMessage.findUnique({ where: { providerMessageId: message.providerMessageId }, select: { id: true } });
      await this.paymentProofs.captureFromChat(conversation, utrs, row?.id ?? null);
    } catch (error) {
      this.logger.warn(`A UTR typed in chat ${conversation.id} was not read: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Inbox v2: the assigned agent hears about a NEW incoming message (after assignment). Never throws. */
  private async publishIncoming(conversation: WhatsAppConversation, message: InboundWhatsAppMessage, at: Date) {
    if (!conversation.assignedStaffId || !this.live) return;
    try {
      const subjects = await this.subjectsOf([conversation]);
      this.live.publish(conversation.assignedStaffId, 'whatsapp_message', {
        conversationId: conversation.id,
        displayName: this.displayNameFor(conversation, subjects.get(conversation.id) ?? null),
        preview: previewOf(message.body, message.media?.type).slice(0, LIVE_PREVIEW_MAX),
        at: at.toISOString(),
        unreadCount: conversation.unreadCount,
      });
    } catch (error) {
      this.logger.warn(`Live WhatsApp event for ${conversation.id} did not go: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Inbox v2: something in the chat changed without a new incoming message. */
  private publishUpdate(staffId: string | null | undefined, conversationId: string) {
    if (staffId) this.live?.publish(staffId, 'whatsapp_update', { conversationId });
  }

  /**
   * A reaction is stored on the message it reacts to (never a bubble) and counts as activity (the chat moves up
   * the list) but is no unread message. Only from the number that owns the chat; an unknown target is ignored.
   */
  private async applyReaction(reaction: InboundReaction) {
    const target = await this.prisma.whatsAppMessage.findUnique({
      where: { providerMessageId: reaction.targetProviderId },
      select: { id: true, conversationId: true, conversation: { select: { phone: true, assignedStaffId: true } } },
    });
    if (!target || target.conversation.phone !== reaction.phone) return;
    await this.prisma.whatsAppMessage.update({ where: { id: target.id }, data: { reaction: reaction.emoji } });
    await this.prisma.whatsAppConversation.updateMany({
      where: { id: target.conversationId, OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: reaction.receivedAt } }] },
      data: { lastMessageAt: reaction.receivedAt },
    });
    this.publishUpdate(target.conversation.assignedStaffId, target.conversationId);
  }

  /**
   * Inbox v2: an outgoing message (reply, template, link, auto, bot) is the newest activity of the chat;
   * the assigned agent's screens refresh.
   */
  private async noteOutgoing(conversation: Pick<WhatsAppConversation, 'id' | 'assignedStaffId'>, text: string, at: Date) {
    await this.prisma.whatsAppConversation.update({ where: { id: conversation.id }, data: { lastMessageAt: at, lastMessagePreview: previewOf(text) } });
    this.publishUpdate(conversation.assignedStaffId, conversation.id);
  }

  /** The one conversation for a phone number (made on the first message). */
  private async conversationFor(phone: string, profileName: string | null): Promise<WhatsAppConversation> {
    const existing = await this.prisma.whatsAppConversation.findUnique({ where: { phone } });
    if (existing) return existing;
    try {
      return await this.prisma.whatsAppConversation.create({
        data: { phone, profileName, status: 'open', openedAt: this.clock.now() },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });
      }
      throw error;
    }
  }

  /** The record this number belongs to: a job seeker first, then a business, then a referral partner. */
  async matchByPhone(phone: string): Promise<Subject | null> {
    const values = mobileLookupValues(phone);
    const seeker = await this.prisma.jobSeeker.findFirst({
      where: { anonymisedAt: null, OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] },
      orderBy: { createdAt: 'desc' },
      select: { id: true, code: true, name: true },
    });
    if (seeker) return { type: 'job_seeker', ...seeker };
    const business = await this.prisma.business.findFirst({
      where: { anonymisedAt: null, OR: [{ phone: { in: values } }, { contactWhatsAppPhone: { in: values } }] },
      orderBy: { createdAt: 'desc' },
      select: { id: true, code: true, name: true },
    });
    if (business) return { type: 'business', ...business };
    const partner = await this.prisma.referral.findFirst({
      where: { anonymisedAt: null, OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] },
      orderBy: { createdAt: 'desc' },
      select: { id: true, code: true, name: true },
    });
    if (partner) return { type: 'referral', ...partner };
    // Owner, 21 Dec 2026: a saved extra number (a business's manager or partner, a job seeker's family) is that record.
    for (const owner of await extraNumberOwners(this.prisma, phone)) {
      const where = { id: owner.subjectId, anonymisedAt: null };
      const select = { id: true, code: true, name: true };
      const row = owner.subjectType === 'job_seeker' ? await this.prisma.jobSeeker.findFirst({ where, select }) : await this.prisma.business.findFirst({ where, select });
      if (row) return { type: owner.subjectType, ...row };
    }
    return null;
  }

  /**
   * Hands the conversation to an agent (rev 202, like missed calls; owner
   * decision 9 Dec 2026): the person's own agent KEEPS it, on shift or not
   * (it shows in their dashboard when they sign in). Only when the own agent
   * is gone (not an active call agent) or on a leave day does it go to the
   * on-shift agent with the fewest open items (that item only). With nobody
   * on shift and no own agent it still goes to the active call agent with the
   * fewest open items; it stays unassigned only with no call agent at all.
   * When the agent it lands with is not on shift, an inbound message gets the
   * "an agent will call you when our next shift starts" reply.
   */
  private async assign(conversation: WhatsAppConversation, now: Date, options: { allowAutoReply: boolean; agents?: LeadAgent[]; /** A new message from the person just arrived. */ inbound?: boolean; /** The sweep, inside the morning share-out wait. */ morning?: boolean }) {
    const agents = options.agents ?? (await this.leadAgentsAt(now));
    const allTo = await this.switches?.allChatsTo();
    if (allTo) return this.assignUnderSwitch(conversation, allTo, now, Boolean(options.inbound));
    const current = conversation.assignedStaffId ? agents.find((a) => a.id === conversation.assignedStaffId) : undefined;
    if (current?.onShift) {
      // A new message on a chat the agent already holds: their list refreshes at once too (review, 17 Dec 2026).
      if (options.inbound) this.live?.publish(current.id, 'work_assigned', { kind: 'whatsapp' });
      return conversation;
    }
    // A Team Lead's choice ("manual") or an agent's own "take" stays while that agent is working that day.
    if (current && !current.onLeave && (conversation.assignmentReason === 'manual' || conversation.assignmentReason === 'taken')) return conversation;
    const own = await ownAgentsOf(this.prisma, conversation.subjectType, conversation.subjectId);
    // A chat the software gave to someone who has since logged out (or whose shift is over), with no reply from an agent,
    // goes back to waiting for the next share-out (owner, 19 Dec 2026).
    const backToWaiting = Boolean(conversation.assignedStaffId) && !current?.onShift && AUTO_REASONS.has(conversation.assignmentReason ?? '')
      && !(await this.prisma.whatsAppMessage.findFirst({ where: { conversationId: conversation.id, direction: 'out', sentByStaffId: { not: null }, createdAt: { gte: conversation.assignedAt ?? conversation.openedAt } }, select: { id: true } }));
    const fromPool = !conversation.assignedStaffId || backToWaiting;
    const pick = pickLeadAgent(agents, own, { skipOwner: Boolean(conversation.escalatedFromStaffId), keepId: conversation.assignedStaffId, fromPool, morning: options.morning });
    if (!pick && backToWaiting) {
      const released = await this.prisma.whatsAppConversation.update({
        where: { id: conversation.id },
        data: { assignedStaffId: null, assignedAt: null, assignmentReason: null, ownerWaitSeconds: 0, ownerWaitCountedAt: null },
      });
      this.publishUpdate(conversation.assignedStaffId, conversation.id);
      return released;
    }
    if (pick) {
      const picked = agents.find((a) => a.id === pick.staffId);
      let result = conversation;
      if (conversation.assignedStaffId !== pick.staffId) {
        result = await this.prisma.whatsAppConversation.update({
          where: { id: conversation.id },
          data: {
            assignedStaffId: pick.staffId,
            assignedAt: now,
            assignmentReason: pick.reason,
            // A new holder starts a new owner clock.
            ownerWaitSeconds: 0,
            ownerWaitCountedAt: now,
          },
        });
        if (picked) {
          picked.openItems += 1;
          if (pick.reason === 'morning_share') picked.morningGiven = (picked.morningGiven ?? 0) + 1;
          // Later than anyone's last, so several chats handed out together keep the turn order (review).
          const latest = Math.max(now.getTime(), ...agents.map((a) => (a.lastAssignedAt ? a.lastAssignedAt.getTime() + 1 : 0)));
          picked.lastAssignedAt = new Date(latest);
        }
        // Their WhatsApp list updates by itself (owner, 17 Dec 2026).
        this.live?.publish(pick.staffId, 'work_assigned', { kind: 'whatsapp' });
      }
      if (picked && !picked.onShift && options.allowAutoReply && (!result.autoReplyAt || now.getTime() - result.autoReplyAt.getTime() >= AUTO_REPLY_GAP_MS)) {
        await this.sendAutoReply(result, now);
      }
      return result;
    }
    if (options.allowAutoReply && (!conversation.autoReplyAt || now.getTime() - conversation.autoReplyAt.getTime() >= AUTO_REPLY_GAP_MS)) {
      await this.sendAutoReply(conversation, now);
    }
    return conversation;
  }

  /**
   * "All WhatsApp chats to" (owner, 23, 24 and 28 Dec 2026). A call agent gets only the chat of a person they were on a call
   * with (see callAgentHolders). Everything else goes to the chosen accounts. A chat set by hand after the switch stays
   * (keptByHand). Nothing is sent to the person.
   */
  private async assignUnderSwitch(conversation: WhatsAppConversation, allTo: { staffIds: string[]; since: Date }, now: Date, inbound: boolean) {
    if (this.keptByHand(conversation, allTo)) return this.assignToChosen(conversation, allTo, now, inbound);
    const holder = (await callAgentHolders(this.prisma, [conversation])).get(conversation.id);
    if (!holder) return this.assignToChosen(conversation, allTo, now, inbound);
    if (conversation.assignedStaffId === holder) {
      if (inbound) this.live?.publish(holder, 'work_assigned', { kind: 'whatsapp' });
      return conversation;
    }
    const updated = await this.prisma.whatsAppConversation.update({
      where: { id: conversation.id },
      data: { assignedStaffId: holder, assignedAt: now, assignmentReason: 'own_agent', ownerWaitSeconds: 0, ownerWaitCountedAt: now, escalatedAt: null, escalatedFromStaffId: null },
    });
    this.live?.publish(holder, 'work_assigned', { kind: 'whatsapp' });
    if (conversation.assignedStaffId) this.publishUpdate(conversation.assignedStaffId, conversation.id);
    return updated;
  }

  /**
   * A chat a senior handed to somebody else ("manual") or an agent took ("taken") after the switch was set stays put.
   * "manual" with a chosen account is how the switch itself records its moves, so that one can still go to a call agent
   * who holds the person.
   */
  private keptByHand(c: Pick<WhatsAppConversation, 'assignedStaffId' | 'assignmentReason' | 'assignedAt'>, allTo: { staffIds: string[]; since: Date }): boolean {
    if (!c.assignedStaffId || !c.assignedAt || c.assignedAt < allTo.since) return false;
    if (c.assignmentReason === 'taken') return true;
    return c.assignmentReason === 'manual' && !allTo.staffIds.includes(c.assignedStaffId);
  }

  /**
   * "All WhatsApp chats to" (owner, 22 Dec 2026): a chat goes to one of the chosen call agents, the one holding the fewest
   * open chats (an owner account too, logged in or not). One of them already holding it keeps it. A chat a senior handed
   * to somebody else, or an agent took, after the switch was set stays there. Recorded as 'manual': the CEO chose it.
   */
  private async assignToChosen(conversation: WhatsAppConversation, allTo: { staffIds: string[]; since: Date }, now: Date, inbound: boolean) {
    const holder = conversation.assignedStaffId;
    const byHand = conversation.assignmentReason === 'manual' || conversation.assignmentReason === 'taken';
    if (holder && (allTo.staffIds.includes(holder) || (byHand && conversation.assignedAt && conversation.assignedAt >= allTo.since))) {
      if (inbound) this.live?.publish(holder, 'work_assigned', { kind: 'whatsapp' });
      return conversation;
    }
    const [next] = await this.fewestOpenFirst(allTo.staffIds);
    const updated = await this.prisma.whatsAppConversation.update({
      where: { id: conversation.id },
      data: { assignedStaffId: next.id, assignedAt: now, assignmentReason: 'manual', ownerWaitSeconds: 0, ownerWaitCountedAt: now },
    });
    this.live?.publish(next.id, 'work_assigned', { kind: 'whatsapp' });
    if (holder) this.publishUpdate(holder, conversation.id);
    return updated;
  }

  private async fewestOpenFirst(staffIds: string[]): Promise<Array<{ id: string; open: number }>> {
    const groups = await this.prisma.whatsAppConversation.groupBy({ by: ['assignedStaffId'], where: { assignedStaffId: { in: staffIds }, status: 'open' }, _count: { _all: true } });
    return staffIds
      .map((id) => ({ id, open: groups.find((g) => g.assignedStaffId === id)?._count._all ?? 0 }))
      .sort((a, b) => a.open - b.open);
  }

  /**
   * The sweep's part of "All WhatsApp chats to" (owner, 23, 24 and 28 Dec 2026). A chat of a person a call agent was on a
   * call with stays with / goes to that agent (see callAgentHolders), even from a chosen account. Everything else, also a
   * call agent's own_agent chat or profile with no such call, goes to the chosen accounts, shared equally. A chat moved to
   * a call agent is recorded as own_agent. Chats a senior or an agent set by hand after the switch stay. Nothing is sent to
   * the people, and nobody's phone calls or records move. Returns how many moved.
   */
  private async moveAllChats(now: Date): Promise<number> {
    const allTo = await this.switches?.allChatsTo();
    if (!allTo) return 0;
    const open = await this.prisma.whatsAppConversation.findMany({
      where: { AND: [{ status: 'open' }, await notBannedChat(this.prisma)] },
      select: { id: true, phone: true, subjectType: true, subjectId: true, assignedStaffId: true, assignmentReason: true, assignedAt: true },
      orderBy: [{ lastInboundAt: 'desc' }, { id: 'asc' }],
    });
    const movable = open.filter((c) => !this.keptByHand(c, allTo));
    if (movable.length === 0) return 0;
    const holders = await callAgentHolders(this.prisma, movable);
    const toHolder = new Map<string, string[]>();
    const rows: Array<{ id: string; assignedStaffId: string | null }> = [];
    const leavingChosen = new Map<string, number>();
    for (const c of movable) {
      const holder = holders.get(c.id);
      if (holder) {
        if (c.assignedStaffId === holder) continue;
        toHolder.set(holder, [...(toHolder.get(holder) ?? []), c.id]);
        rows.push({ id: c.id, assignedStaffId: c.assignedStaffId });
        if (c.assignedStaffId && allTo.staffIds.includes(c.assignedStaffId)) leavingChosen.set(c.assignedStaffId, (leavingChosen.get(c.assignedStaffId) ?? 0) + 1);
      } else if (!c.assignedStaffId || !allTo.staffIds.includes(c.assignedStaffId)) {
        rows.push({ id: c.id, assignedStaffId: c.assignedStaffId });
      }
    }
    if (rows.length === 0) return 0;
    const handed = new Set([...toHolder.values()].flat());
    const targets = await this.fewestOpenFirst(allTo.staffIds);
    for (const t of targets) t.open = Math.max(0, t.open - (leavingChosen.get(t.id) ?? 0));
    const given = new Map<string, string[]>(targets.map((t) => [t.id, []]));
    for (const row of rows) {
      if (handed.has(row.id)) continue;
      const next = targets.reduce((least, t) => (t.open < least.open ? t : least));
      next.open += 1;
      given.get(next.id)!.push(row.id);
    }
    let moved = 0;
    const move = async (staffId: string, ids: string[], reason: 'manual' | 'own_agent') => {
      for (let i = 0; i < ids.length; i += 200) {
        const done = await this.prisma.whatsAppConversation.updateMany({
          where: { id: { in: ids.slice(i, i + 200) }, status: 'open' },
          data: { assignedStaffId: staffId, assignedAt: now, assignmentReason: reason, ownerWaitSeconds: 0, ownerWaitCountedAt: now, escalatedAt: null, escalatedFromStaffId: null },
        });
        moved += done.count;
      }
      if (ids.length > 0) this.live?.publish(staffId, 'work_assigned', { kind: 'whatsapp' });
    };
    for (const [staffId, ids] of given) await move(staffId, ids, 'manual');
    for (const [staffId, ids] of toHolder) await move(staffId, ids, 'own_agent');
    // The agents who held them: their lists refresh once, not once per chat.
    for (const holder of new Set(rows.map((r) => r.assignedStaffId))) if (holder) this.live?.publish(holder, 'work_assigned', { kind: 'whatsapp' });
    const before: Record<string, number> = {};
    for (const r of rows) before[r.assignedStaffId ?? 'nobody'] = (before[r.assignedStaffId ?? 'nobody'] ?? 0) + 1;
    const after: Record<string, number> = Object.fromEntries([...given].map(([id, ids]) => [id, ids.length]));
    for (const [id, ids] of toHolder) after[id] = (after[id] ?? 0) + ids.length;
    await this.audit.log({
      actorId: allTo.setBy ?? 'system',
      action: 'whatsapp.all_chats_moved',
      entityType: 'runtime_switch',
      entityCode: 'all_chats_to',
      before,
      after,
    });
    return moved;
  }

  /**
   * Morning share-out (owner, 19 Dec 2026). Until the company shift start + MORNING_SHARE_WAIT_MINUTES, each day agent
   * (active call agent, not on leave, not an owner account) takes at most his share of the waiting chats; after that
   * whatever still waits goes in turn to whoever is logged in. Marks `poolFull` on the agents; `refresh()` re-marks
   * them after each hand-out.
   */
  private async morningShareState(agents: LeadAgent[], now: Date): Promise<{ morning: boolean; refresh: () => void }> {
    const policy = await this.pricing.current();
    const start = shiftStartOn(now, shiftFor(null, policy));
    const dayStart = new Date(`${istDateKey(now.getTime())}T00:00:00+05:30`);
    const morning = now.getTime() < start.getTime() + MORNING_SHARE_WAIT_MINUTES * 60_000;
    const dayAgents = agents.filter((a) => !a.ownerAccount && !a.onLeave && takesChats(a.workQueue));
    if (!morning) {
      for (const a of agents) a.poolFull = false;
      return { morning, refresh: () => undefined };
    }
    const [waiting, given] = await Promise.all([
      this.prisma.whatsAppConversation.count({ where: { AND: [{ status: 'open', assignedStaffId: null }, await notBannedChat(this.prisma)] } }),
      this.prisma.whatsAppConversation.groupBy({ by: ['assignedStaffId'], where: { assignmentReason: 'morning_share', assignedAt: { gte: dayStart } }, _count: { _all: true } }),
    ]);
    for (const a of agents) a.morningGiven = given.find((g) => g.assignedStaffId === a.id)?._count._all ?? 0;
    const handedOut = given.reduce((t, g) => t + g._count._all, 0);
    const quota = morningShare(waiting, handedOut, dayAgents.length);
    const refresh = () => {
      for (const a of agents) a.poolFull = (a.morningGiven ?? 0) >= quota;
    };
    refresh();
    return { morning, refresh };
  }

  /**
   * Switch night_reply: a person who WROTE to us outside office hours (Mon-Sat 9 AM-7 PM IST) gets one plain-text message
   * saying our hours and that we will call back. Never a template (it needs the free-text path, which is open because they
   * just wrote); at most one per person per night; never to a number with a messaging block; and none when automatic
   * messages are switched off. Returns true when the message went (so the off-shift reply is not sent as well).
   */
  private async maybeNightReply(conversation: WhatsAppConversation, now: Date): Promise<boolean> {
    try {
      if (!this.switches || !(await this.switches.isOn('night_reply')) || !(await this.switches.isOn('auto_messages'))) return false;
      const nightStart = nightStartOf(now);
      if (!nightStart || !this.provider.sendTextMessage) return false;
      if (await this.messaging.messagingBlocked(conversation.subjectType, conversation.subjectId)) return false;
      if (await this.leadCalls.messagesBlockedOnNumber(conversation.phone)) return false;
      const already = await this.prisma.whatsAppMessage.findFirst({
        where: { conversationId: conversation.id, direction: 'out', templateName: NIGHT_REPLY_TEMPLATE_NAME, createdAt: { gte: nightStart } },
        select: { id: true },
      });
      if (already) return false;
      const result = await runWithOutboxSubject(outboxSubjectOf(conversation), () => this.provider.sendTextMessage!(conversation.phone, NIGHT_REPLY_TEXT));
      await this.prisma.whatsAppMessage.create({
        data: {
          conversationId: conversation.id,
          direction: 'out',
          kind: 'auto',
          body: NIGHT_REPLY_TEXT,
          templateName: NIGHT_REPLY_TEMPLATE_NAME,
          providerMessageId: result.status === 'sent' && result.messageId ? result.messageId : null,
          status: result.status,
          errorCode: result.status === 'failed' ? result.errorCode ?? null : null,
          createdAt: now,
        },
      });
      await this.prisma.whatsAppConversation.update({
        where: { id: conversation.id },
        data: { autoReplyAt: now, lastOutboundAt: result.status === 'sent' ? now : conversation.lastOutboundAt, lastMessageAt: now, lastMessagePreview: previewOf(NIGHT_REPLY_TEXT) },
      });
      return result.status === 'sent';
    } catch (error) {
      this.logger.warn(`Night reply for ${conversation.id} did not go: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  /** The off-shift reply ("…an agent will call you when our next shift starts"). Free text inside the window (they just wrote), the template otherwise. */
  private async sendAutoReply(conversation: WhatsAppConversation, now: Date) {
    // An automatic message: never to a person with a wrong number / do not call block.
    if (await this.messaging.messagingBlocked(conversation.subjectType, conversation.subjectId)) return;
    if (await this.leadCalls.messagesBlockedOnNumber(conversation.phone)) return;
    const text = renderTemplate('whatsapp_off_shift_reply');
    const result = await runWithOutboxSubject(outboxSubjectOf(conversation), () =>
      this.provider.sendTextMessage
        ? this.provider.sendTextMessage(conversation.phone, text)
        : this.provider.sendTemplateMessage(conversation.phone, 'whatsapp_off_shift_reply', {}),
    );
    await this.prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: 'out',
        kind: 'auto',
        body: text,
        templateName: 'whatsapp_off_shift_reply',
        providerMessageId: result.status === 'sent' && result.messageId ? result.messageId : null,
        status: result.status,
        errorCode: result.status === 'failed' ? result.errorCode ?? null : null,
        createdAt: now,
      },
    });
    await this.prisma.whatsAppConversation.update({
      where: { id: conversation.id },
      data: { autoReplyAt: now, lastOutboundAt: result.status === 'sent' ? now : conversation.lastOutboundAt, lastMessageAt: now, lastMessagePreview: previewOf(text) },
    });
    this.publishUpdate(conversation.assignedStaffId, conversation.id);
  }

  // ------------------------------------------------------------------ sweep

  /**
   * Owner, 25 Dec 2026: the agent who talks to a person keeps that person's chat. The call save already does this at the moment
   * a call is answered; this is the safety net for every other way a call can be saved (the browser phone reports "answered"
   * first, the report arrives twice, a record made by hand) so no spoken-to chat stays with the holding account. It looks at the
   * answered calls of the last 40 minutes, oldest first (the first speaker keeps), and is safe to run again and again: a chat
   * already held by the agent, or by a call agent who spoke first, is left alone.
   */
  async sweepChatsFollowingCalls(now: Date = this.clock.now()): Promise<{ looked: number; moved: number }> {
    const since = new Date(now.getTime() - 40 * 60_000);
    const calls = await this.prisma.callRecord.findMany({
      where: { answered: true, staffId: { not: null }, updatedAt: { gte: since } },
      orderBy: { startedAt: 'asc' },
      take: 300,
      select: { staffId: true, subjectType: true, subjectId: true, extraNumberId: true, dialledPhoneEncrypted: true },
    });
    let moved = 0;
    for (const call of calls) {
      const phones: (string | null)[] = [];
      if (call.dialledPhoneEncrypted) {
        try { phones.push(decryptDialledNumber(call.dialledPhoneEncrypted)); } catch { /* not readable: the record is enough */ }
      }
      if (call.extraNumberId) {
        phones.push((await this.prisma.extraContactNumber.findUnique({ where: { id: call.extraNumberId }, select: { phone: true } }))?.phone ?? null);
      }
      const subject = call.extraNumberId ? undefined : { type: call.subjectType, id: call.subjectId };
      const result = await chatFollowsCall(this.prisma, { staffId: call.staffId, phones, subject }, now, this.live);
      if (result) moved += 1;
    }
    return { looked: calls.length, moved };
  }

  /**
   * Every couple of minutes: link new leads that have since been registered,
   * hand out waiting conversations and partner leads to agents on shift,
   * count working waiting time and ring the Team Lead / Manager bells.
   */
  async sweep(now: Date = this.clock.now()) {
    const agents = await this.leadAgentsAt(now);
    const anyOnShift = agents.some((a) => a.onShift);
    const share = await this.morningShareState(agents, now);
    let matched = 0;
    let assigned = await this.moveAllChats(now);
    let leadsAssigned = 0;
    let teamLeadBells = 0;
    let managerBells = 0;
    let escalated = 0;

    // 23 Dec 2026: a banned person's chat is handed to no agent.
    const open = await this.prisma.whatsAppConversation.findMany({
      where: { AND: [{ status: 'open' }, await notBannedChat(this.prisma)] },
      orderBy: [{ waitingSince: 'asc' }, { openedAt: 'asc' }],
      take: 500,
    });
    for (let conversation of open) {
      if (!conversation.subjectId) {
        const subject = await this.matchByPhone(conversation.phone);
        if (subject) {
          conversation = await this.prisma.whatsAppConversation.update({
            where: { id: conversation.id },
            data: { subjectType: subject.type, subjectId: subject.id },
          });
          matched += 1;
        }
      }
      const before = conversation.assignedStaffId;
      const holderOnShift = before ? agents.some((a) => a.id === before && a.onShift) : false;
      if (!holderOnShift && (conversation.waitingSince || !before)) {
        conversation = await this.assign(conversation, now, { allowAutoReply: false, agents, morning: share.morning });
        share.refresh();
        if (conversation.assignedStaffId !== before) assigned += 1;
      }
      if (conversation.waitingSince) {
        const from = (conversation.waitCountedAt ?? conversation.waitingSince).getTime();
        const step = anyOnShift ? Math.min(MAX_WAIT_STEP_SECONDS, Math.max(0, Math.floor((now.getTime() - from) / 1000))) : 0;
        const waited = conversation.waitingWorkSeconds + step;
        const bells = await this.escalate(conversation, waited, now);
        teamLeadBells += bells.teamLead ? 1 : 0;
        managerBells += bells.manager ? 1 : 0;
        await this.prisma.whatsAppConversation.update({
          where: { id: conversation.id },
          data: {
            waitingWorkSeconds: waited,
            waitCountedAt: now,
            teamLeadAlertedAt: bells.teamLead ? now : conversation.teamLeadAlertedAt,
            managerAlertedAt: bells.manager ? now : conversation.managerAlertedAt,
          },
        });
        // 9 Dec 2026: an owner-assigned message untouched for 2 working hours rings the Team Lead once; it never moves by itself.
        if (await this.ownerClockAndEscalate('conversation', conversation, agents, now)) escalated += 1;
      }
    }

    // Referral partners' leads (share link page and the app's "Send a lead"): same rule
    // (the partner's assigned or registering agent if on shift).
    const appLeadsPicked = await pickUpAppLeads(this.prisma, now);
    const leads = await this.prisma.referralLead.findMany({
      where: { status: 'open', assignedStaffId: null },
      orderBy: { createdAt: 'asc' },
      take: 500,
      select: { id: true, assignedStaffId: true, referralId: true, customerLeadId: true },
    });
    for (const lead of leads) {
      const own = await ownAgentsOf(this.prisma, 'referral', lead.referralId);
      const pick = pickLeadAgent(agents, own, { queue: 'calls' });
      if (!pick) continue;
      const done = await this.prisma.referralLead.updateMany({
        where: { id: lead.id, assignedStaffId: null, status: 'open' },
        data: { assignedStaffId: pick.staffId, assignedAt: now, assignmentReason: pick.reason, ownerWaitSeconds: 0, ownerWaitCountedAt: now },
      });
      if (done.count > 0) {
        leadsAssigned += 1;
        await markAppLeadContacted(this.prisma, lead.customerLeadId);
        const agent = agents.find((a) => a.id === pick.staffId);
        if (agent) {
          agent.openItems += 1;
          agent.lastAssignedAt = now;
        }
      }
    }
    const leadFollowUp = await this.followUpLeads(agents, anyOnShift, now);
    escalated += leadFollowUp.escalated;
    return { open: open.length, matched, assigned, leadsAssigned, appLeadsPicked, escalated, leadsMoved: leadFollowUp.moved, leadBells: leadFollowUp.bells, teamLeadBells, managerBells, anyOnShift };
  }

  /**
   * Owner decision 9 Dec 2026: an item that went to its owner (reason own_agent) is NEVER moved by the
   * sweep. When it is still untouched (no agent reply, or no first call for a partner's lead) after 2
   * working hours of the owner's shift time, the owner's Team Lead gets one info bell and the item is
   * marked "waiting too long" (`escalatedAt`; `escalatedFromStaffId` stays empty) so the Team Lead
   * overview shows it and he can reassign it by hand. The clock counts only while the holder's shift
   * hours run (signed in or not, never on a leave day). Returns true when the bell went out.
   */
  private async ownerClockAndEscalate(
    kind: 'conversation' | 'lead',
    item: {
      id: string;
      assignedStaffId: string | null;
      assignedAt: Date | null;
      assignmentReason: string | null;
      escalatedAt: Date | null;
      ownerWaitSeconds: number;
      ownerWaitCountedAt: Date | null;
      waitingSince?: Date | null;
      createdAt?: Date;
      name?: string;
    },
    agents: LeadAgent[],
    now: Date,
  ): Promise<boolean> {
    if (item.assignmentReason !== 'own_agent' || !item.assignedStaffId || item.escalatedAt) return false;
    const holder = agents.find((a) => a.id === item.assignedStaffId);
    const started = Math.max(item.assignedAt?.getTime() ?? 0, (kind === 'conversation' ? item.waitingSince : item.createdAt)?.getTime() ?? 0);
    const from = (item.ownerWaitCountedAt ?? new Date(started)).getTime();
    const step = holder?.inShiftWindow ? Math.min(MAX_WAIT_STEP_SECONDS, Math.max(0, Math.floor((now.getTime() - from) / 1000))) : 0;
    const waited = item.ownerWaitSeconds + step;
    const table = (kind === 'conversation' ? this.prisma.whatsAppConversation : this.prisma.referralLead) as typeof this.prisma.referralLead;
    if (waited < OWNER_ESCALATION_SECONDS) {
      await table.updateMany({
        where: { id: item.id, assignedStaffId: item.assignedStaffId },
        data: { ownerWaitSeconds: waited, ownerWaitCountedAt: now },
      });
      return false;
    }
    // Mark it once; the owner stays. The conditional update makes a repeated sweep a no-op.
    const marked = await table.updateMany({
      where: { id: item.id, assignedStaffId: item.assignedStaffId, escalatedAt: null },
      data: { escalatedAt: now, ownerWaitSeconds: waited, ownerWaitCountedAt: now },
    });
    if (marked.count === 0) return false;
    const owner = await this.prisma.staff.findUnique({ where: { id: item.assignedStaffId }, select: { code: true, name: true } });
    const ownerName = owner ? `${owner.code} ${owner.name}` : 'the agent';
    const who = kind === 'conversation' ? await this.displayName(item as unknown as WhatsAppConversation) : (item.name ?? 'Partner lead');
    const chain = await this.scope.chainOf(item.assignedStaffId);
    const recipients = chain.teamLead
      ? [chain.teamLead.id]
      : (await this.prisma.staff.findMany({ where: { role: 'team_lead', status: 'active' }, select: { id: true } })).map((r) => r.id);
    const bellKind = kind === 'conversation' ? ESCALATED_NOTIFICATION_KIND : LEAD_ESCALATED_NOTIFICATION_KIND;
    for (const recipientStaffId of recipients) {
      await this.notifications.open({
        recipientStaffId,
        kind: bellKind,
        title: `${kind === 'conversation' ? 'WhatsApp' : 'Partner lead'} waiting too long (2 hours) · ${who}`,
        body: `Still with ${ownerName}, nobody has touched it in 2 working hours. It has not moved; reassign it if you want.`,
        link: notificationLink('team_lead', bellKind),
        subjectType: kind === 'conversation' ? CONVERSATION_SUBJECT : REFERRAL_LEAD_SUBJECT,
        subjectId: item.id,
      }, now);
    }
    return true;
  }

  /** Team Lead bell after 15 working minutes unanswered, the Manager after 2 hours. */
  private async escalate(conversation: WhatsAppConversation, waitedSeconds: number, now: Date) {
    return this.escalateItem(conversation, waitedSeconds, now, {
      kind: WAITING_NOTIFICATION_KIND,
      subjectType: CONVERSATION_SUBJECT,
      who: await this.displayName(conversation),
      what: 'WhatsApp unanswered',
    });
  }

  /** The same bells for anything that waits (a conversation, a partner's lead). */
  private async escalateItem(
    item: { id: string; assignedStaffId: string | null; teamLeadAlertedAt: Date | null; managerAlertedAt: Date | null },
    waitedSeconds: number,
    now: Date,
    opts: { kind: typeof WAITING_NOTIFICATION_KIND | typeof LEAD_WAITING_NOTIFICATION_KIND; subjectType: string; who: string; what: string },
  ) {
    const result = { teamLead: false, manager: false };
    const wantTeamLead = waitedSeconds >= TEAM_LEAD_ALERT_SECONDS && !item.teamLeadAlertedAt;
    const wantManager = waitedSeconds >= MANAGER_ALERT_SECONDS && !item.managerAlertedAt;
    if (!wantTeamLead && !wantManager) return result;
    const chain = item.assignedStaffId ? await this.scope.chainOf(item.assignedStaffId) : null;
    const holder = item.assignedStaffId
      ? await this.prisma.staff.findUnique({ where: { id: item.assignedStaffId }, select: { code: true, name: true } })
      : null;
    const body = holder ? `With ${holder.code} ${holder.name}` : 'Not assigned: nobody on shift took it yet';
    const ring = async (role: 'team_lead' | 'manager', boss: { id: string } | null | undefined, title: string) => {
      const recipients = boss
        ? [boss.id]
        : (await this.prisma.staff.findMany({ where: { role, status: 'active' }, select: { id: true } })).map((r) => r.id);
      for (const recipientStaffId of recipients) {
        await this.notifications.open({
          recipientStaffId,
          kind: opts.kind,
          title,
          body,
          link: notificationLink(role, opts.kind),
          subjectType: opts.subjectType,
          subjectId: item.id,
        }, now);
      }
      return recipients.length > 0;
    };
    if (wantTeamLead) result.teamLead = await ring('team_lead', chain?.teamLead, `${opts.what} 15 min · ${opts.who}`);
    if (wantManager) result.manager = await ring('manager', chain?.manager, `${opts.what} 2 hours · ${opts.who}`);
    return result;
  }

  /**
   * Partner leads (21 Nov review S8): one whose agent went off shift (or on
   * leave) moves to an agent on shift, like a waiting conversation; until the
   * first call it counts working waiting time and rings the Team Lead after 15
   * minutes, the Manager after 2 hours.
   */
  private async followUpLeads(agents: LeadAgent[], anyOnShift: boolean, now: Date) {
    let moved = 0;
    let bells = 0;
    let escalated = 0;
    const leads = await this.prisma.referralLead.findMany({
      where: { status: 'open' },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    for (let lead of leads) {
      const holder = lead.assignedStaffId ? agents.find((a) => a.id === lead.assignedStaffId) : undefined;
      // The owner keeps a lead off shift (9 Dec 2026); it moves only when the holder is gone, on a leave day or an escalated holder went off shift.
      const holderStays = Boolean(holder) && !holder!.onLeave && (holder!.onShift || lead.assignmentReason === 'manual' || lead.assignmentReason === 'taken');
      if (lead.assignedStaffId && !holderStays && !lead.firstCalledAt) {
        const own = await ownAgentsOf(this.prisma, 'referral', lead.referralId);
        const pick = pickLeadAgent(agents, own, { skipOwner: Boolean(lead.escalatedFromStaffId), keepId: lead.assignedStaffId, queue: 'calls' });
        if (pick && pick.staffId !== lead.assignedStaffId) {
          lead = await this.prisma.referralLead.update({
            where: { id: lead.id },
            data: { assignedStaffId: pick.staffId, assignedAt: now, assignmentReason: pick.reason, ownerWaitSeconds: 0, ownerWaitCountedAt: now },
          });
          moved += 1;
          const agent = agents.find((a) => a.id === pick.staffId);
          if (agent) {
            agent.openItems += 1;
            agent.lastAssignedAt = now;
          }
        }
      }
      if (lead.firstCalledAt) continue;
      const from = (lead.waitCountedAt ?? lead.createdAt).getTime();
      const step = anyOnShift ? Math.min(MAX_WAIT_STEP_SECONDS, Math.max(0, Math.floor((now.getTime() - from) / 1000))) : 0;
      const waited = lead.waitingWorkSeconds + step;
      const rang = await this.escalateItem(lead, waited, now, {
        kind: LEAD_WAITING_NOTIFICATION_KIND,
        subjectType: REFERRAL_LEAD_SUBJECT,
        who: lead.name,
        what: 'Partner lead not called',
      });
      bells += (rang.teamLead ? 1 : 0) + (rang.manager ? 1 : 0);
      await this.prisma.referralLead.update({
        where: { id: lead.id },
        data: {
          waitingWorkSeconds: waited,
          waitCountedAt: now,
          teamLeadAlertedAt: rang.teamLead ? now : lead.teamLeadAlertedAt,
          managerAlertedAt: rang.manager ? now : lead.managerAlertedAt,
        },
      });
      if (await this.ownerClockAndEscalate('lead', lead, agents, now)) escalated += 1;
    }
    return { moved, bells, escalated };
  }

  /** A lead was called or closed: its wait stops and its bells clear. */
  async leadHandled(leadId: string, byStaffId: string, reason: string, now: Date = this.clock.now()) {
    await this.notifications.clear({ kind: LEAD_WAITING_NOTIFICATION_KIND, subjectType: REFERRAL_LEAD_SUBJECT, subjectId: leadId }, { byStaffId, reason }, now);
  }

  /** Call a partner's lead (the number never reaches the screen); the first call stops its wait. */
  async callLead(actor: InboxActor, leadId: string) {
    const lead = typeof leadId === 'string' && leadId.length <= 64 ? await this.prisma.referralLead.findUnique({ where: { id: leadId } }) : null;
    if (!lead || lead.status !== 'open' || lead.assignedStaffId !== actor.id) throw new NotFoundException('Lead not found');
    const placed = await this.leadCalls.call(actor, lead.phone, { type: REFERRAL_LEAD_SUBJECT, id: lead.id });
    const now = this.clock.now();
    await this.prisma.referralLead.updateMany({ where: { id: lead.id, firstCalledAt: null }, data: { firstCalledAt: now, escalatedAt: null } });
    await this.leadHandled(lead.id, actor.id, 'called', now);
    return placed;
  }

  /** Register a partner's lead: name, "referred by" and a prefill reference for the number (never the number). */
  async leadRegistrationPrefill(actor: InboxActor, leadId: string) {
    const lead = typeof leadId === 'string' && leadId.length <= 64 ? await this.prisma.referralLead.findUnique({ where: { id: leadId } }) : null;
    if (!lead || lead.status !== 'open' || lead.assignedStaffId !== actor.id) throw new NotFoundException('Lead not found');
    const partner = await this.prisma.referral.findUnique({ where: { id: lead.referralId }, select: { id: true, code: true, name: true } });
    return {
      name: lead.name,
      heardFrom: 'referral_partner',
      referredBy: partner,
      lookingFor: lead.lookingFor,
      maskedPhone: shownNumber(lead.phone),
      prefillRef: issueRegistrationPrefill(lead.phone, actor.id, this.clock.now()),
    };
  }

  // ------------------------------------------------------------------ staff screens

  /**
   * Assigned agents a Team Lead or Manager looks after (themselves and everyone under them).
   * A Manager also looks after the founders' owner agent accounts, which report straight to a
   * CEO and so sit in no Manager's tree: he sees and hands over their chats like the CEO
   * (owner decision 1 Dec, WhatsApp inbox only).
   */
  /**
   * Team Lead redesign (owner, 21 Dec 2026): what this morning's share-out did, for the "Overnight" line: how many
   * waiting chats and missed calls each agent in scope was given today (`assignmentReason = 'morning_share'`).
   * Counts and names only.
   */
  async morningShareToday(team: string[] | null, now: Date): Promise<{ chats: number; missedCalls: number; byAgent: Array<{ id: string; name: string; chats: number; missedCalls: number }> }> {
    const dayStart = istDayStart(now);
    const scope = team ? { in: team } : { not: null };
    const [chats, calls] = await Promise.all([
      this.prisma.whatsAppConversation.groupBy({ by: ['assignedStaffId'], where: { assignmentReason: 'morning_share', assignedAt: { gte: dayStart }, assignedStaffId: scope }, _count: { _all: true } }),
      this.prisma.callbackTask.groupBy({ by: ['assignedToStaffId'], where: { assignmentReason: 'morning_share', assignedAt: { gte: dayStart }, assignedToStaffId: scope }, _count: { _all: true } }),
    ]);
    const ids = [...new Set([...chats.map((c) => c.assignedStaffId), ...calls.map((c) => c.assignedToStaffId)].filter((id): id is string => Boolean(id)))];
    const names = ids.length ? await this.prisma.staff.findMany({ where: { id: { in: ids } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }) : [];
    const byAgent = names.map((n) => ({
      id: n.id,
      name: n.name,
      chats: chats.find((c) => c.assignedStaffId === n.id)?._count._all ?? 0,
      missedCalls: calls.find((c) => c.assignedToStaffId === n.id)?._count._all ?? 0,
    }));
    return { chats: byAgent.reduce((t, a) => t + a.chats, 0), missedCalls: byAgent.reduce((t, a) => t + a.missedCalls, 0), byAgent };
  }

  /**
   * Team Lead redesign (owner, 21 Dec 2026): the open chats waiting for an answer in a senior's scope (own team +
   * nobody's), oldest first, for the Today page. A lean read (one query + names), safe to poll; the caller works
   * out the 5 working minutes with the scorecard's office-time rule.
   */
  async waitingChats(actor: InboxActor): Promise<Array<{ id: string; name: string; waitingSince: Date; assignedStaffId: string | null; assignedAt: Date | null }>> {
    if (!OFFICE_ROLES.has(actor.role)) throw new ForbiddenException('Not allowed');
    const where = await this.visibleWhere(actor);
    const rows = await this.prisma.whatsAppConversation.findMany({
      where: { AND: [{ status: 'open', waitingSince: { not: null } }, where] },
      orderBy: { waitingSince: 'asc' },
      take: 200,
    });
    const out = [];
    for (const r of rows) out.push({ id: r.id, name: await this.displayName(r), waitingSince: r.waitingSince!, assignedStaffId: r.assignedStaffId, assignedAt: r.assignedAt });
    return out;
  }

  private async teamIds(actor: InboxActor): Promise<string[] | null> {
    if (actor.role === 'ceo') return null;
    const team = [actor.id, ...(await this.scope.peopleUnder(actor.id))];
    if (actor.role === 'manager') {
      const owners = await this.prisma.staff.findMany({ where: { isOwnerAccount: true }, select: { id: true } });
      for (const o of owners) if (!team.includes(o.id)) team.push(o.id);
    }
    return team;
  }

  private async visibleWhere(actor: InboxActor): Promise<Prisma.WhatsAppConversationWhereInput> {
    // 23 Dec 2026: the chats of a banned person are in no list, count or hand-out (notBannedChat).
    const hidden = await notBannedChat(this.prisma);
    // A call agent sees his own and the unassigned ones (to take one); never another agent's.
    if (actor.role === 'call_agent') return { AND: [{ OR: [{ assignedStaffId: actor.id }, { assignedStaffId: null }] }, hidden] };
    if (!OFFICE_ROLES.has(actor.role)) throw new ForbiddenException('Not allowed');
    const team = await this.teamIds(actor);
    if (!team) return hidden;
    return { AND: [{ OR: [{ assignedStaffId: null }, { assignedStaffId: { in: team } }] }, hidden] };
  }

  private async load(actor: InboxActor, id: string): Promise<WhatsAppConversation> {
    const row = typeof id === 'string' && id.length <= 64
      ? await this.prisma.whatsAppConversation.findFirst({ where: { AND: [{ id }, await this.visibleWhere(actor)] } })
      : null;
    if (!row) throw new NotFoundException('Conversation not found');
    return row;
  }

  /** Who may write in it: the agent it is assigned to, or a Team Lead / Manager over that agent, or the CEO. */
  private async assertCanAct(actor: InboxActor, conversation: WhatsAppConversation) {
    if (actor.role === 'call_agent') {
      if (conversation.assignedStaffId !== actor.id) {
        throw codedError(HttpStatus.FORBIDDEN, 'NOT_YOURS', 'This conversation is with another agent.');
      }
      return;
    }
    if (!OFFICE_ROLES.has(actor.role)) throw new ForbiddenException('Not allowed');
  }

  private async subjectOf(conversation: Pick<WhatsAppConversation, 'subjectType' | 'subjectId'>): Promise<Subject | null> {
    const { subjectType, subjectId } = conversation;
    if (!subjectType || !subjectId) return null;
    if (subjectType === 'job_seeker') {
      const row = await this.prisma.jobSeeker.findUnique({ where: { id: subjectId }, select: { id: true, code: true, name: true } });
      return row ? { type: 'job_seeker', ...row } : null;
    }
    if (subjectType === 'business') {
      const row = await this.prisma.business.findUnique({ where: { id: subjectId }, select: { id: true, code: true, name: true } });
      return row ? { type: 'business', ...row } : null;
    }
    if (subjectType === 'referral') {
      const row = await this.prisma.referral.findUnique({ where: { id: subjectId }, select: { id: true, code: true, name: true } });
      return row ? { type: 'referral', ...row } : null;
    }
    return null;
  }

  private async displayName(conversation: WhatsAppConversation): Promise<string> {
    const subject = await this.subjectOf(conversation);
    if (subject) return `${subject.name} (${subject.code})`;
    return conversation.profileName ? `${conversation.profileName} (new)` : `New contact ${shownNumber(conversation.phone)}`;
  }

  private windowOf(conversation: WhatsAppConversation, now: Date) {
    const endsAt = conversation.lastInboundAt ? new Date(conversation.lastInboundAt.getTime() + REPLY_WINDOW_MS) : null;
    return { windowOpen: Boolean(endsAt && endsAt > now), windowEndsAt: endsAt?.toISOString() ?? null };
  }

  /**
   * The records of many conversations at once: at most three lookups (job seekers, businesses, partners),
   * however many rows (inbox v2: the list used to look each one up on its own).
   */
  private async subjectsOf(rows: Array<Pick<WhatsAppConversation, 'id' | 'subjectType' | 'subjectId'>>): Promise<Map<string, Subject>> {
    const ids = (type: string) => [...new Set(rows.filter((r) => r.subjectType === type && r.subjectId).map((r) => r.subjectId as string))];
    const pick = { id: true, code: true, name: true } as const;
    const [seekers, businesses, partners] = await Promise.all([
      ids('job_seeker').length ? this.prisma.jobSeeker.findMany({ where: { id: { in: ids('job_seeker') } }, select: pick }) : [],
      ids('business').length ? this.prisma.business.findMany({ where: { id: { in: ids('business') } }, select: pick }) : [],
      ids('referral').length ? this.prisma.referral.findMany({ where: { id: { in: ids('referral') } }, select: pick }) : [],
    ]);
    const byKey = new Map<string, Subject>();
    for (const r of seekers) byKey.set(`job_seeker:${r.id}`, { type: 'job_seeker', ...r });
    for (const r of businesses) byKey.set(`business:${r.id}`, { type: 'business', ...r });
    for (const r of partners) byKey.set(`referral:${r.id}`, { type: 'referral', ...r });
    const out = new Map<string, Subject>();
    for (const r of rows) {
      const found = r.subjectType && r.subjectId ? byKey.get(`${r.subjectType}:${r.subjectId}`) : undefined;
      if (found) out.set(r.id, found);
    }
    return out;
  }

  /** The name a chat is shown by: record name, the name given to the details bot, the WhatsApp name, the number. */
  private displayNameFor(conversation: WhatsAppConversation, subject: Subject | null): string {
    return displayNameOf({
      recordName: subject?.name,
      botName: botDetailsOf(conversation.botAnswers, conversation.botDoneAt)?.name,
      profileName: conversation.profileName,
      phone: conversation.phone,
    });
  }

  /** The search box of the list (name, record code, last 4 digits or a full number). */
  private async searchWhere(actor: InboxActor, q: string, now: Date): Promise<Prisma.WhatsAppConversationWhereInput> {
    const or: Prisma.WhatsAppConversationWhereInput[] = [{ profileName: { contains: q, mode: 'insensitive' } }];
    const phone = phoneSearchTerm(q);
    if (phone?.kind === 'exact') {
      // A full-number search is audited and limited per person (security AC-2).
      await recordFullNumberSearch(this.prisma, this.audit, actor, 'whatsapp_inbox', q, now);
      or.push({ phone: { in: phone.values } });
    } else if (phone?.kind === 'last4') {
      or.push({ phone: { endsWith: phone.digits } });
    }
    const named = { name: { contains: q, mode: 'insensitive' as const } };
    const coded = { code: { contains: q.toUpperCase() } };
    const [seekers, businesses, partners, bot] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { anonymisedAt: null, OR: [named, coded] }, select: { id: true }, take: 300 }),
      this.prisma.business.findMany({ where: { anonymisedAt: null, OR: [named, coded] }, select: { id: true }, take: 300 }),
      this.prisma.referral.findMany({ where: { anonymisedAt: null, OR: [named, coded] }, select: { id: true }, take: 300 }),
      this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "WhatsAppConversation" WHERE "botAnswers"->>'name' ILIKE ${`%${q.replace(/[\\%_]/g, '\\$&')}%`} LIMIT 300`),
    ]);
    if (seekers.length) or.push({ subjectType: 'job_seeker', subjectId: { in: seekers.map((r) => r.id) } });
    if (businesses.length) or.push({ subjectType: 'business', subjectId: { in: businesses.map((r) => r.id) } });
    if (partners.length) or.push({ subjectType: 'referral', subjectId: { in: partners.map((r) => r.id) } });
    if (bot.length) or.push({ id: { in: bot.map((r) => r.id) } });
    return { OR: or };
  }

  async list(
    actor: InboxActor,
    status: string | undefined,
    options: { filter?: string; q?: string; cursor?: string; limit?: string | number; label?: string } = {},
  ) {
    const now = this.clock.now();
    const wanted = status === 'closed' ? 'closed' : 'open';
    const asked = Number(options.limit);
    // Without a limit the answer is as big as before inbox v2 (200 chats), so a screen that does not page yet loses none.
    const limit = Number.isFinite(asked) && asked >= 1 ? Math.min(Math.floor(asked), 100) : 200;
    const and: Prisma.WhatsAppConversationWhereInput[] = [{ status: wanted }, await this.visibleWhere(actor)];
    const seniors = OFFICE_ROLES.has(actor.role);
    switch (options.filter) {
      case 'unread':
        and.push({ unreadCount: { gt: 0 } });
        break;
      case 'waiting':
        and.push({ waitingSince: { not: null } });
        break;
      // "mine" and "unassigned" only narrow a senior's wider view (a call agent already sees his own plus the ones to take).
      case 'mine':
        if (seniors) and.push({ assignedStaffId: { not: null } });
        break;
      case 'unassigned':
        if (seniors) and.push({ assignedStaffId: null });
        break;
      // 19 Dec 2026 (owner): split the chats by what the person wants and by whether an agent has replied.
      // Job / staff: what they told the bot, or the kind of record the chat is already tied to.
      case 'job':
        and.push({ OR: [{ botAnswers: { path: ['kind'], equals: 'job' } }, { subjectType: 'job_seeker' }] });
        break;
      case 'staff':
        and.push({ OR: [{ botAnswers: { path: ['kind'], equals: 'staff' } }, { subjectType: 'business' }] });
        break;
      // Replied: an agent's message in it reached WhatsApp (sent, delivered or read). Bot and automatic messages do not
      // count, and neither does a reply WhatsApp refused (review on #494): that chat still needs one.
      case 'replied':
        and.push({ messages: { some: AGENT_REPLY_WENT_OUT } });
        break;
      case 'not_replied':
        and.push({ messages: { none: AGENT_REPLY_WENT_OUT } });
        break;
      // 21 Dec 2026 (owner): we replied and the person has been silent for 48 hours. The chat stays open with the same agent.
      case 'no_reply_48h':
        and.push({ lastOutboundAt: { not: null, lte: new Date(now.getTime() - NO_REPLY_MS) }, lastInboundAt: { lte: new Date(now.getTime() - NO_REPLY_MS) } });
        break;
      default:
        break;
    }
    // 18 Dec 2026: ?label=paid|vacancy|future narrows any list (open or closed, with the chips, the search and the paging).
    if (options.label !== undefined) and.push({ labels: { has: parseWhatsAppLabel(options.label) } });
    const q = typeof options.q === 'string' ? options.q.trim() : '';
    if (q.length >= 2) and.push(await this.searchWhere(actor, q, now));
    if (options.cursor && options.filter === 'waiting') {
      const cursor = decodeWaitingCursor(options.cursor);
      if (!cursor) throw new BadRequestException('cursor is not valid');
      and.push({ OR: [{ waitingSince: { gt: cursor.w } }, { waitingSince: cursor.w, id: { gt: cursor.id } }] });
    } else if (options.cursor) {
      const cursor = decodeCursor(options.cursor);
      if (!cursor) throw new BadRequestException('cursor is not valid');
      and.push(cursor.t
        ? { OR: [{ lastMessageAt: { lt: cursor.t } }, { lastMessageAt: cursor.t, id: { gt: cursor.id } }, { lastMessageAt: null }] }
        : { lastMessageAt: null, id: { gt: cursor.id } });
    }
    // 21 Dec 2026 (flood board): the Waiting filter lists the longest-waiting chat first, so nobody sinks in a flood.
    const oldestFirst = options.filter === 'waiting';
    const found = await this.prisma.whatsAppConversation.findMany({
      where: { AND: and },
      orderBy: oldestFirst
        ? [{ waitingSince: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }]
        : [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
      take: limit + 1,
    });
    const rows = found.slice(0, limit);
    const nextCursor = found.length > limit ? encodeCursor(rows[rows.length - 1]!, oldestFirst) : null;
    const staffIds = [...new Set(rows.map((r) => r.assignedStaffId).filter((v): v is string => Boolean(v)))];
    const [staff, subjects, last] = await Promise.all([
      staffIds.length ? this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, code: true, name: true } }) : [],
      this.subjectsOf(rows),
      rows.length
        ? this.prisma.$queryRaw<Array<{ conversationId: string; body: string | null; direction: string; createdAt: Date; status: string; kind: string; mediaType: string | null }>>(Prisma.sql`
            SELECT DISTINCT ON ("conversationId") "conversationId", "body", "direction", "createdAt", "status", "kind", "mediaType"
            FROM "WhatsAppMessage"
            WHERE "conversationId" IN (${Prisma.join(rows.map((r) => r.id))})
            ORDER BY "conversationId", "createdAt" DESC, "id" DESC`)
        : [],
    ]);
    const lastBy = new Map(last.map((m) => [m.conversationId, m]));
    const out = rows.map((r) => {
      const subject = subjects.get(r.id) ?? null;
      const message = lastBy.get(r.id);
      const displayName = this.displayNameFor(r, subject);
      return {
        id: r.id,
        name: subject?.name ?? r.profileName ?? null,
        displayName,
        initials: initialsOf(displayName),
        subjectType: subject?.type ?? null,
        subjectId: subject?.id ?? null,
        subjectCode: subject?.code ?? null,
        isNew: !subject,
        phone: r.phone,
        status: r.status,
        outcome: r.outcome,
        unreadCount: r.unreadCount,
        lastMessageAt: r.lastMessageAt?.toISOString() ?? null,
        lastMessage: message
          ? {
              text: previewOf(message.body, message.mediaType) || (r.lastMessagePreview ?? ''),
              direction: message.direction,
              at: message.createdAt.toISOString(),
              status: message.status,
              kind: message.kind,
              mediaType: message.mediaType,
            }
          : null,
        ad: r.adSourceId ? { sourceId: r.adSourceId, headline: r.adHeadline } : null,
        labels: orderedLabels(r.labels),
        lastInboundAt: r.lastInboundAt?.toISOString() ?? null,
        waitingSince: r.waitingSince?.toISOString() ?? null,
        waitingWorkMinutes: Math.floor(r.waitingWorkSeconds / 60),
        ...this.windowOf(r, now),
        assignedTo: staff.find((s) => s.id === r.assignedStaffId) ?? null,
        // 9 Dec 2026 (additive): when and why it went to this agent; set when it waited 2 working hours untouched (it stays with its owner).
        assignedAt: r.assignedAt?.toISOString() ?? null,
        assignmentReason: r.assignmentReason ?? null,
        escalatedAt: r.escalatedAt?.toISOString() ?? null,
        autoReplied: Boolean(r.autoReplyAt && r.waitingSince && r.autoReplyAt >= r.waitingSince),
        // Details bot v2 (owner, 18 Dec 2026): they asked for a call ("Wants a call"); the order of the list is unchanged.
        urgentAt: r.urgentAt?.toISOString() ?? null,
        noReply48h: isNoReply48h(r, now),
      };
    });
    return { rows: out, nextCursor };
  }

  async thread(actor: InboxActor, id: string, options: { before?: string; limit?: string | number; around?: string } = {}) {
    let conversation = await this.load(actor, id);
    // 18 Dec 2026: `around` opens the page with that message in the middle (a search result or a quote).
    if (options.around && options.before) throw new BadRequestException('Use before or around, not both');
    const now = this.clock.now();
    if (!conversation.subjectId) {
      const subject = await this.matchByPhone(conversation.phone);
      if (subject) {
        conversation = await this.prisma.whatsAppConversation.update({ where: { id: conversation.id }, data: { subjectType: subject.type, subjectId: subject.id } });
      }
    }
    const asked = Number(options.limit);
    // Without a limit: the newest 300 (as many as before inbox v2, but the newest, not the oldest).
    const limit = Number.isFinite(asked) && asked >= 1 ? Math.min(Math.floor(asked), 100) : 300;
    let olderThan: Prisma.WhatsAppMessageWhereInput | null = null;
    if (options.before) {
      const anchor = await this.prisma.whatsAppMessage.findFirst({ where: { id: options.before, conversationId: conversation.id }, select: { id: true, createdAt: true } });
      if (!anchor) throw new BadRequestException('before is not a message of this conversation');
      olderThan = { OR: [{ createdAt: { lt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { lt: anchor.id } }] };
    }
    const [subject, page, holder] = await Promise.all([
      this.subjectOf(conversation),
      options.around
        ? aroundPage(this.prisma, conversation.id, options.around, aroundLimit(options.limit))
        // The NEWEST page (ascending order is restored below), so a long chat never hides its latest messages.
        : this.prisma.whatsAppMessage.findMany({
            where: { conversationId: conversation.id, ...(olderThan ?? {}) },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: limit + 1,
          }).then((newestFirst) => ({ messages: newestFirst.slice(0, limit).reverse(), hasMore: newestFirst.length > limit, hasMoreAfter: false })),
      conversation.assignedStaffId
        ? this.prisma.staff.findUnique({ where: { id: conversation.assignedStaffId }, select: { id: true, code: true, name: true } })
        : Promise.resolve(null),
    ]);
    const { messages, hasMore, hasMoreAfter } = page;
    const senders = [...new Set(messages.map((m) => m.sentByStaffId).filter((v): v is string => Boolean(v)))];
    const replyIds = [...new Set(messages.map((m) => m.replyToProviderId).filter((v): v is string => Boolean(v)))];
    const [staff, replied] = await Promise.all([
      senders.length ? this.prisma.staff.findMany({ where: { id: { in: senders } }, select: { id: true, name: true } }) : [],
      replyIds.length
        ? this.prisma.whatsAppMessage.findMany({ where: { conversationId: conversation.id, providerMessageId: { in: replyIds } }, select: { id: true, providerMessageId: true, body: true, mediaType: true, direction: true } })
        : [],
    ]);
    const mine = actor.role !== 'call_agent' || conversation.assignedStaffId === actor.id;
    const window = this.windowOf(conversation, now);
    const displayName = this.displayNameFor(conversation, subject);
    // Owner, 22 Dec 2026: the chat's heading says which vacancies this business has and what they pay (closed ones left out).
    const vacancies = subject?.type === 'business'
      ? await this.prisma.vacancy.findMany({
          where: { businessId: subject.id, status: { in: ['open', 'draft', 'awaiting_confirmation', 'pending_tl_check'] } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 20,
          select: { id: true, code: true, tradeSkill: true, headcount: true, salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true, status: true },
        })
      : null;
    return {
      id: conversation.id,
      name: subject?.name ?? conversation.profileName ?? null,
      displayName,
      initials: initialsOf(displayName),
      unreadCount: conversation.unreadCount,
      ad: conversation.adSourceId ? { sourceId: conversation.adSourceId, headline: conversation.adHeadline } : null,
      lastReadAt: conversation.agentLastReadAt?.toISOString() ?? null,
      hasMore,
      // 18 Dec 2026: newer messages exist after this page (only a page opened `around` a message).
      hasMoreAfter,
      profileName: conversation.profileName,
      phone: conversation.phone,
      vacancies,
      person: subject ? { type: subject.type, id: subject.id, code: subject.code, name: subject.name } : null,
      status: conversation.status,
      outcome: conversation.outcome,
      outcomeNote: conversation.outcomeNote,
      openedAt: conversation.openedAt.toISOString(),
      waitingSince: conversation.waitingSince?.toISOString() ?? null,
      waitingWorkMinutes: Math.floor(conversation.waitingWorkSeconds / 60),
      ...window,
      assignedTo: holder,
      canAct: mine && conversation.status === 'open',
      canTake: actor.role === 'call_agent' && !conversation.assignedStaffId,
      // 18 Dec 2026: labels Paid / Vacancy / Future, and whether this person may change them (open or closed chat).
      labels: orderedLabels(conversation.labels),
      canLabel: mine,
      links: {
        registration: subject?.type === 'job_seeker',
        agreement: subject?.type === 'business',
        referral_terms: subject?.type === 'referral',
      },
      // 16 Dec 2026: what the details bot asked a new person (null when it asked nothing). Personal data, shown like the chat itself.
      botDetails: botDetailsOf(conversation.botAnswers, conversation.botDoneAt),
      // Details bot v2 (owner, 18 Dec 2026): they asked for a call ("Wants a call" in the chat header).
      urgentAt: conversation.urgentAt?.toISOString() ?? null,
      templates: agentTemplates().map((t) => ({ name: t.name, label: t.label, text: renderTemplate(t.name, { firstName: firstName(subject?.name ?? conversation.profileName) }) })),
      outcomes: CONVERSATION_OUTCOMES,
      // 21 Dec 2026 (owner): the one outcome list, the one the agent ticks (pre-ticked suggestion), and the 48-hour silence label.
      outcomeOptions: outcomeOptions(),
      suggestedOutcome: this.contactOutcomes ? await this.contactOutcomes.suggestForChat(conversation) : null,
      noReply48h: isNoReply48h(conversation, now),
      // Outcome asked once (owner, 21 Dec 2026): the outcome already saved for this person since he last wrote (null = still owed).
      outcomeDone: this.contactOutcomes ? ((await this.contactOutcomes.outcomeDoneForChats([conversation], actor.id, now)).get(conversation.id) ?? null) : null,
      messages: messages.map((m) => {
        const target = m.replyToProviderId ? replied.find((r) => r.providerMessageId === m.replyToProviderId) : undefined;
        return {
          id: m.id,
          direction: m.direction,
          kind: m.kind,
          text: m.body ?? '',
          // Item 37 (3 Dec 2026): a voice note, photo, video or document the agent can open (GET messages/:id/media).
          // 18 Dec 2026: a photo, voice note or file an agent sent opens the same way, from where Laboura keeps it.
          media: m.mediaType && (m.direction === 'in' ? m.mediaId : m.mediaStoragePath)
            ? { type: m.mediaType, ...(m.mediaFileName ? { fileName: m.mediaFileName } : {}) }
            : null,
          templateName: m.templateName,
          status: m.status,
          at: m.createdAt.toISOString(),
          by: m.sentByStaffId ? staff.find((s) => s.id === m.sentByStaffId)?.name ?? null : m.direction === 'out' ? 'Laboura' : null,
          replyTo: m.replyToProviderId ? { id: target?.id ?? null, text: target ? previewOf(target.body, target.mediaType).slice(0, 100) : 'Earlier message', direction: target?.direction ?? null } : null,
          // 18 Dec 2026: it reached WhatsApp, so a reply can quote it.
          canQuote: Boolean(m.providerMessageId),
          reaction: m.reaction,
          location: m.latitude !== null && m.longitude !== null
            ? { latitude: m.latitude, longitude: m.longitude, name: m.locationName, address: m.locationAddress }
            : null,
          forwarded: m.forwarded,
          errorText: m.direction === 'out' && m.status === 'failed' ? errorTextOf(m.errorCode) : null,
        };
      }),
    };
  }

  /**
   * Inbox v2: the ASSIGNED agent opened the chat: his unread count goes to 0 and the person's latest message gets
   * its blue tick (real WhatsApp only; Meta refusing never fails this). Another agent gets the count
   * unchanged. Owner, 22 Dec 2026: a senior who opens the chat clears the number too ("I opened it, it still shows 6");
   * the chat still waits for an answer (the Waiting tag, list and alerts), and the person gets no blue tick from it.
   */
  async markRead(actor: InboxActor, id: string): Promise<{ unreadCount: number }> {
    const conversation = await this.load(actor, id);
    if (OFFICE_ROLES.has(actor.role)) {
      // Only what was there when he opened it: a message that arrives after stays unread.
      const cleared = await this.prisma.whatsAppConversation.updateMany({
        where: { id: conversation.id, unreadCount: { gt: 0 }, lastInboundAt: conversation.lastInboundAt },
        data: { unreadCount: 0 },
      });
      if (cleared.count > 0) this.publishUpdate(conversation.assignedStaffId, conversation.id);
      return { unreadCount: cleared.count > 0 ? 0 : conversation.unreadCount };
    }
    if (actor.role !== 'call_agent' || conversation.assignedStaffId !== actor.id) return { unreadCount: conversation.unreadCount };
    const now = this.clock.now();
    // Under the chat's row lock (a new incoming message takes the same lock): what is cleared and ticked is exactly what was
    // there when the agent opened it; a message that arrives after stays unread.
    const seen = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "WhatsAppConversation" WHERE "id" = ${conversation.id} FOR UPDATE`;
      const fresh = await tx.whatsAppConversation.findUniqueOrThrow({ where: { id: conversation.id }, select: { unreadCount: true, assignedStaffId: true } });
      if (fresh.assignedStaffId !== actor.id) return null;
      const latest = fresh.unreadCount > 0
        ? await tx.whatsAppMessage.findFirst({
            where: { conversationId: conversation.id, direction: 'in', providerMessageId: { not: null } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { providerMessageId: true },
          })
        : null;
      await tx.whatsAppConversation.update({ where: { id: conversation.id }, data: { unreadCount: 0, agentLastReadAt: now } });
      return { hadUnread: fresh.unreadCount > 0, latestProviderId: latest?.providerMessageId ?? null };
    });
    if (!seen) return { unreadCount: conversation.unreadCount };
    if (seen.latestProviderId) await this.tellMetaRead(seen.latestProviderId, false);
    this.publishUpdate(actor.id, conversation.id);
    return { unreadCount: 0 };
  }

  /** The typing indicator for the person's latest message: assigned agent only, at most once per 20 seconds per chat. */
  async typing(actor: InboxActor, id: string): Promise<{ ok: true }> {
    const conversation = await this.load(actor, id);
    await this.assertCanAct(actor, conversation);
    if (actor.role !== 'call_agent') throw new ForbiddenException('Only the assigned agent types');
    const now = this.clock.now();
    const taken = await this.prisma.whatsAppConversation.updateMany({
      where: { id: conversation.id, OR: [{ lastTypingAt: null }, { lastTypingAt: { lte: new Date(now.getTime() - TYPING_GAP_MS) } }] },
      data: { lastTypingAt: now },
    });
    if (taken.count > 0 && this.windowOf(conversation, now).windowOpen) await this.tellMetaRead(await this.latestIncomingId(conversation.id), true);
    return { ok: true };
  }

  /** Meta's id of the person's newest message in the chat, if any. */
  private async latestIncomingId(conversationId: string): Promise<string | null> {
    const latest = await this.prisma.whatsAppMessage.findFirst({
      where: { conversationId, direction: 'in', providerMessageId: { not: null } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { providerMessageId: true },
    });
    return latest?.providerMessageId ?? null;
  }

  /** Tells Meta a message of the person is read (and optionally shows "typing…"). Never throws. */
  private async tellMetaRead(providerMessageId: string | null, typing: boolean) {
    try {
      if (!providerMessageId || !this.provider.markRead) return;
      await this.provider.markRead(providerMessageId, typing ? { typing: true } : undefined);
    } catch (error) {
      this.logger.warn(`WhatsApp read mark did not go: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * For the bell on the menu: a call agent's assigned open chats with unread messages; a senior's scope (like the overview).
   * `conversations` = distinct people (the phone is unique per chat) and is what the sidebar badge and tab title show;
   * `messages` = the total of their unread messages.
   */
  async unread(actor: InboxActor): Promise<{ conversations: number; messages: number }> {
    const scope: Prisma.WhatsAppConversationWhereInput = actor.role === 'call_agent' ? { assignedStaffId: actor.id } : await this.visibleWhere(actor);
    const total = await this.prisma.whatsAppConversation.aggregate({
      where: { AND: [{ status: 'open' }, { unreadCount: { gt: 0 } }, scope] },
      _count: { _all: true },
      _sum: { unreadCount: true },
    });
    return { conversations: total._count._all, messages: total._sum.unreadCount ?? 0 };
  }

  /**
   * Item 37 (3 Dec 2026): play or view an incoming voice note, photo, video or document. Only for
   * someone who may see the conversation (the same rule as opening it); the file is fetched from Meta
   * at that moment and passed through, never stored by Laboura.
   */
  async media(actor: InboxActor, messageId: string): Promise<{ contentType: string; data: Buffer }> {
    const message = await this.prisma.whatsAppMessage.findUnique({ where: { id: messageId }, select: { conversationId: true, mediaId: true, direction: true } });
    if (!message || !message.mediaId || message.direction !== 'in') throw new NotFoundException('No media on this message');
    await this.load(actor, message.conversationId);
    if (!this.provider.downloadMedia) throw codedError(HttpStatus.SERVICE_UNAVAILABLE, 'MEDIA_NOT_SUPPORTED', 'Opening WhatsApp media is not set up on this server.');
    const file = await this.provider.downloadMedia(message.mediaId);
    if (!file) throw codedError(HttpStatus.GONE, 'MEDIA_GONE', 'WhatsApp no longer has this file (Meta keeps media for 30 days).');
    return file;
  }

  /** A free-text reply, only inside the 24-hour window; it may quote one message of this chat (18 Dec 2026). */
  async reply(actor: InboxActor, id: string, text: unknown, replyToMessageId?: unknown) {
    const conversation = await this.load(actor, id);
    await this.assertCanAct(actor, conversation);
    const body = typeof text === 'string' ? text.trim() : '';
    if (!body) throw new BadRequestException('Type a reply');
    if (body.length > 1000) throw new BadRequestException('A reply is at most 1000 characters');
    const quote = await quotedProviderId(this.prisma, conversation.id, replyToMessageId);
    await this.sendFreeText(actor, conversation, body, undefined, quote);
    return { sent: true };
  }

  /** 18 Dec 2026: search inside one chat (same people as opening it). The typed words are never logged. */
  async searchMessages(actor: InboxActor, id: string, q: unknown) {
    const conversation = await this.load(actor, id);
    return searchChatMessages(this.prisma, conversation, chatSearchTerm(q));
  }

  /** Sends one free-text message and saves it; throws SEND_FAILED (the row stays, failed) when WhatsApp refuses. */
  private async sendFreeText(actor: InboxActor, conversation: WhatsAppConversation, body: string, claimedRowId?: string, replyToProviderId: string | null = null) {
    const now = this.clock.now();
    if (!this.windowOf(conversation, now).windowOpen) {
      throw codedError(HttpStatus.CONFLICT, 'WINDOW_CLOSED', 'More than 24 hours since their last message: send a template instead.');
    }
    if (!this.provider.sendTextMessage) {
      throw codedError(HttpStatus.SERVICE_UNAVAILABLE, 'TEXT_NOT_SUPPORTED', 'WhatsApp replies are not set up yet.');
    }
    const send = this.provider.sendTextMessage.bind(this.provider);
    // A reply to a message goes with Meta's context, so the person sees the quote (18 Dec 2026).
    const result = await runWithOutboxSubject(outboxSubjectOf(conversation), () => send(conversation.phone, body, replyToProviderId ? { replyToProviderMessageId: replyToProviderId } : undefined));
    const providerMessageId = result.status === 'sent' && result.messageId ? result.messageId : null;
    const errorCode = result.status === 'failed' ? result.errorCode ?? null : null;
    // A retry already holds its row (queued, so a second request cannot send it again); a first send makes it now.
    const row = claimedRowId
      ? await this.prisma.whatsAppMessage.update({ where: { id: claimedRowId }, data: { providerMessageId, status: result.status, errorCode } })
      : await this.prisma.whatsAppMessage.create({
          data: {
            conversationId: conversation.id,
            direction: 'out',
            kind: 'text',
            body,
            templateName: FREE_TEXT_TEMPLATE,
            providerMessageId,
            status: result.status,
            errorCode,
            sentByStaffId: actor.id,
            replyToProviderId,
            createdAt: now,
          },
        });
    await this.noteOutgoing(conversation, body, now);
    if (result.status !== 'sent') {
      throw codedError(HttpStatus.BAD_GATEWAY, 'SEND_FAILED', 'WhatsApp did not take the message. Try again, or call them.');
    }
    await this.answered(conversation, actor, now, 'whatsapp_reply');
    return row;
  }

  /**
   * Inbox v2: sends a failed free-text message again, as a NEW row (the old one stays failed). Only inside the
   * 24-hour window (else 409 WINDOW_CLOSED), only once, only by someone who may write in that chat.
   */
  async retry(actor: InboxActor, messageId: string) {
    const message = typeof messageId === 'string' && messageId.length <= 64
      ? await this.prisma.whatsAppMessage.findUnique({ where: { id: messageId } })
      : null;
    if (!message) throw new NotFoundException('Message not found');
    const conversation = await this.load(actor, message.conversationId);
    await this.assertCanAct(actor, conversation);
    if (message.direction !== 'out' || message.status !== 'failed' || message.kind !== 'text' || message.templateName !== FREE_TEXT_TEMPLATE || !message.body) {
      throw codedError(HttpStatus.CONFLICT, 'NOT_RETRYABLE', 'Only a message that failed to send as text can be sent again.');
    }
    const now = this.clock.now();
    if (!this.windowOf(conversation, now).windowOpen) {
      throw codedError(HttpStatus.CONFLICT, 'WINDOW_CLOSED', 'More than 24 hours since their last message: send a template instead.');
    }
    const body = message.body;
    // Claim the retry before sending: under a lock, one request makes the new (queued) row, any other finds it and is refused.
    const claimed = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`whatsapp-retry:${message.id}`}))`);
      const later = await tx.whatsAppMessage.count({
        where: { conversationId: conversation.id, id: { not: message.id }, direction: 'out', kind: 'text', body, createdAt: { gte: message.createdAt }, status: { not: 'failed' } },
      });
      if (later > 0) return null;
      return tx.whatsAppMessage.create({
        // A retried reply keeps its quote (18 Dec 2026).
        data: { conversationId: conversation.id, direction: 'out', kind: 'text', body, templateName: FREE_TEXT_TEMPLATE, status: 'queued', sentByStaffId: actor.id, replyToProviderId: message.replyToProviderId, createdAt: now },
      });
    });
    if (!claimed) throw codedError(HttpStatus.CONFLICT, 'ALREADY_SENT', 'This message was already sent again.');
    try {
      const row = await this.sendFreeText(actor, conversation, body, claimed.id, message.replyToProviderId);
      return { sent: true, id: row.id };
    } catch (error) {
      // Nothing went (WhatsApp not set up here, or a failure before the send): the claim must not block a later retry.
      await this.prisma.whatsAppMessage.updateMany({ where: { id: claimed.id, status: 'queued' }, data: { status: 'failed' } });
      throw error;
    }
  }

  /** A template (after the window, or any time): the person can answer and the window opens again. */
  async sendTemplate(actor: InboxActor, id: string, name: unknown) {
    const conversation = await this.load(actor, id);
    await this.assertCanAct(actor, conversation);
    const def = typeof name === 'string' ? whatsappTemplate(name) : null;
    if (!def || !def.agentPickable) throw new BadRequestException('Pick one of the templates');
    if (await this.blockedConversation(conversation)) {
      throw codedError(HttpStatus.CONFLICT, 'DO_NOT_CONTACT', 'This person asked not to be contacted (or the number is wrong).');
    }
    const subject = await this.subjectOf(conversation);
    const variables = { firstName: firstName(subject?.name ?? conversation.profileName) };
    const now = this.clock.now();
    const row = await this.messaging.send({
      channel: 'whatsapp',
      template: def.name,
      subjectType: subject?.type ?? CONVERSATION_SUBJECT,
      subjectId: subject?.id ?? conversation.id,
      recipientPhone: conversation.phone,
      variables,
      contactAttempt: false,
    });
    await this.prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: 'out',
        kind: 'template',
        body: renderTemplate(def.name, variables),
        templateName: def.name,
        providerMessageId: row.status === 'sent' ? row.providerMessageId : null,
        status: row.status === 'sent' ? 'sent' : 'failed',
        errorCode: row.status === 'sent' ? null : (await this.prisma.messageLog.findUnique({ where: { id: row.id }, select: { errorCode: true } }))?.errorCode ?? null,
        sentByStaffId: actor.id,
        createdAt: now,
      },
    });
    await this.noteOutgoing(conversation, renderTemplate(def.name, variables), now);
    if (row.status !== 'sent') {
      throw codedError(HttpStatus.BAD_GATEWAY, 'SEND_FAILED', 'WhatsApp did not take the message. Try again, or call them.');
    }
    await this.answered(conversation, actor, now, null);
    return { sent: true };
  }

  /**
   * Start a WhatsApp chat (owner, 19 Dec 2026): an agent messages someone in our records (job seeker, business, partner)
   * who has not written to us. Their one chat is found or made for their WhatsApp number (else their phone) and given to
   * the agent when nobody has it; inside the 24 hours the agent just writes, otherwise the approved
   * `laboura_reach_out` template goes. Do-not-contact and wrong-number blocks are refused; a chat that is another
   * agent's is refused for a call agent (his Team Lead can hand it over).
   */
  async startChat(actor: InboxActor, subjectType: unknown, subjectId: unknown, extraNumberId?: unknown) {
    if (actor.role !== 'call_agent' && !OFFICE_ROLES.has(actor.role)) throw new ForbiddenException('Not allowed');
    if (subjectType !== 'job_seeker' && subjectType !== 'business' && subjectType !== 'referral') {
      throw new BadRequestException('subjectType must be job_seeker, business or referral');
    }
    if (typeof subjectId !== 'string' || subjectId.length > 64) throw new BadRequestException('subjectId is required');
    const record = subjectType === 'job_seeker'
      ? await this.prisma.jobSeeker.findFirst({ where: { id: subjectId, anonymisedAt: null }, select: { id: true, name: true, phone: true, whatsappPhone: true } })
      : subjectType === 'business'
        ? await this.prisma.business.findFirst({ where: { id: subjectId, anonymisedAt: null }, select: { id: true, name: true, phone: true, contactWhatsAppPhone: true } })
          .then((b) => (b ? { id: b.id, name: b.name, phone: b.phone, whatsappPhone: b.contactWhatsAppPhone } : null))
        : await this.prisma.referral.findFirst({ where: { id: subjectId, anonymisedAt: null }, select: { id: true, name: true, phone: true, whatsappPhone: true } });
    // Call agents read every record (AGENTS.md §7); a Team Lead or Manager starts chats only inside their own line.
    if (!record || (actor.role !== 'call_agent' && !(await this.recordInScope(actor, subjectType, record.id)))) throw new NotFoundException('Record not found');
    // Owner, 21 Dec 2026: an extra number marked WhatsApp (or both) is used by itself; the agent may pick another saved number of
    // THIS record (extraNumberId). With none marked and none picked, it is today's number: WhatsApp number, else the main phone.
    let chosenPhone = record.whatsappPhone || record.phone;
    if (subjectType !== 'referral') {
      const extras = await this.prisma.extraContactNumber.findMany({ where: { subjectType, subjectId: record.id }, orderBy: { createdAt: 'asc' } });
      if (extraNumberId !== undefined && extraNumberId !== null && extraNumberId !== '') {
        const picked = typeof extraNumberId === 'string' ? extras.find((e) => e.id === extraNumberId) : undefined;
        if (!picked) throw new NotFoundException('That extra number is not saved on this record');
        chosenPhone = picked.phone;
      } else {
        chosenPhone = pickNumber({ mainPhone: record.phone, whatsappPhone: record.whatsappPhone, extras }, 'whatsapp').auto.phone;
      }
    }
    const number = normaliseIndianMobile(chosenPhone);
    if (!number) throw codedError(HttpStatus.CONFLICT, 'NO_NUMBER', 'No mobile number on this record.');
    if ((await this.messaging.messagingBlocked(subjectType, record.id)) || (await this.leadCalls.messagesBlockedOnNumber(number))) {
      throw codedError(HttpStatus.CONFLICT, 'DO_NOT_CONTACT', 'This person asked not to be contacted (or the number is wrong).');
    }
    const now = this.clock.now();
    let conversation = await this.prisma.whatsAppConversation.findFirst({ where: { phone: { in: mobileLookupValues(number) } } });
    if (conversation?.assignedStaffId && conversation.assignedStaffId !== actor.id && actor.role === 'call_agent') {
      const holder = await this.prisma.staff.findUnique({ where: { id: conversation.assignedStaffId }, select: { name: true } });
      throw codedError(HttpStatus.CONFLICT, 'NOT_YOURS', `This person's WhatsApp chat is with ${holder?.name ?? 'another agent'}. Ask your Team Lead to hand it over.`);
    }
    // A call agent who starts it holds it (a senior's start leaves it for the usual hand-out).
    const holder = actor.role === 'call_agent' ? actor.id : null;
    if (!conversation) {
      try {
        conversation = await this.prisma.whatsAppConversation.create({
          data: {
            phone: number, profileName: record.name, status: 'open', openedAt: now, subjectType, subjectId: record.id,
            assignedStaffId: holder, assignedAt: holder ? now : null, assignmentReason: holder ? 'taken' : null,
          },
        });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
        conversation = await this.prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone: number } });
      }
    } else {
      const reopen = conversation.status !== 'open';
      const take = !conversation.assignedStaffId && holder !== null;
      conversation = await this.prisma.whatsAppConversation.update({
        where: { id: conversation.id },
        data: {
          status: 'open',
          openedAt: reopen ? now : conversation.openedAt,
          closedAt: reopen ? null : conversation.closedAt,
          closedByStaffId: reopen ? null : conversation.closedByStaffId,
          subjectType: conversation.subjectId ? conversation.subjectType : subjectType,
          subjectId: conversation.subjectId ?? record.id,
          assignedStaffId: take ? holder : conversation.assignedStaffId,
          assignedAt: take ? now : conversation.assignedAt,
          assignmentReason: take ? 'taken' : conversation.assignmentReason,
        },
      });
    }
    await this.audit.log({ actorId: actor.id, action: 'whatsapp.chat_started', entityType: 'whatsapp_conversation', entityCode: conversation.id, after: { subjectType, subjectId: record.id }, changedFields: ['status', 'assignedStaffId'] });
    if (this.windowOf(conversation, now).windowOpen) return { conversationId: conversation.id, sent: false, windowOpen: true };
    await this.sendTemplate(actor, conversation.id, START_CHAT_TEMPLATE);
    return { conversationId: conversation.id, sent: true, windowOpen: false };
  }

  /** Quick button: send the person's link (registration, agreement, partner terms) on WhatsApp. */
  async sendLink(actor: InboxActor, id: string, kind: unknown) {
    const conversation = await this.load(actor, id);
    await this.assertCanAct(actor, conversation);
    const subject = await this.subjectOf(conversation);
    if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(LINK_KINDS, kind)) {
      throw new BadRequestException(`kind must be one of ${Object.keys(LINK_KINDS).join(', ')}`);
    }
    const info = LINK_KINDS[kind as LinkKind];
    if (!subject || subject.type !== info.subject) {
      throw codedError(HttpStatus.CONFLICT, 'REGISTER_FIRST', 'Register them first: this link needs their record.');
    }
    if ((await this.messaging.messagingBlocked(subject.type, subject.id)) || (await this.leadCalls.messagesBlockedOnNumber(conversation.phone))) {
      throw codedError(HttpStatus.CONFLICT, 'DO_NOT_CONTACT', 'This person asked not to be contacted (or the number is wrong).');
    }
    // To the number the person wrote from only when it is the record's own phone or WhatsApp
    // number; a record a Team Lead linked with another number gets it on its own number.
    const recipient = (await this.recordNumbers(subject.type, subject.id)).some((p) => mobileLookupValues(conversation.phone).includes(p))
      ? conversation.phone
      : undefined;
    const sentBy = await this.sendLinkFor(kind as LinkKind, subject.id, actor.id, recipient, false, actor.role);
    // Meta's id of what just went, so the line in the chat gets its ticks (owner, 22 Dec 2026).
    const log = sentBy === 'whatsapp'
      ? await this.prisma.messageLog.findFirst({
          where: { subjectId: subject.id, channel: 'whatsapp', relatedType: LINK_SENT_BY_STAFF, relatedId: actor.id, status: { not: 'failed' } },
          orderBy: { createdAt: 'desc' },
          select: { providerMessageId: true },
        })
      : null;
    const now = this.clock.now();
    const { label } = info;
    // The link itself is never stored here (it opens the person's page).
    await this.prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: 'out',
        kind: 'template',
        body: `${label} sent${sentBy === 'sms' ? ' by SMS (WhatsApp did not take it)' : ''}`,
        templateName: info.template,
        status: sentBy ? 'sent' : 'failed',
        providerMessageId: log?.providerMessageId ?? null,
        sentByStaffId: actor.id,
        createdAt: now,
      },
    });
    await this.noteOutgoing(conversation, `${label} sent`, now);
    if (!sentBy) throw codedError(HttpStatus.BAD_GATEWAY, 'SEND_FAILED', 'The link did not go. Ask them to send Hi, then send it again, or call them.');
    await this.answered(conversation, actor, now, null);
    return { sent: true, sentBy };
  }

  /** "Send on WhatsApp" for a record (next to Resend): WhatsApp first, SMS as fallback. */
  async sendLinkFor(kind: LinkKind, subjectId: string, staffId: string, recipientPhone?: string, chatNote = true, role = 'call_agent'): Promise<'whatsapp' | 'sms' | null> {
    // The two money requests keep their own rules (amount, who may send, what is due).
    if (kind === 'balance') {
      if (!this.twoPartFee) throw new BadRequestException('The balance link is not available');
      return (await this.twoPartFee.send(subjectId, { id: staffId, role }, 'whatsapp', recipientPhone ? { recipientPhone } : {})).sentBy ?? null;
    }
    if (kind === 'first_hire') {
      // A Manager sees no money and never sends the first-hire request (21 Dec 2026).
      if (!this.firstHire || role === 'manager') throw new ForbiddenException('Only the agents, a Team Lead or the CEO send the first-hire payment link');
      return (await this.firstHire.requestPayment(subjectId, { id: staffId, role }, 'whatsapp', this.clock.now(), recipientPhone)).sentBy ?? null;
    }
    // At most WHATSAPP_LINKS_PER_DAY links on WhatsApp for one person in 24 hours.
    const family: LinkKind = kind === 'first_payment' || kind === 'full_payment' ? 'registration' : kind;
    const templates = Object.keys(LINK_TEMPLATE_KIND).filter((t) => LINK_TEMPLATE_KIND[t] === family);
    const sentToday = await this.prisma.messageLog.count({
      where: { subjectId, template: { in: templates }, channel: 'whatsapp', relatedType: LINK_SENT_BY_STAFF, status: { notIn: ['failed', 'blocked'] }, createdAt: { gte: new Date(this.clock.now().getTime() - 24 * 60 * 60 * 1000) } },
    });
    if (sentToday >= WHATSAPP_LINKS_PER_DAY) {
      throw codedError(HttpStatus.TOO_MANY_REQUESTS, 'WHATSAPP_LINK_LIMIT', `At most ${WHATSAPP_LINKS_PER_DAY} links on WhatsApp a day for one person. Use Resend (SMS) or call them.`);
    }
    const extras = { channel: 'whatsapp' as const, sentByStaffId: staffId, ...(recipientPhone ? { recipientPhone } : {}), ...(chatNote ? {} : { chatNote: false }) };
    // Owner, 20 Dec 2026: the call centre's registration link is free (no payment inside); "Send payment link" is separate.
    if (kind === 'registration') return (await this.consentLinks.createLink(subjectId, { ...extras, registrationOnly: true })).sentBy;
    if (kind === 'first_payment' || kind === 'full_payment') {
      return (await this.consentLinks.createPaymentLink(subjectId, { ...extras, ...(kind === 'first_payment' ? { firstPayment: true } : {}) })).sentBy;
    }
    if (kind === 'agreement') return (await this.consentLinks.createAgreementLink(subjectId, staffId, undefined, { ...extras, onboardingOnly: true })).sentBy;
    return (await this.consentLinks.createReferralTermsLink(subjectId, staffId, undefined, extras)).sentBy;
  }

  /**
   * WhatsApp took a link and failed it later (no WhatsApp on that number, 21 Nov
   * review S4): a fresh link goes by SMS at once (the earlier link keeps working)
   * and the agent who sent it gets a bell. Runs once per message (a repeated
   * "failed" status changes nothing).
   */
  private async onLinkMessageFailed(messageLogId: string, backupHandled = false) {
    // The webhook must always answer 200: anything that goes wrong here is logged, never thrown.
    try {
      const row = await this.prisma.messageLog.findUnique({ where: { id: messageLogId } });
      if (!row || row.channel !== 'whatsapp' || !row.subjectId) return;
      const kind = LINK_TEMPLATE_KIND[row.template];
      if (backupHandled) {
        // WhatsApp first (rev 211): the message's own SMS backup already went with the same link.
        const staffId = kind && row.relatedType === LINK_SENT_BY_STAFF ? row.relatedId : null;
        if (staffId) await this.tellLinkFailed(row, staffId);
        return;
      }
      if (!kind) {
        // An automatic event message to someone without WhatsApp: once by SMS (never again on WhatsApp).
        await this.events.smsFallbackForFailed(row);
        return;
      }
      const staffId = row.relatedType === LINK_SENT_BY_STAFF ? row.relatedId : null;
      // SMS off: there is no other channel, so no SMS is tried; the sender is told.
      if (!smsCodesAvailable()) {
        if (staffId) await this.tellLinkFailed(row, staffId, false);
        return;
      }
      // A fresh link by SMS; the earlier links keep working; not a contact attempt (hit rule).
      const fallback = { revokeOthers: false, contactAttempt: false, channel: 'sms' } as const;
      let sms: 'sms' | 'whatsapp' | null = null;
      if (kind === 'registration') {
        // The SMS carries the same kind of link as the WhatsApp that failed: registration only, or with the payment.
        const linkKind = await this.consentLinks.latestLinkKind(row.subjectId);
        sms = (await this.consentLinks.createLink(row.subjectId, { ...fallback, registrationOnly: linkKind.registrationOnly, firstPayment: linkKind.firstPayment })).sentBy;
      }
      else if (kind === 'agreement') sms = (await this.consentLinks.createAgreementLink(row.subjectId, staffId, undefined, { contactAttempt: false, channel: 'sms', onboardingOnly: await this.consentLinks.latestAgreementLinkIsOnboardingOnly(row.subjectId) })).sentBy;
      else sms = (await this.consentLinks.createReferralTermsLink(row.subjectId, staffId, undefined, fallback)).sentBy;
      if (!staffId) return;
      await this.tellLinkFailed(row, staffId, sms !== null, true);
    } catch (error) {
      this.logger.warn(`SMS fallback for failed WhatsApp message ${messageLogId} did not go: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** The agent who sent a link hears that WhatsApp did not reach the person, and whether the SMS went. */
  private async tellLinkFailed(row: { id: string; subjectType: string; subjectId: string }, staffId: string, smsWent?: boolean, freshLink = false) {
    let sms = smsWent;
    if (sms === undefined) {
      const fresh = await this.prisma.messageLog.findUnique({ where: { id: row.id }, select: { smsBackup: true, smsBackupDueAt: true } });
      sms = fresh?.smsBackup === 'sent' || fresh?.smsBackup === 'pending';
    }
    const subject = await this.subjectOf({ subjectType: row.subjectType, subjectId: row.subjectId });
    const staff = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { role: true } });
    await this.notifications.open({
      recipientStaffId: staffId,
      kind: LINK_FAILED_NOTIFICATION_KIND,
      title: sms ? `WhatsApp did not reach ${subject?.code ?? 'them'}: the link went by SMS` : `WhatsApp did not reach ${subject?.code ?? 'them'}${smsCodesAvailable() ? ', and SMS failed too' : ''}`,
      body: sms ? (freshLink ? 'A fresh link was sent by SMS; the earlier one still works.' : 'The same link went by SMS (at 9 AM when it failed after 9 PM).') : 'Call them and resend the link.',
      link: staff ? notificationLink(staff.role, LINK_FAILED_NOTIFICATION_KIND) : null,
      subjectType: 'message_log',
      subjectId: row.id,
      once: true,
    });
  }

  /** A WhatsApp code Meta could not deliver: the code goes by SMS now (WhatsAppFirstOtpProvider). Never throws. */
  private async otpFailed(providerMessageId: string, errorCode: string | null) {
    try {
      await this.otpProvider?.onWhatsAppFailed?.(providerMessageId, errorCode);
    } catch (error) {
      this.logger.warn(`SMS backup for a WhatsApp code did not go: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** The record's own phone and WhatsApp numbers (stored form). */
  private async recordNumbers(subjectType: string, subjectId: string): Promise<string[]> {
    const row = subjectType === 'job_seeker'
      ? await this.prisma.jobSeeker.findUnique({ where: { id: subjectId }, select: { phone: true, whatsappPhone: true } }).then((r) => r && [r.phone, r.whatsappPhone])
      : subjectType === 'business'
        ? await this.prisma.business.findUnique({ where: { id: subjectId }, select: { phone: true, contactWhatsAppPhone: true } }).then((r) => r && [r.phone, r.contactWhatsAppPhone])
        : subjectType === 'referral'
          ? await this.prisma.referral.findUnique({ where: { id: subjectId }, select: { phone: true, whatsappPhone: true } }).then((r) => r && [r.phone, r.whatsappPhone])
          : null;
    return (row ?? []).filter((p): p is string => Boolean(p)).map((p) => normaliseIndianMobile(p)!);
  }

  /** A live wrong number / do not call on the linked record, or on any record with this number. */
  private async blockedConversation(conversation: WhatsAppConversation): Promise<boolean> {
    if (await this.messaging.messagingBlocked(conversation.subjectType, conversation.subjectId)) return true;
    return this.leadCalls.messagesBlockedOnNumber(conversation.phone);
  }

  /** Call a new person (no record yet) from the conversation: the number never reaches the screen. */
  async callConversation(actor: InboxActor, id: string) {
    const conversation = await this.load(actor, id);
    await this.assertCanAct(actor, conversation);
    // A linked record is called through its own Call (consent and calling window checks).
    if (conversation.subjectType && conversation.subjectId) {
      throw codedError(HttpStatus.CONFLICT, 'USE_RECORD_CALL', 'Use Call on their record.', { subjectType: conversation.subjectType, subjectId: conversation.subjectId });
    }
    const call = await this.leadCalls.call(actor, conversation.phone, { type: CONVERSATION_SUBJECT, id: conversation.id });
    // Details bot v2 (owner, 18 Dec 2026): the call they asked for is being made, so "Wants a call" goes.
    if (conversation.urgentAt) await this.prisma.whatsAppConversation.update({ where: { id: conversation.id }, data: { urgentAt: null } });
    return call;
  }

  /** Register a new person from the conversation: name, heard from WhatsApp and a prefill reference for the number. */
  async registrationPrefill(actor: InboxActor, id: string) {
    const conversation = await this.load(actor, id);
    await this.assertCanAct(actor, conversation);
    // 16 Dec 2026: what the person told the details bot fills the form (name; a business's name for the business form).
    const details = botDetailsOf(conversation.botAnswers, conversation.botDoneAt);
    return {
      name: details?.name ?? conversation.profileName ?? '',
      businessName: details?.lookingFor === 'staff' ? details.workOrBusiness ?? '' : '',
      heardFrom: 'whatsapp',
      maskedPhone: shownNumber(conversation.phone),
      prefillRef: issueRegistrationPrefill(conversation.phone, actor.id, this.clock.now()),
    };
  }

  /** A person answered: the wait stops, the bells clear. */
  private async answered(conversation: WhatsAppConversation, actor: InboxActor, now: Date, historyTemplate: string | null) {
    const updated = await this.prisma.whatsAppConversation.update({
      where: { id: conversation.id },
      data: {
        lastOutboundAt: now,
        waitingSince: null,
        waitCountedAt: null,
        waitingWorkSeconds: 0,
        teamLeadAlertedAt: null,
        managerAlertedAt: null,
        escalatedAt: null,
      },
    });
    // Owner, 22 Dec 2026: "even after sending the message, the number is not gone". Whoever answers (the agent or a senior),
    // the chat's unread number goes; a message that came in while the answer was being sent keeps it.
    const cleared = await this.prisma.whatsAppConversation.updateMany({
      where: { id: conversation.id, unreadCount: { gt: 0 }, lastInboundAt: conversation.lastInboundAt },
      data: { unreadCount: 0 },
    });
    if (cleared.count > 0) this.publishUpdate(conversation.assignedStaffId, conversation.id);
    await this.notifications.clear(
      { kind: WAITING_NOTIFICATION_KIND, subjectType: CONVERSATION_SUBJECT, subjectId: conversation.id },
      { byStaffId: actor.id, reason: 'answered' },
      now,
    );
    if (historyTemplate && updated.subjectType && updated.subjectId) await this.logHistory(updated, historyTemplate, 'sent');
  }

  /**
   * "We contacted them" (owner, 30 Dec 2026): the team reached the person another way (a call, at the office), so the chat no longer
   * waits. Nothing is sent, the chat stays open and an unread message stays unread; when they write again it waits again.
   */
  async contacted(actor: InboxActor, id: string): Promise<{ contacted: true }> {
    const conversation = await this.load(actor, id);
    await this.assertCanAct(actor, conversation);
    const now = this.clock.now();
    // Pressed twice, or answered by a colleague a moment ago: nothing changes and nothing is written.
    const { count } = await this.prisma.whatsAppConversation.updateMany({
      where: { id: conversation.id, waitingSince: { not: null } },
      data: { waitingSince: null, waitCountedAt: null, waitingWorkSeconds: 0, teamLeadAlertedAt: null, managerAlertedAt: null, escalatedAt: null, urgentAt: null },
    });
    if (!count) return { contacted: true };
    await this.notifications.clear(
      { kind: WAITING_NOTIFICATION_KIND, subjectType: CONVERSATION_SUBJECT, subjectId: conversation.id },
      { byStaffId: actor.id, reason: 'contacted' },
      now,
    );
    await this.audit.log({
      actorId: actor.id,
      action: 'whatsapp.conversation_contacted',
      entityType: 'whatsapp_conversation',
      entityCode: conversation.id,
      before: { waitingSince: conversation.waitingSince?.toISOString() ?? null },
      after: { waitingSince: null },
      changedFields: ['waitingSince'],
    });
    this.publishUpdate(conversation.assignedStaffId, conversation.id);
    return { contacted: true };
  }

  /**
   * Chat labels (owner, 18 Dec 2026): put a label on (on: true) or take it off (on: false). Same people as a
   * reply (load + assertCanAct), on an open or a closed chat. A change that changes nothing writes nothing.
   * Audited with the labels before and after; the assigned agent's screens (and the actor's) refresh live.
   */
  async setLabel(actor: InboxActor, id: string, label: unknown, on: unknown): Promise<{ labels: string[] }> {
    const conversation = await this.load(actor, id);
    await this.assertCanAct(actor, conversation);
    const wanted = parseWhatsAppLabel(label);
    if (typeof on !== 'boolean') throw new BadRequestException('on must be true or false');
    // One statement each way, so two people changing different labels at once never undo each other.
    const changed = on
      ? (await this.prisma.whatsAppConversation.updateMany({ where: { id: conversation.id, NOT: { labels: { has: wanted } } }, data: { labels: { push: wanted } } })).count
      : await this.prisma.$executeRaw`UPDATE "WhatsAppConversation" SET "labels" = array_remove("labels", ${wanted}), "updatedAt" = NOW() WHERE "id" = ${conversation.id} AND ${wanted} = ANY("labels")`;
    const fresh = await this.prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: conversation.id }, select: { labels: true, assignedStaffId: true } });
    const after = orderedLabels(fresh.labels);
    if (changed > 0) {
      // "Before" is the chat just before this change (another label changed at the same moment is in both).
      const before = on ? after.filter((l) => l !== wanted) : orderedLabels([...after, wanted]);
      await this.audit.log({
        actorId: actor.id,
        action: on ? 'whatsapp.conversation_label_added' : 'whatsapp.conversation_label_removed',
        entityType: 'whatsapp_conversation',
        entityCode: conversation.id,
        before: { labels: before },
        after: { labels: after },
        changedFields: ['labels'],
      });
      this.publishUpdate(fresh.assignedStaffId, conversation.id);
      if (fresh.assignedStaffId !== actor.id) this.publishUpdate(actor.id, conversation.id);
    }
    return { labels: after };
  }

  /** Close the lead with an outcome (every WhatsApp lead ends with one). */
  async close(actor: InboxActor, id: string, outcome: unknown, note: unknown, extra: OutcomeInput = {}) {
    const conversation = await this.load(actor, id);
    await this.assertCanAct(actor, conversation);
    // Owner, 21 Dec 2026: the one outcome list (contact-outcomes.ts). The six old values still work and are mapped.
    const isOld = typeof outcome === 'string' && (CONVERSATION_OUTCOMES as readonly string[]).includes(outcome);
    // "registered" and "not_interested" exist in both lists: sent without any new-style field (reasons, date, month) they are the old call and keep the old rules.
    const newStyle = extra.reasons !== undefined || extra.reason !== undefined || extra.followUpAt !== undefined || extra.month !== undefined;
    const isNewCode = isContactOutcome(outcome) && (!isOld || newStyle);
    if (!isNewCode && !isOld && !isContactOutcome(outcome)) {
      throw new BadRequestException(`outcome must be one of ${CONTACT_OUTCOME_CODES.join(', ')}`);
    }
    const now0 = this.clock.now();
    const valid = isNewCode
      ? validateOutcome({ ...extra, outcome, note: typeof note === 'string' ? note : extra.note }, now0)
      : this.contactOutcomes?.legacyValid(mapOldOutcome(outcome as string)!, { note: typeof note === 'string' ? note.trim() : null }) ?? null;
    const text = typeof note === 'string' ? note.trim().slice(0, 500) : '';
    let subjectType = conversation.subjectType;
    let subjectId = conversation.subjectId;
    // "Registered / link sent" needs the record (a link can only be sent to a person who has one).
    if (outcome === 'registered' && !subjectId) {
      const subject = await this.matchByPhone(conversation.phone);
      if (!subject) {
        throw codedError(HttpStatus.CONFLICT, 'NOT_REGISTERED_YET', 'No record has this WhatsApp number yet. Register them with this number first, or link the record by its ID.');
      }
      subjectType = subject.type;
      subjectId = subject.id;
    }
    const now = this.clock.now();
    const updated = await this.prisma.whatsAppConversation.update({
      where: { id: conversation.id },
      data: {
        status: 'closed',
        outcome: outcome as string,
        outcomeNote: text || null,
        closedAt: now,
        closedByStaffId: actor.id,
        waitingSince: null,
        waitCountedAt: null,
        waitingWorkSeconds: 0,
        // Closed means handled: nothing left unread in a closed chat, and no "Wants a call" (details bot v2).
        unreadCount: 0,
        urgentAt: null,
        subjectType,
        subjectId,
      },
    });
    this.publishUpdate(updated.assignedStaffId, updated.id);
    await this.notifications.clear(
      { kind: WAITING_NOTIFICATION_KIND, subjectType: CONVERSATION_SUBJECT, subjectId: conversation.id },
      { byStaffId: actor.id, reason: 'closed' },
      now,
    );
    await this.audit.log({
      actorId: actor.id,
      action: 'whatsapp.conversation_closed',
      entityType: 'whatsapp_conversation',
      entityCode: conversation.id,
      after: { outcome, subjectType, subjectId },
      reason: text || null,
    });
    if (updated.subjectType && updated.subjectId) await this.logHistory(updated, `whatsapp_outcome_${outcome}`, 'sent');
    if (valid && this.contactOutcomes) {
      await this.contactOutcomes.write({
        channel: 'whatsapp',
        source: this.contactOutcomes.sourceOfChat(conversation),
        staffId: actor.id,
        valid,
        phone: conversation.phone,
        subjectType: updated.subjectType,
        subjectId: updated.subjectId,
        conversationId: conversation.id,
        openedAt: conversation.openedAt,
        now,
      });
    }
    return { closed: true, outcome };
  }

  /** Link a new lead to the record made for them (by its ID, e.g. JS-00012). */
  async link(actor: InboxActor, id: string, code: unknown, reason?: unknown) {
    const conversation = await this.load(actor, id);
    await this.assertCanAct(actor, conversation);
    const value = typeof code === 'string' ? code.trim().toUpperCase() : '';
    type Found = Subject & { phones: Array<string | null> };
    let subject: Found | null = null;
    if (value.startsWith('JS-')) {
      const row = await this.prisma.jobSeeker.findUnique({ where: { code: value }, select: { id: true, code: true, name: true, anonymisedAt: true, phone: true, whatsappPhone: true } });
      if (row && !row.anonymisedAt) subject = { type: 'job_seeker', id: row.id, code: row.code, name: row.name, phones: [row.phone, row.whatsappPhone] };
    } else if (value.startsWith('BZ-')) {
      const row = await this.prisma.business.findUnique({ where: { code: value }, select: { id: true, code: true, name: true, anonymisedAt: true, phone: true, contactWhatsAppPhone: true } });
      if (row && !row.anonymisedAt) subject = { type: 'business', id: row.id, code: row.code, name: row.name, phones: [row.phone, row.contactWhatsAppPhone] };
    } else if (value.startsWith('RF-')) {
      const row = await this.prisma.referral.findUnique({ where: { code: value }, select: { id: true, code: true, name: true, anonymisedAt: true, phone: true, whatsappPhone: true } });
      if (row && !row.anonymisedAt) subject = { type: 'referral', id: row.id, code: row.code, name: row.name, phones: [row.phone, row.whatsappPhone] };
    }
    if (!subject) throw new NotFoundException('No record with that ID');
    // Only a record with this WhatsApp number links by itself; anything else is a Team Lead's decision.
    const sameNumber = subject.phones.some((p) => p && mobileLookupValues(conversation.phone).includes(normaliseIndianMobile(p)!));
    const why = typeof reason === 'string' ? reason.trim().slice(0, 300) : '';
    if (!sameNumber) {
      if (!OFFICE_ROLES.has(actor.role)) {
        throw codedError(HttpStatus.CONFLICT, 'NUMBER_DOES_NOT_MATCH', "That record has another number. Ask your Team Lead to link it.");
      }
      if (!why) throw new BadRequestException('Linking a record with another number needs a reason');
      if (!(await this.recordInScope(actor, subject.type, subject.id))) throw new NotFoundException('No record with that ID');
    }
    const updated = await this.prisma.whatsAppConversation.update({
      where: { id: conversation.id },
      data: { subjectType: subject.type, subjectId: subject.id },
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'whatsapp.conversation_linked',
      entityType: 'whatsapp_conversation',
      entityCode: conversation.id,
      before: { subjectType: conversation.subjectType, subjectId: conversation.subjectId },
      after: { subjectType: subject.type, subjectId: subject.id, sameNumber },
      reason: why || null,
    });
    // History rows already written stay with whoever they were written for; from now on this record's.
    await this.logHistory(updated, 'whatsapp_conversation', 'received');
    return { linked: true, person: { type: subject.type, id: subject.id, code: subject.code, name: subject.name } };
  }

  /** A Team Lead links only records of their team (or with no owner); a Manager those under them; the CEO any. */
  private async recordInScope(actor: InboxActor, subjectType: string, subjectId: string): Promise<boolean> {
    if (actor.role === 'ceo') return true;
    const owners = await ownAgentsOf(this.prisma, subjectType, subjectId);
    if (owners.length === 0) return true;
    if (actor.role === 'team_lead') return new OwnTeam(this.prisma).includesAny(actor.id, owners);
    const under = await this.scope.peopleUnder(actor.id);
    return owners.some((o) => o === actor.id || under.includes(o));
  }

  /** A call agent takes an unassigned conversation, for himself only. */
  async take(actor: InboxActor, id: string) {
    if (actor.role !== 'call_agent') throw new ForbiddenException('Only a call agent takes a conversation');
    const row = typeof id === 'string' && id.length <= 64 ? await this.prisma.whatsAppConversation.findUnique({ where: { id } }) : null;
    // Another agent's conversation is not his to see (404, like the thread).
    if (!row || row.status !== 'open' || (row.assignedStaffId && row.assignedStaffId !== actor.id)) throw new NotFoundException('Conversation not found');
    const now = this.clock.now();
    const done = await this.prisma.whatsAppConversation.updateMany({
      where: { id, assignedStaffId: null, status: 'open' },
      data: { assignedStaffId: actor.id, assignedAt: now, assignmentReason: 'taken' },
    });
    if (done.count === 0) throw codedError(HttpStatus.CONFLICT, 'ALREADY_TAKEN', 'Another agent already has it.');
    this.publishUpdate(actor.id, id);
    return { taken: true };
  }

  /** Team Lead (own team), Manager (people under them) or CEO hands a conversation to a call agent. */
  async reassign(actor: InboxActor, id: string, staffId: unknown) {
    if (!OFFICE_ROLES.has(actor.role)) throw new ForbiddenException('Not allowed');
    const conversation = await this.load(actor, id);
    if (typeof staffId !== 'string' || !staffId) throw new BadRequestException('staffId is required');
    const target = await this.prisma.staff.findFirst({ where: { id: staffId, role: 'call_agent', status: 'active' }, select: { id: true, code: true } });
    if (!target) throw new BadRequestException('Pick an active call agent');
    const team = await this.teamIds(actor);
    if (team && !team.includes(target.id)) throw new ForbiddenException('That agent is not in your team');
    const now = this.clock.now();
    await this.prisma.whatsAppConversation.update({
      where: { id: conversation.id },
      data: { assignedStaffId: target.id, assignedAt: now, assignmentReason: 'manual', escalatedAt: null, escalatedFromStaffId: null },
    });
    // Both agents' screens refresh: the new one gets the chat, the old one loses it.
    this.publishUpdate(target.id, conversation.id);
    if (conversation.assignedStaffId && conversation.assignedStaffId !== target.id) this.publishUpdate(conversation.assignedStaffId, conversation.id);
    await this.audit.log({
      actorId: actor.id,
      action: 'whatsapp.conversation_assigned',
      entityType: 'whatsapp_conversation',
      entityCode: conversation.id,
      before: { assignedStaffId: conversation.assignedStaffId },
      after: { assignedStaffId: target.id },
    });
    return { assigned: true, staffCode: target.code };
  }

  /**
   * Leave / no-show handover hook (for the leave approval, Builder B): moves an
   * agent's open WhatsApp conversations and partner leads to the teammate the
   * Team Lead picked, or (toStaffId null) leaves them unassigned so the next
   * sweep spreads them across the agents on shift (fewest open first).
   * Audited by the caller's approval; returns how many moved.
   */
  async handOver(fromStaffId: string, toStaffId: string | null, now: Date = this.clock.now()) {
    const conversations = await this.prisma.whatsAppConversation.updateMany({
      where: { assignedStaffId: fromStaffId, status: 'open' },
      data: { assignedStaffId: toStaffId, assignedAt: toStaffId ? now : null, assignmentReason: toStaffId ? 'manual' : null },
    });
    const leads = await this.prisma.referralLead.updateMany({
      where: { assignedStaffId: fromStaffId, status: 'open' },
      data: { assignedStaffId: toStaffId, assignedAt: toStaffId ? now : null },
    });
    return { conversations: conversations.count, referralLeads: leads.count };
  }

  /** The Team Lead's WhatsApp widget: what waits, for how long, with whom. */
  async overview(actor: InboxActor) {
    if (!OFFICE_ROLES.has(actor.role)) throw new ForbiddenException('Not allowed');
    const now = this.clock.now();
    const where = await this.visibleWhere(actor);
    // 21 Dec 2026 (flood board): every number here is a COUNT (or a group of COUNTs), never "load 500 rows and count them",
    // so it stays right and cheap when thousands of chats are open.
    const openWhere: Prisma.WhatsAppConversationWhereInput = { AND: [{ status: 'open' }, where] };
    const waitingWhere: Prisma.WhatsAppConversationWhereInput = { AND: [{ status: 'open', waitingSince: { not: null } }, where] };
    const team = await this.teamIds(actor);
    const agents = (await this.leadAgentsAt(now)).filter((a) => !team || team.includes(a.id));
    const staff = agents.length
      ? await this.prisma.staff.findMany({ where: { id: { in: agents.map((a) => a.id) } }, select: { id: true, code: true, name: true } })
      : [];
    const todayStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const [openCount, waitingCount, waitingOver5Count, waitingOver15Count, unassignedCount, escalatedCount, waitingEscalatedByAgent, openByAgent, waitingByAgent, waitingRows, closedToday, leadsOpen, leadsUnassigned] = await Promise.all([
      this.prisma.whatsAppConversation.count({ where: openWhere }),
      this.prisma.whatsAppConversation.count({ where: waitingWhere }),
      this.prisma.whatsAppConversation.count({ where: { AND: [waitingWhere, { waitingWorkSeconds: { gte: SCREEN_RED_SECONDS } }] } }),
      this.prisma.whatsAppConversation.count({ where: { AND: [waitingWhere, { waitingWorkSeconds: { gte: TEAM_LEAD_ALERT_SECONDS } }] } }),
      this.prisma.whatsAppConversation.count({ where: { AND: [openWhere, { assignedStaffId: null }] } }),
      this.prisma.whatsAppConversation.count({ where: { AND: [waitingWhere, { escalatedAt: { not: null } }] } }),
      this.prisma.whatsAppConversation.groupBy({ by: ['assignedStaffId'], where: { AND: [waitingWhere, { escalatedAt: { not: null } }] }, _count: { _all: true } }),
      this.prisma.whatsAppConversation.groupBy({ by: ['assignedStaffId'], where: openWhere, _count: { _all: true } }),
      this.prisma.whatsAppConversation.groupBy({ by: ['assignedStaffId'], where: waitingWhere, _count: { _all: true } }),
      // Only the 20 longest-waiting rows are read in full (the widget's list).
      this.prisma.whatsAppConversation.findMany({ where: waitingWhere, orderBy: [{ waitingSince: 'asc' }, { id: 'asc' }], take: 20 }),
      this.prisma.whatsAppConversation.count({ where: { AND: [{ status: 'closed', closedAt: { gte: todayStart } }, where] } }),
      this.prisma.referralLead.count({ where: { status: 'open', ...(team ? { OR: [{ assignedStaffId: null }, { assignedStaffId: { in: team } }] } : {}) } }),
      this.prisma.referralLead.count({ where: { status: 'open', assignedStaffId: null } }),
    ]);
    const today = istDayStart(now);
    const [adChats, todaysMessages] = await Promise.all([
      this.prisma.whatsAppConversation.findMany({
        where: { AND: [{ adSourceId: { not: null }, adAt: { gte: today } }, where] },
        select: { adSourceId: true, adHeadline: true },
        take: 5000,
      }),
      this.prisma.whatsAppMessage.findMany({
        where: { createdAt: { gte: today }, conversation: { is: where } },
        orderBy: [{ conversationId: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { conversationId: true, direction: true, sentByStaffId: true, createdAt: true },
        take: 20000,
      }),
    ]);
    // Chats opened today (IST) by ad.
    const byAd = new Map<string, { headline: string | null; sourceId: string; chats: number }>();
    for (const c of adChats) {
      const entry = byAd.get(c.adSourceId!) ?? { headline: c.adHeadline, sourceId: c.adSourceId!, chats: 0 };
      entry.chats += 1;
      entry.headline = entry.headline ?? c.adHeadline;
      byAd.set(c.adSourceId!, entry);
    }
    const adsToday = [...byAd.values()].sort((a, b) => b.chats - a.chats || a.sourceId.localeCompare(b.sourceId));
    // Minutes from a chat's first waiting message to the agent's first reply (today IST), the median per agent.
    const replyMinutes = new Map<string, number[]>();
    let waitStart: { conversationId: string; at: Date } | null = null;
    const counted = new Set<string>();
    for (const m of todaysMessages) {
      if (waitStart && waitStart.conversationId !== m.conversationId) waitStart = null;
      if (m.direction === 'in') {
        if (!waitStart) waitStart = { conversationId: m.conversationId, at: m.createdAt };
      } else if (m.sentByStaffId && waitStart && !counted.has(m.conversationId)) {
        counted.add(m.conversationId);
        const list = replyMinutes.get(m.sentByStaffId) ?? [];
        list.push(Math.max(0, (m.createdAt.getTime() - waitStart.at.getTime()) / 60_000));
        replyMinutes.set(m.sentByStaffId, list);
        waitStart = null;
      }
    }
    // 9 Dec 2026: everything waiting for each agent, an absent one's too (the Team Lead sees it and reassigns with
    // POST /whatsapp/conversations/:id/assign and POST /referral-leads/:id/assign).
    const leadWhere: Prisma.ReferralLeadWhereInput = { status: 'open', firstCalledAt: null, assignedStaffId: team ? { in: team } : { not: null } };
    const [leadsByAgent, leadsEscalatedByAgent] = await Promise.all([
      this.prisma.referralLead.groupBy({ by: ['assignedStaffId'], where: leadWhere, _count: { _all: true } }),
      this.prisma.referralLead.groupBy({ by: ['assignedStaffId'], where: { ...leadWhere, escalatedAt: { not: null } }, _count: { _all: true } }),
    ]);
    const countOf = (groups: Array<{ assignedStaffId: string | null; _count: { _all: number } }>, id: string | null) => groups.find((g) => g.assignedStaffId === id)?._count._all ?? 0;
    const waitingList = [];
    for (const r of waitingRows) {
      waitingList.push({
        id: r.id,
        name: await this.displayName(r),
        waitingWorkMinutes: Math.floor(r.waitingWorkSeconds / 60),
        over5: r.waitingWorkSeconds >= SCREEN_RED_SECONDS,
        waitingSince: r.waitingSince!.toISOString(),
        assignedTo: staff.find((s) => s.id === r.assignedStaffId) ?? (r.assignedStaffId ? { id: r.assignedStaffId, code: '', name: '' } : null),
      });
    }
    return {
      open: openCount,
      waiting: waitingCount,
      /** Red on the Team Lead's screen: waited 5 working minutes or more (the bell still rings at 15). */
      waitingOver5: waitingOver5Count,
      waitingOver15: waitingOver15Count,
      morningShare: await this.morningShareToday(team, now),
      unassigned: unassignedCount,
      closedLast24h: closedToday,
      referralLeadsOpen: leadsOpen,
      referralLeadsUnassigned: leadsUnassigned,
      waitingTooLong: escalatedCount + leadsEscalatedByAgent.reduce((sum, g) => sum + g._count._all, 0),
      adsToday,
      onShift: agents.filter((a) => a.onShift).length,
      agents: await Promise.all(agents.map(async (a) => {
        const [mine, myLeads] = await Promise.all([
          this.prisma.whatsAppConversation.findMany({ where: { AND: [waitingWhere, { assignedStaffId: a.id }] }, orderBy: [{ waitingSince: 'asc' }, { id: 'asc' }], take: 20 }),
          this.prisma.referralLead.findMany({
            where: { ...leadWhere, assignedStaffId: a.id },
            orderBy: { createdAt: 'asc' },
            take: 20,
            select: { id: true, name: true, assignedAt: true, assignmentReason: true, createdAt: true, escalatedAt: true },
          }),
        ]);
        const waitingItems = [];
        for (const r of mine) {
          waitingItems.push({
            kind: 'conversation' as const,
            id: r.id,
            name: await this.displayName(r),
            waitingSince: r.waitingSince!.toISOString(),
            assignedAt: r.assignedAt?.toISOString() ?? null,
            assignmentReason: r.assignmentReason ?? null,
            waitingTooLongAt: r.escalatedAt?.toISOString() ?? null,
          });
        }
        for (const l of myLeads) {
          waitingItems.push({
            kind: 'referral_lead' as const,
            id: l.id,
            name: l.name,
            waitingSince: l.createdAt.toISOString(),
            assignedAt: l.assignedAt?.toISOString() ?? null,
            assignmentReason: l.assignmentReason ?? null,
            waitingTooLongAt: l.escalatedAt?.toISOString() ?? null,
          });
        }
        return {
          ...staff.find((s) => s.id === a.id)!,
          onShift: a.onShift,
          onLeave: Boolean(a.onLeave),
          open: countOf(openByAgent, a.id),
          waiting: countOf(waitingByAgent, a.id),
          leadsWaiting: countOf(leadsByAgent, a.id),
          waitingTooLong: countOf(waitingEscalatedByAgent, a.id) + countOf(leadsEscalatedByAgent, a.id),
          firstReplyMinutesToday: ((m) => (m === null ? null : Math.round(m * 10) / 10))(median(replyMinutes.get(a.id) ?? [])),
          waitingItems,
        };
      })),
      waitingList,
    };
  }

  /** Every conversation is a tracked lead: it shows in the person's message history. */
  private async logHistory(conversation: WhatsAppConversation, template: string, status: string) {
    await this.prisma.messageLog.create({
      data: {
        channel: 'whatsapp',
        template,
        subjectType: conversation.subjectType!,
        subjectId: conversation.subjectId!,
        relatedType: CONVERSATION_SUBJECT,
        relatedId: conversation.id,
        status,
        sentAt: status === 'sent' ? this.clock.now() : null,
      },
    });
  }

  // ---- Agents send photos, voice notes and files (18 Dec 2026, whatsapp-media-send.service.ts): the text reply's rules ----

  /** The chat, if this person may see it (else 404), as opening it. */
  async visibleConversation(actor: InboxActor, id: string): Promise<WhatsAppConversation> {
    return this.load(actor, id);
  }

  /** The chat, if this person may write in it (the text reply's rule: its agent, or a senior who sees it). */
  async writableConversation(actor: InboxActor, id: string): Promise<WhatsAppConversation> {
    const conversation = await this.load(actor, id);
    await this.assertCanAct(actor, conversation);
    return conversation;
  }

  /** True while free messages may go (24 hours after the person's last message). */
  freeWindowOpen(conversation: WhatsAppConversation, now: Date): boolean {
    return this.windowOf(conversation, now).windowOpen;
  }

  /** After a free message: the chat's preview, time and live event; when it went, the wait stops as for a text reply. */
  async afterFreeMessage(conversation: WhatsAppConversation, actor: InboxActor, preview: string, at: Date, sent: boolean) {
    await this.noteOutgoing(conversation, preview, at);
    if (sent) await this.answered(conversation, actor, at, 'whatsapp_reply');
  }
}
