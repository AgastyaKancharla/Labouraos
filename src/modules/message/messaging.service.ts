import { NUMBER_LIMIT_CODES, whatsappOnHold } from '../../common/whatsapp/limit-hold';
import { noCodeProofOn } from '../../common/number-proof/no-code-proof';
import { linkTargetPhone } from '../../common/number-proof/link-target-phone';
import { SmsNotAvailableException, smsCodesAvailable } from '../../common/otp/sms-availability';
import { OwnTeam } from '../../common/rbac/own-team';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  Optional,
} from '@nestjs/common';
import { MessageLog } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import { canAdvanceMessageStatus } from './message-status';
import { dltTemplateId, SMS_PROVIDER, SmsProvider } from './sms.provider';
import { callStatusSignatureMatches } from '../call/call-signature';
import { getCalendarPartsInTimezone } from '../../common/time/period-boundary';
import { normaliseIndianMobile } from '../../common/phone/indian-mobile';
import { blocksFor, ContactBlockKind, phoneHash } from '../call/contact-block';
import { recordTestModeLink } from '../../common/test-mode-link';
import { recordTestOutbox } from './test-outbox';
import { runWithOutboxSubject } from '../../common/safe-recipients/safe-recipients';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { isNoWhatsAppError } from '../../common/whatsapp/real-whatsapp.provider';
import { addWorkingTime, inWorkingHours, isNoWhatsApp, markNoWhatsApp } from './no-whatsapp';
import { staleSmsBackupReason } from './sms-backup-relevance';
import { whatsappProblemOf } from './whatsapp-problem';
import { NotificationService } from '../notification/notification.service';
import { notificationLink } from '../notification/notification.constants';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { renderTemplate, TEMPLATES_AWAITING_APPROVAL } from './whatsapp-templates';
import { TEMPLATE_FALLBACKS, templateApproved, whatsappTemplateFor } from './template-approval';
import { mobileLookupValues } from '../../common/phone/indian-mobile';

export interface SendMessageInput {
  channel: 'sms' | 'whatsapp';
  template: string;
  subjectType: string;
  subjectId: string;
  relatedType?: string | null;
  relatedId?: string | null;
  variables?: Record<string, string>;
  recipientPhone?: string;
  /**
   * A sent SMS or WhatsApp to a job seeker counts as the message leg of a
   * no-pickup day (the hit rule) unless this is false. Informational messages
   * (registration done, nudges, links, conversation replies) pass false: they
   * are not the "we tried to call you" notice.
   */
  contactAttempt?: boolean;
  /**
   * An agent answering someone who wrote to us first. Only then may a message
   * reach a person with a live "wrong number" or "do not call" block; every
   * automatic message is skipped (recorded with status `blocked`).
   */
  agentReply?: boolean;
}

/** Records a message can be about that carry a person's phone (and so a contact block). */
/** The link messages that go as a chat message when the switch link_chat_only is on. */
export const CHAT_ONLY_LINK_TEMPLATES: ReadonlySet<string> = new Set([
  'consent_link', 'first_payment_link', 'agreement_link', 'referral_terms_link', 'payment_request', 'payment_only_link',
  'js_consent_link', 'js_pay_first', 'js_pay_full', 'js_pay_balance', 'biz_pay_link',
]);

/**
 * The messages the software sends by itself, with no one pressing a button (owner, 22 Dec 2026): stopped as a group by the
 * switch `auto_messages`. Not here: links an agent sends, chat replies, receipts, interview and joining messages, verification
 * codes, and the first message of a chat an agent starts (laboura_reach_out).
 */
export const AUTOMATIC_TEMPLATES: ReadonlySet<string> = new Set([
  'missed_call_thanks', 'missed_call_closed', 'call_attempt_notice',
  'registration_stopped', 'payment_stuck', 'details_saved_pay_next', 'payment_received_id_left', 'id_check_reminder',
  'js_steps_left_details', 'js_steps_left_pay', 'biz_steps_left_agreement', 'biz_steps_left_pay',
  'rp_steps_left_terms', 'rp_steps_left_selfie', 'rp_steps_left_id', 'rp_steps_left_upi',
  'future_follow_up',
]);

/** Sent by the 2-minute job, which tries again by itself. */
const WAITS_ON_HOLD: ReadonlySet<string> = new Set([...AUTOMATIC_TEMPLATES, 'registration_successful']);

const PERSON_SUBJECTS = new Set(['job_seeker', 'business', 'referral']);

/** WhatsApp first, SMS when WhatsApp is not available or fails (21 Nov, rev 202). */
export interface PreferWhatsAppResult {
  /** The channel that carried it, or null when nothing went out. */
  channel: 'whatsapp' | 'sms' | null;
  status: 'sent' | 'failed' | 'blocked';
  whatsappMessageId: string | null;
  smsMessageId: string | null;
  /** The message-log row that carried it (else the last one tried), or null when nothing was logged. */
  id: string | null;
  /** Meta's error code when nothing went and SMS is off (there is no other channel to try). */
  errorCode?: string | null;
}

/** Meta refuses the Rs 99 template itself: it does not exist, has other details, or is paused or switched off. */
const TEMPLATE_UNUSABLE_CODES: ReadonlySet<string> = new Set(['132000', '132001', '132015', '132016']);

