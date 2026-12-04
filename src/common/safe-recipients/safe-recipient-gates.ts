import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { WhatsAppMessageResult, WhatsAppProvider } from '../whatsapp/whatsapp.interface';
import { SmsProvider, SmsSendResult } from '../../modules/message/sms.provider';
import { OtpProvider, OtpSendOptions, OtpSendResult } from '../otp/otp.interface';
import { MockOtpProvider } from '../otp/mock-otp.provider';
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
  sendTextMessage?: (phone: string, text: string) => Promise<WhatsAppMessageResult>;
  downloadMedia?: (mediaId: string) => Promise<{ contentType: string; data: Buffer } | null>;

  constructor(
    private readonly inner: WhatsAppProvider,
    private readonly prisma: OutboxPrisma | null | undefined,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {
    // Optional abilities stay optional: the gate has them only when the real sender does.
    if (inner.sendTextMessage) {
      const send = inner.sendTextMessage.bind(inner);
      this.sendTextMessage = async (phone, text) => {
        if (!heldBySafetyList(phone, this.env)) return send(phone, text);
        return this.hold(phone, 'free_text', { text });
      };
    }
    if (inner.downloadMedia) this.downloadMedia = inner.downloadMedia.bind(inner);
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

/**
 * The real OTP vendor (it makes and checks its own codes) behind the safety list. A held number gets
 * a pretend code instead (an in-memory MockOtpProvider, like test mode), handed back as
 * `testModeCode` with `heldBySafetyList`; the screens show it only under heldCodeOnScreen. Every
 * later step (resend, check, use) of a held request goes to the same pretend sender.
 */
export class SafeListOtpProvider implements OtpProvider {
  private readonly heldRequests = new Set<string>();

  constructor(
    private readonly inner: OtpProvider,
    private readonly prisma: OutboxPrisma | null | undefined,
    private readonly pretend: MockOtpProvider = new MockOtpProvider(),
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  private isHeldRequest(requestId: string | undefined | null): boolean {
    return typeof requestId === 'string' && this.heldRequests.has(requestId);
  }

  async sendOtp(phone: string, options?: OtpSendOptions): Promise<OtpSendResult> {
    const resendOfHeld = this.isHeldRequest(options?.requestId);
    if (!resendOfHeld && (options?.requestId || !heldBySafetyList(phone, this.env))) return this.inner.sendOtp(phone, options);
    const result = await this.pretend.sendOtp(phone, options);
    this.heldRequests.add(result.requestId);
    logHeld('code', phone);
    if (this.prisma) await recordHeldMessage(
      this.prisma,
      {
        channel: 'otp',
        template: 'otp',
        variables: { purpose: options?.purpose ?? 'job_seeker', code: '(shown on the screen that asked for it)' },
        fallbackSubject: { subjectType: 'otp', subjectId: result.requestId },
      },
      phone,
      new Date(),
      this.env,
    );
    const code = this.pretend.getCode(result.requestId);
    return { ...result, ...(code ? { testModeCode: code } : {}), heldBySafetyList: true };
  }

  verifyOtp(requestId: string, code: string): Promise<boolean> {
    return this.isHeldRequest(requestId) ? this.pretend.verifyOtp(requestId, code) : this.inner.verifyOtp(requestId, code);
  }

  async isVerified(requestId: string, phone?: string, purpose?: string): Promise<boolean> {
    if (this.isHeldRequest(requestId)) return this.pretend.isVerified(requestId, phone, purpose);
    return this.inner.isVerified ? this.inner.isVerified(requestId, phone, purpose) : false;
  }

  async consumeVerified(requestId: string, phone: string, purpose?: string): Promise<boolean> {
    if (this.isHeldRequest(requestId)) return this.pretend.consumeVerified(requestId, phone, purpose);
    return this.inner.consumeVerified ? this.inner.consumeVerified(requestId, phone, purpose) : false;
  }

  async getPurpose(requestId: string): Promise<string | null> {
    if (this.isHeldRequest(requestId)) return this.pretend.getPurpose(requestId);
    return this.inner.getPurpose ? this.inner.getPurpose(requestId) : null;
  }

  async getPhoneLast4(requestId: string): Promise<string | null> {
    if (this.isHeldRequest(requestId)) return this.pretend.getPhoneLast4(requestId);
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
