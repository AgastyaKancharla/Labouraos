import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { FREE_MEDIA_TEMPLATE, OutgoingWhatsAppMedia, SendTextOptions, WhatsAppMessageResult, WhatsAppProvider } from '../whatsapp/whatsapp.interface';
import { SmsProvider, SmsSendResult } from '../../modules/message/sms.provider';
import { OtpProvider, OtpSendOptions, OtpSendResult } from '../otp/otp.interface';
import { MockOtpProvider } from '../otp/mock-otp.provider';
import { WHATSAPP_OTP_PREFIX, WhatsAppFirstOtpProvider } from '../otp/whatsapp-first-otp.provider';
import { PrismaService } from '../prisma/prisma.service';
import {
  InboundCallEvent,
  InboundCallResult,
  OutboundCallParams,
  OutboundCallResult,
  TelephonyCapacity,
  TelephonyProvider,
  ThreeWayCallParams,
} from '../../modules/telephony/telephony.interface';
import { recordHeldMessage } from '../../modules/message/test-outbox';
import { phoneLast4 } from '../phone/indian-mobile';
import { HELD_ID_PREFIX, heldBySafetyList } from './safe-recipients';

/**
 * The safety list's gates (TEST_SAFE_RECIPIENTS, src/common/safe-recipients/safe-recipients.ts).
 * Each wraps one REAL vendor sender, only while the list is set (the provider factories), so every
 * path that reaches the vendor — MessagingService, the WhatsApp inbox, codes, jobs, click-to-call —
 * is checked in one place. A recipient on the list goes to the vendor unchanged; anyone else is
 * held: nothing is sent, the answer looks like the pretend sender's ("sent", marked
 * `heldBySafetyList`), and the held message is kept on the CEO's Test messages screen.
 */

type OutboxPrisma = Parameters<typeof recordHeldMessage>[0];

function heldId(): string {
  return `${HELD_ID_PREFIX}${randomUUID()}`;
}

/** Templates whose variables must never be kept: the code itself (it is shown only on the screen that asked). */
const SECRET_VARIABLES: Record<string, readonly string[]> = { verification_code: ['code'] };

function keptVariables(template: string, variables: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = { ...(variables ?? {}) };
  for (const key of SECRET_VARIABLES[template] ?? []) {
    if (key in out) out[key] = '(not kept)';
  }
  return out;
}

const logger = new Logger('SafetyList');

function logHeld(kind: string, phone: string | null | undefined): void {
  logger.log(`Held ${kind} to ******${phoneLast4(phone) || '????'}: not on the safety list`);
}

// ----------------------------------------------------------------- WhatsApp

export class SafeListWhatsAppProvider implements WhatsAppProvider {
  sendTextMessage?: (phone: string, text: string, options?: SendTextOptions) => Promise<WhatsAppMessageResult>;
  sendButtonsMessage?: (phone: string, text: string, buttons: Array<{ id: string; title: string }>) => Promise<WhatsAppMessageResult>;
  downloadMedia?: (mediaId: string) => Promise<{ contentType: string; data: Buffer } | null>;
  markRead?: (providerMessageId: string, options?: { typing?: boolean }) => Promise<void>;
  sendMediaMessage?: (phone: string, media: OutgoingWhatsAppMedia) => Promise<WhatsAppMessageResult>;