/** When Meta refuses a template as unusable, the same link goes once in an approved one. */
const STAND_IN_TEMPLATES: Readonly<Record<string, string>> = { first_payment_link: 'consent_link', ...TEMPLATE_FALLBACKS };

/**
 * The exceptions that always go on both WhatsApp and SMS (Master Guide rev 211):
 * interview offers and "we tried to call you". With the call they are the three
 * ways of reaching a job seeker, and the hit rule needs proof of all of them
 * (InterviewService.processDueReplies, the no-pickup evaluation). They never get
 * an SMS backup: the SMS already went.
 */
export const BOTH_CHANNEL_TEMPLATES = ['interview_offer', 'call_attempt_notice'] as const;

/** A WhatsApp with no "delivered" or "read" within this much working time (9 AM–9 PM) gets its SMS once. */
export const SMS_BACKUP_AFTER_MS = 60 * 60 * 1000;

/** Where a WhatsApp message's SMS backup stands (MessageLog.smsBackup). */
export const SMS_BACKUP = {
  pending: 'pending',
  sending: 'sending',
  sent: 'sent',
  notNeeded: 'not_needed',
  failed: 'failed',
  skipped: 'skipped',
} as const;

interface BackupPayload {
  v: Record<string, string>;
  p: string;
  a: boolean;
}

function backupKey(): Buffer {
  return createHash('sha256').update(`laboura:sms-backup:${process.env.JWT_SECRET ?? ''}`).digest();
}

/** The backup SMS's variables (they can carry live link tokens) are stored only sealed, never in the clear. */
export function sealBackupPayload(payload: BackupPayload): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', backupKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function openBackupPayload(sealed: string | null | undefined): BackupPayload | null {
  if (!sealed) return null;
  try {
    const raw = Buffer.from(sealed, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', backupKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')) as BackupPayload;
  } catch {
    return null;
  }
}

/** The ContactBlock kinds that stop messages to a person (src/modules/call/contact-block.ts). */
export const MESSAGE_BLOCKING_OUTCOMES = ['do_not_call', 'wrong_number'] as const;
export type MessageBlockKind = ContactBlockKind;

/**
 * Templates that still go to a blocked person (21 Nov review; owner to confirm).
 * - wrong number: nothing (it is someone else's phone). OTPs are sent by
 *   OtpService, never through MessagingService, so they are not stopped here.
 * - do not call: money records the person is owed (receipts, refund notices).
 */
export const MESSAGE_BLOCK_EXEMPT_TEMPLATES: Record<MessageBlockKind, readonly string[]> = {
  wrong_number: [],
  do_not_call: ['payment_receipt', 'payment_active', 'refund_notice', 'refund_paid'],
};

/** SHA-256 of the 10 national digits (ContactBlock.phoneHash). */
export const contactPhoneHash = phoneHash;

export interface MessageActor {
  id: string;
  role: string;
}

/**
 * The messages that carry a person's own onboarding link (the one that opens their registration, agreement, partner terms or
 * vacancy confirmation page). With NO_CODE_PROOF on they go to the number the link was made for (owner rule, 13 Dec 2026).
 * Payout, other-payer, interview and invoice links are not here: they keep going to the main phone.
 */
export const ONBOARDING_LINK_TEMPLATES: ReadonlySet<string> = new Set([
  'consent_link', 'js_consent_link', 'js_pay_first', 'js_pay_full', 'agreement_link', 'referral_terms_link', 'vacancy_confirm_link',
  'registration_stopped', 'payment_stuck', 'details_saved_pay_next', 'payment_received_id_left', 'id_check_reminder',
  'js_steps_left_details', 'js_steps_left_pay', 'biz_steps_left_agreement',
  'rp_steps_left_terms', 'rp_steps_left_selfie', 'rp_steps_left_id', 'rp_steps_left_upi',
]);

@Injectable()
export class MessagingService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(WHATSAPP_PROVIDER) private readonly whatsapp: WhatsAppProvider,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
    @Optional() private readonly notifications?: NotificationService,
    @Optional() private readonly switches?: RuntimeSwitchService,
  ) {}

  /**
   * Owner, 22 Dec 2026: Meta lets us start only about 250 conversations a day. With the switch link_chat_only on (the
   * default), these links go as a normal WhatsApp message in the person's chat while the 24-hour window is open (they wrote
   * to us in the last 24 hours). Owner, 28 Dec 2026: with the window closed, or when the chat message is refused, the link
   * still goes, as the approved template ('not_chat').
   */
  private async linkSentAsChat(phone: string, template: string, variables: Record<string, string>): Promise<{ messageId: string | null } | 'not_chat'> {
    if (!CHAT_ONLY_LINK_TEMPLATES.has(template) || !this.switches || !this.whatsapp.sendTextMessage) return 'not_chat';
    if (!(await this.switches.isOn('link_chat_only'))) return 'not_chat';
    const conversation = await this.prisma.whatsAppConversation.findFirst({
      where: { phone: { in: mobileLookupValues(phone) } },
      select: { phone: true, lastInboundAt: true },
      orderBy: { lastInboundAt: 'desc' },
    });
    const windowOpen = Boolean(conversation?.lastInboundAt && conversation.lastInboundAt.getTime() + 24 * 60 * 60 * 1000 > Date.now());
    if (!conversation || !windowOpen) return 'not_chat';
    const text = renderTemplate(template, variables);
    const result = await this.whatsapp.sendTextMessage(conversation.phone, text);
    return result.status === 'failed' ? 'not_chat' : { messageId: result.messageId || null };
  }

  /**
   * Item 34 (3 Dec 2026): a WhatsApp refusal that stops messages for everyone (payment, a template
   * not approved or paused, the token, the account, the sending limit) gives the CEO and Finance one
   * bell per kind; it comes back only after they mark it done. Never blocks or fails the send.
   */
  private async raiseWhatsAppProblem(errorCode: string | null, template: string): Promise<void> {
    const problem = whatsappProblemOf(errorCode, template);
    if (!problem || !this.notifications) return;
    try {
      const people = await this.prisma.staff.findMany({ where: { role: { in: ['ceo', 'finance'] }, status: 'active' }, select: { id: true, role: true } });
      for (const person of people) {
        await this.notifications.open({
          recipientStaffId: person.id,
          kind: 'whatsapp_problem',
          title: problem.title,
          body: `${problem.body} (Meta error ${errorCode})`,
          link: notificationLink(person.role, 'whatsapp_problem'),
          subjectType: 'whatsapp',
          subjectId: problem.key,
        });
      }
    } catch {
      // The alert is a help; the message log keeps the error either way.
    }
  }

  /**
   * The one sending rule (Master Guide rev 211): WhatsApp first, SMS as backup.
   * - SMS off (SMS_PROVIDER_MODE=off): no SMS is tried or logged; the answer carries WhatsApp's error code.
   * - Nothing goes to a person with a live "wrong number" or "do not call" block
   *   (contactBlocksFor), unless the template is exempt (MESSAGE_BLOCK_EXEMPT_TEMPLATES).
   * - A number marked "No WhatsApp" gets the SMS straight away.
   * - WhatsApp refuses it: the SMS goes at once; when Meta says the number cannot
   *   get WhatsApp (131026) the number is marked "No WhatsApp".
   * - WhatsApp takes it: if no "delivered" or "read" comes within 1 working hour
   *   (9 AM–9 PM), or a "failed" comes first, the SMS goes once
   *   (sweepSmsBackups / applyProviderStatus). Never both when it was delivered.
   * The both-channel exceptions (BOTH_CHANNEL_TEMPLATES) use sendBoth instead.
   */
  async sendPreferWhatsApp(input: Omit<SendMessageInput, 'channel'>, now: Date = new Date()): Promise<PreferWhatsAppResult> {
    if (await this.automaticStopped(input)) {
      // Switch off: one 'blocked' row (so a reminder is not tried again and again), nothing sent, no SMS.
      const row = await this.send({ ...input, channel: 'whatsapp' });
      return { channel: null, status: 'blocked', whatsappMessageId: row?.id ?? null, smsMessageId: null, id: row?.id ?? null };
    }
    if (!input.agentReply && (await this.messagingBlocked(input.subjectType, input.subjectId, input.template))) {
      return { channel: null, status: 'blocked', whatsappMessageId: null, smsMessageId: null, id: null };
    }
    // Meta says we send too much (2 Jan 2027): what goes by itself waits for the next run, and leaves no failed row behind.
    if (!input.agentReply && !smsCodesAvailable() && WAITS_ON_HOLD.has(input.template) && (await whatsappOnHold(this.prisma, now))) {
      return { channel: null, status: 'failed', whatsappMessageId: null, smsMessageId: null, id: null, errorCode: NUMBER_LIMIT_CODES[0] };
    }
    const phone = normaliseIndianMobile(input.recipientPhone ?? (await this.defaultPhoneFor(input.template, input.subjectType, input.subjectId)));
    const withPhone = { ...input, ...(phone ? { recipientPhone: phone } : {}) };
    if (phone && (await isNoWhatsApp(this.prisma, phone))) {
      if (smsCodesAvailable()) return this.smsOnly(withPhone, null);
      // SMS off: nothing can reach this number. One failed row keeps the record of the try.
      const row = await this.prisma.messageLog.create({
        data: {
          channel: 'whatsapp', template: input.template, subjectType: input.subjectType, subjectId: input.subjectId,
          relatedType: input.relatedType ?? null, relatedId: input.relatedId ?? null, status: 'failed', errorCode: '131026', failedAt: now,
        },
      });
      return { channel: null, status: 'failed', whatsappMessageId: row.id, smsMessageId: null, id: row.id, errorCode: '131026' };
    }
    // Every message goes through send() (one row per channel), so callers and tests see each send.
    const waRow = await this.send({ ...withPhone, channel: 'whatsapp' });
    if (waRow?.status === 'sent') {
      // SMS off (the live setup, owner 10 Dec 2026: "no SMS, everything WhatsApp"): no SMS backup is planned.
      if (phone && waRow.id && smsCodesAvailable()) {
        await this.prisma.messageLog.update({
          where: { id: waRow.id },
          data: {
            smsBackup: SMS_BACKUP.pending,
            smsBackupDueAt: addWorkingTime(now, SMS_BACKUP_AFTER_MS),
            smsBackupPayload: sealBackupPayload({ v: input.variables ?? {}, p: phone, a: input.contactAttempt !== false }),
          },
        });
      }
      return { channel: 'whatsapp', status: 'sent', whatsappMessageId: waRow.id, smsMessageId: null, id: waRow.id };
    }
    const errorCode = await this.errorCodeOf(waRow);
    if (phone && isNoWhatsAppError(errorCode)) {
      await markNoWhatsApp(this.prisma, phone, { source: 'meta', errorCode });
    }
    if (!smsCodesAvailable()) {
      const status = waRow?.status === 'blocked' ? 'blocked' : 'failed';
      return { channel: null, status, whatsappMessageId: waRow?.id ?? null, smsMessageId: null, id: waRow?.id ?? null, errorCode };
    }
    return this.smsOnly(withPhone, waRow?.id ?? null);
  }

  /**
   * "Send by SMS" (the small button beside "Send on WhatsApp"): the agent chose
   * SMS, so no WhatsApp is tried. Same blocks as every message.
   */
  async sendBySms(input: Omit<SendMessageInput, 'channel'>): Promise<PreferWhatsAppResult> {
    if (!smsCodesAvailable()) throw new SmsNotAvailableException();
    if (!input.agentReply && (await this.messagingBlocked(input.subjectType, input.subjectId, input.template))) {
      return { channel: null, status: 'blocked', whatsappMessageId: null, smsMessageId: null, id: null };
    }
    return this.smsOnly(input, null);
  }

  /** WhatsApp first (sendPreferWhatsApp), or SMS only when the agent picked "Send by SMS". */
  async sendOn(channel: 'whatsapp' | 'sms' | undefined, input: Omit<SendMessageInput, 'channel'>): Promise<PreferWhatsAppResult> {
    return channel === 'sms' ? this.sendBySms(input) : this.sendPreferWhatsApp(input);
  }

  /**
   * The both-channel exceptions (BOTH_CHANNEL_TEMPLATES): WhatsApp and SMS
   * together, no backup. A number Meta says cannot get WhatsApp is still marked
   * "No WhatsApp" (the WhatsApp leg is tried anyway: the proof rules count it).
   */
  async sendBoth(input: Omit<SendMessageInput, 'channel'>): Promise<{ sms: ReturnType<MessagingService['toPublic']>; whatsapp: ReturnType<MessagingService['toPublic']> }> {
    const phone = input.recipientPhone ?? undefined;
    const [sms, whatsapp] = await Promise.all([
      this.send({ ...input, channel: 'sms' }),
      this.send({ ...input, channel: 'whatsapp' }),
    ]);
    const errorCode = await this.errorCodeOf(whatsapp);
    if (isNoWhatsAppError(errorCode)) {
      const target = normaliseIndianMobile(phone ?? (await this.phoneFor(input.subjectType, input.subjectId)));
      if (target) await markNoWhatsApp(this.prisma, target, { source: 'meta', errorCode });
    }
    return { sms, whatsapp };
  }

  /** Meta's error code on a failed WhatsApp row (null for anything else). */
  private async errorCodeOf(row: { id?: string | null; status?: string } | null | undefined): Promise<string | null> {
    if (!row?.id || row.status !== 'failed') return null;
    const stored = await this.prisma.messageLog.findUnique({ where: { id: row.id }, select: { errorCode: true } });
    return stored?.errorCode ?? null;
  }

  private async smsOnly(input: Omit<SendMessageInput, 'channel'>, whatsappMessageId: string | null): Promise<PreferWhatsAppResult> {
    const sms = await this.send({ ...input, channel: 'sms' });
    const status = sms?.status === 'sent' ? 'sent' : sms?.status === 'blocked' ? 'blocked' : 'failed';
    return {
      channel: status === 'sent' ? 'sms' : null,
      status,
      whatsappMessageId,
      smsMessageId: sms?.id ?? null,
      id: sms?.id ?? null,
    };
  }

  /**
   * True when no message may go to this person: a live "wrong number" or "do not
   * call" block (messagesBlocked in src/modules/call/contact-block.ts), unless the
   * template is exempt from that kind of block (MESSAGE_BLOCK_EXEMPT_TEMPLATES).
   */
  async messagingBlocked(subjectType: string | null | undefined, subjectId: string | null | undefined, template?: string): Promise<boolean> {
    if (!subjectType || !subjectId || !PERSON_SUBJECTS.has(subjectType)) return false;
    const blocks = await this.contactBlocksFor(subjectType, subjectId);
    for (const kind of blocks) {
      if (!template || !MESSAGE_BLOCK_EXEMPT_TEMPLATES[kind].includes(template)) return true;
    }
    return false;
  }

  /**
   * The live "wrong number" / "do not call" blocks for one person: Builder B's
   * ContactBlock rows (src/modules/call/contact-block.ts). A lift ends a block,
   * and a wrong number counts only while the record still has the number it was
   * recorded on.
   */
  async contactBlocksFor(subjectType: string, subjectId: string): Promise<Set<MessageBlockKind>> {
    return blocksFor(this.prisma, { subjectType, subjectId });
  }

  async send(input: SendMessageInput) {
    return (await this.deliver(input)).row;
  }

  /**
   * Matches desk messages (owner, 28 Dec 2026). The order: a chat message while the person's 24-hour window is open; else the
   * template, only when Meta has approved it (TEMPLATES_AWAITING_APPROVAL); else nothing is sent and the caller makes a call
   * task with the text as the script (`call_task`). No SMS. Never a contact attempt, so it can never count towards a hit.
   */
  async sendChatFirst(input: Omit<SendMessageInput, 'channel' | 'contactAttempt'>): Promise<{ status: 'sent' | 'call_task' | 'blocked'; messageLogId: string | null }> {
    if (await this.messagingBlocked(input.subjectType, input.subjectId, input.template)) return { status: 'blocked', messageLogId: null };
    const phone = normaliseIndianMobile(input.recipientPhone ?? (await this.defaultPhoneFor(input.template, input.subjectType, input.subjectId)));
    if (!phone) return { status: 'call_task', messageLogId: null };
    const conversation = this.whatsapp.sendTextMessage
      ? await this.prisma.whatsAppConversation.findFirst({
          where: { phone: { in: mobileLookupValues(phone) } },
          select: { phone: true, lastInboundAt: true },
          orderBy: { lastInboundAt: 'desc' },
        })
      : null;
    if (conversation?.lastInboundAt && conversation.lastInboundAt.getTime() + 24 * 60 * 60 * 1000 > Date.now()) {
      const row = await this.prisma.messageLog.create({
        data: {
          channel: 'whatsapp', template: input.template, subjectType: input.subjectType, subjectId: input.subjectId,
          relatedType: input.relatedType ?? null, relatedId: input.relatedId ?? null, status: 'queued',
        },
      });
      const result = await this.whatsapp.sendTextMessage!(conversation.phone, renderTemplate(input.template, input.variables ?? {}));
      const status = result.status === 'failed' ? 'failed' : 'sent';
      await this.mark(row.id, status, null, false);
      if (status === 'sent') return { status: 'sent', messageLogId: row.id };
    }
    if (TEMPLATES_AWAITING_APPROVAL.has(input.template) && !templateApproved(input.template)) return { status: 'call_task', messageLogId: null };
    const row = await this.send({ ...input, channel: 'whatsapp', contactAttempt: false });
    return row?.status === 'sent' ? { status: 'sent', messageLogId: row.id } : { status: 'call_task', messageLogId: row?.id ?? null };
  }

  /** True when the switch `auto_messages` is off and this is one of the messages the software sends by itself. */
  async automaticStopped(input: { template: string; agentReply?: boolean }): Promise<boolean> {
    if (input.agentReply || !AUTOMATIC_TEMPLATES.has(input.template) || !this.switches) return false;
    return !(await this.switches.isOn('auto_messages'));
  }

  /** One message on one channel, with Meta's error code when WhatsApp refused it. */
  private async deliver(input: SendMessageInput): Promise<{ row: ReturnType<MessagingService['toPublic']>; errorCode: string | null }> {
    // Wrong number / do not call (rev 202): no automatic message reaches the person.
    if ((await this.automaticStopped(input)) || (!input.agentReply && (await this.messagingBlocked(input.subjectType, input.subjectId, input.template)))) {
      const blocked = await this.prisma.messageLog.create({
        data: {
          channel: input.channel,
          template: input.template,
          subjectType: input.subjectType,
          subjectId: input.subjectId,
          relatedType: input.relatedType ?? null,
          relatedId: input.relatedId ?? null,
          status: 'blocked',
        },
      });
      return { row: this.toPublic(blocked), errorCode: null };
    }
    // Test site only (pretend SMS): the request that sent a link answers with it (DEPLOY.md F12).
    recordTestModeLink(input.template, input.variables?.link);
    // SMS uses the approved fallback name: the new templates have no DLT template.
    const loggedAs = input.channel === 'sms' ? TEMPLATE_FALLBACKS[input.template] ?? input.template : input.template;
    const row = await this.prisma.messageLog.create({
      data: {
        channel: input.channel,
        template: loggedAs,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        relatedType: input.relatedType ?? null,
        relatedId: input.relatedId ?? null,
        status: 'queued',
      },
    });

    // Sent to the one stored format (+91 and 10 digits); a WhatsApp send then carries the country code.
    const phone = normaliseIndianMobile(input.recipientPhone ?? await this.defaultPhoneFor(input.template, input.subjectType, input.subjectId));
    const attempt = input.contactAttempt !== false;
    if (!phone) {
      return { row: await this.mark(row.id, 'failed', null, attempt), errorCode: null };
    }

    const variables = input.variables ?? {};
    // A send the test site's safety list holds is kept against this record (TEST_SAFE_RECIPIENTS).
    const subject = { subjectType: input.subjectType, subjectId: input.subjectId, relatedType: input.relatedType ?? null, relatedId: input.relatedId ?? null };
    try {
      if (input.channel === 'whatsapp') {
        const asChat = await runWithOutboxSubject(subject, () => this.linkSentAsChat(phone, input.template, variables));
        // Meta's id is kept for a chat message too, so it gets its ticks from the status webhook.
        if (asChat !== 'not_chat') return { row: await this.mark(row.id, 'sent', asChat.messageId, attempt), errorCode: null };
        // Outside the chat window only an approved template may go; the log says which one did.
        const template = whatsappTemplateFor(input.template);
        if (template !== input.template) await this.prisma.messageLog.update({ where: { id: row.id }, data: { template } });
        const result = await runWithOutboxSubject(subject, () => this.whatsapp.sendTemplateMessage(phone, template, variables));
        if (result.status === 'failed') {
          const errorCode = result.errorCode ?? null;
          const standIn = STAND_IN_TEMPLATES[template];
          if (standIn && errorCode && TEMPLATE_UNUSABLE_CODES.has(String(errorCode))) {
            // The first try stays in the log with Meta's code; no "WhatsApp problem" bell for it. One retry only.
            await this.mark(row.id, 'failed', result.messageId || null, attempt, errorCode);
            return this.deliver({ ...input, template: standIn, recipientPhone: phone });
          }
          await this.raiseWhatsAppProblem(errorCode, template);
          return { row: await this.mark(row.id, 'failed', result.messageId || null, attempt, errorCode), errorCode };
        }
        // A held message is already on the Test messages screen (safety list).
        if (!result.heldBySafetyList) await recordTestOutbox(this.prisma, { ...input, template }, phone);
        return { row: await this.mark(row.id, 'sent', result.messageId || null, attempt), errorCode: null };
      }
      const result = await runWithOutboxSubject(subject, () => this.sms.sendTemplate(
        phone,
        loggedAs,
        dltTemplateId(loggedAs),
        variables,
      ));
      if (result.status === 'failed') {
        return { row: await this.mark(row.id, 'failed', result.messageId || null, attempt), errorCode: null };
      }
      // Test site only (pretend vendors): kept for the CEO's "Test messages" screen (test-outbox.ts).
      if (!result.heldBySafetyList) await recordTestOutbox(this.prisma, { ...input, template: loggedAs }, phone);
      return { row: await this.mark(row.id, 'sent', result.messageId || null, attempt), errorCode: null };
    } catch {
      return { row: await this.mark(row.id, 'failed', null, attempt), errorCode: null };
    }
  }

  async applyDelivery(rawBody: Buffer | undefined, signature: string | undefined) {
    const secret = process.env.MESSAGE_WEBHOOK_SECRET ?? '';
    if (!callStatusSignatureMatches(rawBody, signature, secret)) {
      throw new UnauthorizedException('Invalid message status signature');
    }
    let payload: { providerMessageId?: unknown; status?: unknown };
    try {
      payload = JSON.parse(rawBody!.toString('utf8')) as { providerMessageId?: unknown; status?: unknown };
    } catch {
      throw new UnauthorizedException('Invalid message status signature');
    }
    const providerMessageId = typeof payload.providerMessageId === 'string' ? payload.providerMessageId : '';
    const status = typeof payload.status === 'string' ? payload.status : '';
    if (!providerMessageId || !['delivered', 'read', 'failed'].includes(status)) {
      throw new UnauthorizedException('Invalid message status signature');
    }
    const result = await this.applyProviderStatus(providerMessageId, status);
    if (!result) {
      throw new NotFoundException('Message not found');
    }
    return result;
  }

  /**
   * Moves a sent message forward (delivered, read) or fails it, by the
   * provider's message id. Null when no message has that id. The caller has
   * already checked who sent it (signature). Used by the generic status webhook
   * and by the WhatsApp Cloud API webhook (statuses).
   *
   * WhatsApp first (rev 211): "delivered" or "read" means the SMS backup is not
   * needed; "failed" sends the backup SMS at once (between 9 AM and 9 PM; else at
   * 9 AM), and Meta's 131026 marks the number "No WhatsApp". A repeated status
   * changes nothing. `backupHandled` is true when this message has an SMS backup
   * of its own (so the caller sends no other fallback).
   */
  async applyProviderStatus(
    providerMessageId: string,
    status: string,
    errorCode?: string | null,
    now: Date = new Date(),
  ): Promise<{ id: string; unchanged: boolean; backupHandled?: boolean; /** A sign-in code: its own sender handles a failure. */ isCode?: boolean } | null> {
    if (!['delivered', 'read', 'failed'].includes(status)) return null;
    const existing = await this.prisma.messageLog.findUnique({ where: { providerMessageId } });
    if (!existing) {
      return null;
    }
    const backupHandled = existing.smsBackup !== null && existing.smsBackup !== undefined;
    if (!canAdvanceMessageStatus(existing.status, status)) {
      return { id: existing.id, unchanged: true, backupHandled, ...(existing.subjectType === 'otp' ? { isCode: true } : {}) };
    }
    await this.prisma.messageLog.update({
      where: { id: existing.id },
      data: {
        status,
        deliveredAt: status === 'delivered' || status === 'read' ? existing.deliveredAt ?? now : existing.deliveredAt,
        failedAt: status === 'failed' ? now : existing.failedAt,
        errorCode: status === 'failed' && errorCode ? String(errorCode) : existing.errorCode,
      },
    });
    if (status === 'delivered' || status === 'read') {
      await this.prisma.messageLog.updateMany({
        where: { id: existing.id, smsBackup: SMS_BACKUP.pending },
        data: { smsBackup: SMS_BACKUP.notNeeded, smsBackupPayload: null },
      });
    }
    if (existing.subjectType === 'otp') return { id: existing.id, unchanged: false, backupHandled, isCode: true };
    if (status === 'failed' && existing.channel === 'whatsapp') {
      if (isNoWhatsAppError(errorCode)) {
        const phone = openBackupPayload(existing.smsBackupPayload)?.p
          ?? normaliseIndianMobile(await this.phoneFor(existing.subjectType, existing.subjectId));
        if (phone) await markNoWhatsApp(this.prisma, phone, { source: 'meta', errorCode: String(errorCode) });
      }
      if (existing.smsBackup === SMS_BACKUP.pending) {
        if (inWorkingHours(now)) {
          await this.runSmsBackup(existing.id);
        } else {
          // Quiet hours: the SMS goes at 9 AM (the sweep picks it up).
          await this.prisma.messageLog.updateMany({
            where: { id: existing.id, smsBackup: SMS_BACKUP.pending },
            data: { smsBackupDueAt: addWorkingTime(now, 0) },
          });
        }
      }
    }
    return { id: existing.id, unchanged: false, backupHandled };
  }

  /**
   * Sends the SMS backups that are due (WhatsApp first, rev 211): every WhatsApp
   * still not delivered or read 1 working hour after it went. Runs every 2
   * minutes with the WhatsApp sweep; only between 9 AM and 9 PM. Each backup is
   * claimed before it is sent, so two runs never send it twice.
   */
  async sweepSmsBackups(now: Date = new Date(), limit = 200): Promise<{ sent: number; failed: number }> {
    if (!inWorkingHours(now)) return { sent: 0, failed: 0 };
    const due = await this.prisma.messageLog.findMany({
      where: { smsBackup: SMS_BACKUP.pending, smsBackupDueAt: { lte: now } },
      orderBy: { smsBackupDueAt: 'asc' },
      take: limit,
      select: { id: true },
    });
    let sent = 0;
    let failed = 0;
    for (const row of due) {
      const outcome = await this.runSmsBackup(row.id);
      if (outcome === 'sent') sent += 1;
      else if (outcome) failed += 1;
    }
    return { sent, failed };
  }

  /** Sends one SMS backup, once: null when it was not (or no longer) waiting. */
  private async runSmsBackup(messageLogId: string): Promise<'sent' | 'failed' | 'skipped' | null> {
    // The claim also checks the WhatsApp was not delivered meanwhile: never both when it was delivered.
    const claimed = await this.prisma.messageLog.updateMany({
      where: { id: messageLogId, smsBackup: SMS_BACKUP.pending, status: { notIn: ['delivered', 'read'] } },
      data: { smsBackup: SMS_BACKUP.sending },
    });
    if (claimed.count !== 1) return null;
    const row = await this.prisma.messageLog.findUnique({ where: { id: messageLogId } });
    const payload = openBackupPayload(row?.smsBackupPayload);
    if (!row || !payload) {
      await this.prisma.messageLog.update({ where: { id: messageLogId }, data: { smsBackup: SMS_BACKUP.failed, smsBackupPayload: null } });
      return 'failed';
    }
    // Read his state again: a link for a step he has done since (or an SMS he already got) is not sent (NB-31).
    if (await this.smsBackupStale(row)) {
      await this.prisma.messageLog.update({ where: { id: messageLogId }, data: { smsBackup: SMS_BACKUP.skipped, smsBackupPayload: null } });
      return 'skipped';
    }
    const sms = await this.send({
      channel: 'sms',
      template: row.template,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      relatedType: row.relatedType,
      relatedId: row.relatedId,
      variables: payload.v,
      recipientPhone: payload.p,
      contactAttempt: payload.a,
    });
    const outcome = sms.status === 'sent' ? 'sent' : sms.status === 'blocked' ? 'skipped' : 'failed';
    await this.prisma.messageLog.update({
      where: { id: messageLogId },
      data: { smsBackup: SMS_BACKUP[outcome === 'sent' ? 'sent' : outcome === 'skipped' ? 'skipped' : 'failed'], smsBackupMessageLogId: sms.id, smsBackupPayload: null },
    });
    return outcome;
  }

  /** True when the backup of this WhatsApp is no longer wanted (sms-backup-relevance.ts). */
  private async smsBackupStale(row: MessageLog): Promise<boolean> {
    const whatsappSentAt = row.sentAt ?? row.createdAt;
    const [sameSms, jobSeeker, payment] = await Promise.all([
      this.prisma.messageLog.findFirst({
        where: {
          id: { not: row.id },
          channel: 'sms',
          template: row.template,
          subjectType: row.subjectType,
          subjectId: row.subjectId,
          status: { in: ['sent', 'delivered', 'read'] },
          createdAt: { gte: whatsappSentAt },
        },
        select: { id: true },
      }),
      row.subjectType === 'job_seeker'
        ? this.prisma.jobSeeker.findUnique({ where: { id: row.subjectId }, select: { paymentReceivedAt: true, guaranteeStartsAt: true } })
        : Promise.resolve(null),
      row.relatedType === 'payment' && row.relatedId
        ? this.prisma.payment.findUnique({ where: { id: row.relatedId }, select: { status: true } })
        : Promise.resolve(null),
    ]);
    return staleSmsBackupReason({ template: row.template, whatsappSentAt, jobSeeker, payment, sameSmsSentSince: Boolean(sameSms) }) !== null;
  }

  async list(actor: MessageActor, subjectType: string, subjectId: string) {
    if (!(await this.canRead(actor, subjectType, subjectId))) {
      throw new ForbiddenException('You cannot view these messages');
    }
    const rows = await this.prisma.messageLog.findMany({
      where: { subjectType, subjectId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toPublic(row));
  }

  private async mark(id: string, status: 'sent' | 'failed', providerMessageId: string | null, recordAttempt = true, errorCode: string | null = null) {
    const now = new Date();
    const row = await this.prisma.messageLog.update({
      where: { id },
      data: {
        status,
        providerMessageId,
        sentAt: status === 'sent' ? now : null,
        failedAt: status === 'failed' ? now : null,
        errorCode,
      },
    });
    if (recordAttempt && status === 'sent' && row.subjectType === 'job_seeker' && row.subjectId) {
      await this.recordContactAttempt(row);
    }
    return this.toPublic(row);
  }

  private async recordContactAttempt(row: MessageLog) {
    const existing = await this.prisma.contactAttempt.findUnique({
      where: { messageLogId: row.id },
    });
    if (existing) {
      return;
    }
    const attemptedAt = row.sentAt ?? new Date();
    const parts = getCalendarPartsInTimezone(attemptedAt, 'Asia/Kolkata');
    const timeOfDay = parts.hour < 12 ? 'am' : 'pm';
    try {
      await this.prisma.contactAttempt.create({
        data: {
          jobSeekerId: row.subjectId,
          channel: row.channel,
          outcome: 'no_pickup',
          attemptedAt,
          timeOfDay,
          messageLogId: row.id,
        },
      });
    } catch (err: unknown) {
      if ((err as { code?: string })?.code !== 'P2002') {
        throw err;
      }
    }
  }

  private toPublic(row: MessageLog) {
    return {
      id: row.id,
      channel: row.channel,
      template: row.template,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      relatedType: row.relatedType,
      relatedId: row.relatedId,
      providerMessageId: row.providerMessageId,
      status: row.status,
      sentAt: row.sentAt,
      deliveredAt: row.deliveredAt,
      failedAt: row.failedAt,
    };
  }

  /** The record's own phone (job seeker, business owner, referral partner). */
  async phoneFor(subjectType: string, subjectId: string): Promise<string | null> {
    if (subjectType === 'job_seeker') {
      const row = await this.prisma.jobSeeker.findUnique({ where: { id: subjectId }, select: { phone: true } });
      return row?.phone ?? null;
    }
    if (subjectType === 'business') {
      const row = await this.prisma.business.findUnique({ where: { id: subjectId }, select: { phone: true } });
      return row?.phone ?? null;
    }
    if (subjectType === 'referral') {
      const row = await this.prisma.referral.findUnique({ where: { id: subjectId }, select: { phone: true } });
      return row?.phone ?? null;
    }
    return null;
  }

  /**
   * Who a message with no named recipient goes to: the record's main phone, except the onboarding link messages (registration,
   * consent, agreement, partner terms, vacancy confirmation, the steps-left and payment reminders that carry the person's own link),
   * which follow the link rule (`linkPhoneFor`: with NO_CODE_PROOF on, the WhatsApp number when one is set). Off: always `phoneFor`.
   */
  async defaultPhoneFor(template: string, subjectType: string, subjectId: string): Promise<string | null> {
    return ONBOARDING_LINK_TEMPLATES.has(template) ? this.linkPhoneFor(subjectType, subjectId) : this.phoneFor(subjectType, subjectId);
  }

  /**
   * The number a LINK goes to (owner NEW RULE, 13 Dec 2026): with NO_CODE_PROOF=off exactly `phoneFor` (the main phone);
   * with it on, the record's WhatsApp number when one is set, else the main phone (`linkTargetPhone`). Every link send uses this.
   */
  async linkPhoneFor(subjectType: string, subjectId: string): Promise<string | null> {
    if (!noCodeProofOn()) return this.phoneFor(subjectType, subjectId);
    return (await linkTargetPhone(this.prisma, subjectType, subjectId))?.phone ?? null;
  }

  private async canRead(actor: MessageActor, subjectType: string, subjectId: string): Promise<boolean> {
    if (actor.role === 'ceo' || actor.role === 'manager') {
      return true;
    }
    if (actor.role !== 'team_lead') {
      return false;
    }
    const agentId = await this.responsibleAgentId(subjectType, subjectId);
    if (!agentId) {
      return false;
    }
    if (agentId === actor.id) {
      return true;
    }
    // The shared own-team definition (OwnTeam).
    return new OwnTeam(this.prisma).includes(actor.id, agentId);
  }

  private async responsibleAgentId(subjectType: string, subjectId: string): Promise<string | null> {
    if (subjectType === 'job_seeker') {
      const row = await this.prisma.jobSeeker.findUnique({
        where: { id: subjectId },
        select: { registeredByStaffId: true },
      });
      return row?.registeredByStaffId ?? null;
    }
    return null;
  }
}