  constructor(
    private readonly inner: WhatsAppProvider,
    private readonly prisma: OutboxPrisma | null | undefined,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {
    // Optional abilities stay optional: the gate has them only when the real sender does.
    if (inner.sendTextMessage) {
      const send = inner.sendTextMessage.bind(inner);
      // A reply to a message keeps its quote (18 Dec 2026).
      this.sendTextMessage = async (phone, text, options) => {
        if (!heldBySafetyList(phone, this.env)) return send(phone, text, options);
        return this.hold(phone, 'free_text', { text });
      };
    }
    // Details bot v2 (owner, 18 Dec 2026): a message with reply buttons is held like free text.
    if (inner.sendButtonsMessage) {
      const sendButtons = inner.sendButtonsMessage.bind(inner);
      this.sendButtonsMessage = async (phone, text, buttons) => {
        if (!heldBySafetyList(phone, this.env)) return sendButtons(phone, text, buttons);
        return this.hold(phone, 'free_buttons', { text, buttons: buttons.map((b) => b.title).join(' | ') });
      };
    }
    // 18 Dec 2026: a photo, voice note or file an agent sends is held like a text reply (only its kind and caption are kept, never the file).
    if (inner.sendMediaMessage) {
      const sendMedia = inner.sendMediaMessage.bind(inner);
      this.sendMediaMessage = async (phone, media) => {
        if (!heldBySafetyList(phone, this.env)) return sendMedia(phone, media);
        return this.hold(phone, FREE_MEDIA_TEMPLATE, { kind: media.voice ? 'voice' : media.kind, ...(media.caption ? { caption: media.caption } : {}) });
      };
    }
    if (inner.downloadMedia) this.downloadMedia = inner.downloadMedia.bind(inner);
    // A read mark answers a message the person sent us; it carries no content, so it is not held.
    if (inner.markRead) this.markRead = inner.markRead.bind(inner);
  }

  async sendTemplateMessage(phone: string, templateName: string, params: Record<string, string>): Promise<WhatsAppMessageResult> {
    if (!heldBySafetyList(phone, this.env)) return this.inner.sendTemplateMessage(phone, templateName, params);
    return this.hold(phone, templateName, params);
  }

  private async hold(phone: string, templateName: string, variables: Record<string, string>): Promise<WhatsAppMessageResult> {
    logHeld('WhatsApp', phone);
    if (this.prisma) await recordHeldMessage(
      this.prisma,
      { channel: 'whatsapp', template: templateName, variables: keptVariables(templateName, variables), fallbackSubject: { subjectType: 'phone', subjectId: '' } },
      phone,
      new Date(),
      this.env,
    );
    return { messageId: heldId(), status: 'sent', phone, templateName, timestamp: new Date(), heldBySafetyList: true };
  }
}

// ---------------------------------------------------------------------- SMS

export class SafeListSmsProvider implements SmsProvider {
  constructor(
    private readonly inner: SmsProvider,
    private readonly prisma: OutboxPrisma | null | undefined,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  async sendTemplate(phone: string, template: string, dltTemplateId: string, variables: Record<string, string>): Promise<SmsSendResult> {
    if (!heldBySafetyList(phone, this.env)) return this.inner.sendTemplate(phone, template, dltTemplateId, variables);
    logHeld('SMS', phone);
    if (this.prisma) await recordHeldMessage(
      this.prisma,
      { channel: 'sms', template, variables: keptVariables(template, variables), fallbackSubject: { subjectType: 'phone', subjectId: '' } },
      phone,
      new Date(),
      this.env,
    );
    return { messageId: heldId(), status: 'sent', heldBySafetyList: true };
  }
}

// ---------------------------------------------------------------------- OTP

/** The pretend "sender" of held codes: nothing goes anywhere; the held code is kept on Test messages (without the code). */
class HeldCodeSender implements WhatsAppProvider {
  constructor(
    private readonly prisma: OutboxPrisma | null | undefined,
    private readonly env: NodeJS.ProcessEnv,
  ) {}

  async sendTemplateMessage(phone: string, templateName: string, params: Record<string, string>): Promise<WhatsAppMessageResult> {
    logHeld('code', phone);
    if (this.prisma) await recordHeldMessage(
      this.prisma,
      { channel: 'otp', template: 'otp', variables: { ...keptVariables(templateName, params), code: '(shown on the screen that asked for it)' }, fallbackSubject: { subjectType: 'otp', subjectId: '' } },
      phone,
      new Date(),
      this.env,
    );
    return { messageId: heldId(), status: 'sent', phone, templateName, timestamp: new Date(), heldBySafetyList: true };
  }
}

/**
 * The real OTP vendor (it makes and checks its own codes) behind the safety list. A held number gets
 * a code of our own instead, sent nowhere: a normal code session in the database (OtpSession, only
 * the code's HMAC, 5 minutes, 5 wrong tries, single use — WhatsAppFirstOtpProvider's sessions), so
 * every instance and a restart still check it. It comes back as `testModeCode` with
 * `heldBySafetyList`; the screens show it only under heldCodeOnScreen. Requests of these sessions
 * (WHATSAPP_OTP_PREFIX) always stay here; every other request is the vendor's.
 */
export class SafeListOtpProvider implements OtpProvider {
  private readonly held: WhatsAppFirstOtpProvider;

  constructor(
    private readonly inner: OtpProvider,
    prisma: PrismaService,
    private readonly env: NodeJS.ProcessEnv = process.env,
    now?: () => Date,
  ) {
    // Its "SMS sender" is only reached for a number marked No WhatsApp: a pretend one, never the vendor.
    this.held = new WhatsAppFirstOtpProvider(new MockOtpProvider(), new HeldCodeSender(prisma, env), prisma, now);
  }

  private isHeldRequest(requestId: string | undefined | null): boolean {
    return typeof requestId === 'string' && requestId.startsWith(WHATSAPP_OTP_PREFIX);
  }

  async sendOtp(phone: string, options?: OtpSendOptions): Promise<OtpSendResult> {
    const purpose = options?.purpose ?? 'job_seeker';
    const resendOfHeld = this.isHeldRequest(options?.requestId);
    if (!resendOfHeld && (options?.requestId || !heldBySafetyList(phone, this.env))) return this.inner.sendOtp(phone, options);
    const result = await this.held.sendOtp(phone, resendOfHeld ? { purpose, requestId: options?.requestId } : { purpose });
    // Nothing went on WhatsApp or SMS: no "sent on WhatsApp" for the screen.
    const out: OtpSendResult = { ...result, heldBySafetyList: true };
    delete out.sentBy;
    return out;
  }

  verifyOtp(requestId: string, code: string): Promise<boolean> {
    return this.isHeldRequest(requestId) ? this.held.verifyOtp(requestId, code) : this.inner.verifyOtp(requestId, code);
  }

  async isVerified(requestId: string, phone?: string, purpose?: string): Promise<boolean> {
    if (this.isHeldRequest(requestId)) return this.held.isVerified(requestId, phone, purpose);
    return this.inner.isVerified ? this.inner.isVerified(requestId, phone, purpose) : false;
  }

  async consumeVerified(requestId: string, phone: string, purpose?: string): Promise<boolean> {
    if (this.isHeldRequest(requestId)) return this.held.consumeVerified(requestId, phone, purpose);
    return this.inner.consumeVerified ? this.inner.consumeVerified(requestId, phone, purpose) : false;
  }

  async getPurpose(requestId: string): Promise<string | null> {
    if (this.isHeldRequest(requestId)) return this.held.getPurpose(requestId);
    return this.inner.getPurpose ? this.inner.getPurpose(requestId) : null;
  }

  async getPhoneLast4(requestId: string): Promise<string | null> {
    if (this.isHeldRequest(requestId)) return this.held.getPhoneLast4(requestId);
    return this.inner.getPhoneLast4 ? this.inner.getPhoneLast4(requestId) : null;
  }
}

// ---------------------------------------------------------------- Telephony

/**
 * The real calling company behind the safety list. Only the person being called is checked (the
 * customer leg, and both people of a 3-way phone interview); the agent's own leg never is. A held
 * call is not placed: the answer is the pretend sender's "initiated", so the agent can still record
 * the outcome, and the call is kept on the Test messages screen.
 */
export class SafeListTelephonyProvider implements TelephonyProvider {
  supportsThreeWayCalls?: () => boolean;
  initiateThreeWayCall?: (params: ThreeWayCallParams) => Promise<OutboundCallResult>;

  constructor(
    private readonly inner: TelephonyProvider,
    private readonly prisma: OutboxPrisma | null | undefined,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {
    if (inner.supportsThreeWayCalls) this.supportsThreeWayCalls = inner.supportsThreeWayCalls.bind(inner);
    if (inner.initiateThreeWayCall) {
      const start = inner.initiateThreeWayCall.bind(inner);
      this.initiateThreeWayCall = async (params) => {
        const held = [params.firstPhone, params.secondPhone].filter((p) => heldBySafetyList(p, this.env));
        if (!held.length) return start(params);
        for (const phone of held) await this.record(phone, 'three_way_call', params.metadata);
        return { callId: heldId(), status: 'initiated', recordingEnabled: params.recordCall, consentAnnounced: params.recordCall, heldBySafetyList: true };
      };
    }
  }

  handleInboundCall(event: InboundCallEvent): Promise<InboundCallResult> {
    return this.inner.handleInboundCall(event);
  }

  getCapacity(): TelephonyCapacity {
    return this.inner.getCapacity();
  }

  async initiateOutboundCall(params: OutboundCallParams): Promise<OutboundCallResult> {
    // The agent's leg (params.agentPhone) is never checked: only the person being called.
    if (!heldBySafetyList(params.customerPhone, this.env)) return this.inner.initiateOutboundCall(params);
    await this.record(params.customerPhone, 'click_to_call', params.metadata);
    const recordingEnabled = Boolean(params.recordCall);
    return { callId: heldId(), status: 'initiated', recordingEnabled, consentAnnounced: recordingEnabled, heldBySafetyList: true };
  }

  private async record(phone: string, template: string, metadata: Record<string, string> | undefined): Promise<void> {
    logHeld('call', phone);
    if (this.prisma) await recordHeldMessage(
      this.prisma,
      { channel: 'call', template, variables: {}, fallbackSubject: { subjectType: 'call', subjectId: metadata?.callRecordId ?? '' } },
      phone,
      new Date(),
      this.env,
    );
  }
}
