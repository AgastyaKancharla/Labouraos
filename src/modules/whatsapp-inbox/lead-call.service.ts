import { assertNoPendingOutcome } from '../contact-outcome/pending-outcome';
import { extraNumberOwners } from '../../common/phone/extra-contact-numbers';
import { BadRequestException, ForbiddenException, HttpStatus, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { IdService } from '../../common/id/id.service';
import { codedError } from '../../common/http/coded-error';
import { mobileLookupValues, normaliseIndianMobile, parseIndianMobile, phoneLast4 } from '../../common/phone/indian-mobile';
import { TELEPHONY_PROVIDER, TelephonyProvider } from '../telephony/telephony.interface';
import { decryptCallRoutingPhone } from '../staff/call-routing-key';
import { CALL_ANNOUNCEMENT } from '../call/call-announcement';
import { PricingService } from '../pricing/pricing.service';
import { AttendanceService } from '../attendance/attendance.service';
import { MessagingService } from '../message/messaging.service';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { noCodeProofOn } from '../../common/number-proof/no-code-proof';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { encryptDialledNumber } from './dialled-number';

/** Who may use the Call tab's dial pad: office staff (field agents call from their mobile). */
export const DIAL_ROLES: readonly string[] = ['call_agent', 'team_lead', 'manager', 'ceo'];

export interface LeadCallActor {
  id: string;
  role: string;
}

/** How long a registration prefill reference stays usable. */
export const PREFILL_TTL_MS = 30 * 60 * 1000;

function prefillKey(): Buffer {
  return createHash('sha256').update(`laboura:registration-prefill:${process.env.JWT_SECRET ?? ''}`).digest();
}

/**
 * A registration prefill reference (21 Nov review S1): the lead's number,
 * encrypted for the agent it was issued to and valid 30 minutes, so the full
 * number never reaches the browser. The server resolves it back to the number.
 */
export function issueRegistrationPrefill(phone: string, staffId: string, now: Date): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', prefillKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify({ p: phone, s: staffId, e: now.getTime() + PREFILL_TTL_MS }), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** The number behind a prefill reference, only for the agent it was issued to and only while valid; else null. */
export function resolveRegistrationPrefill(ref: unknown, staffId: string, now: Date): string | null {
  if (typeof ref !== 'string' || ref.length < 40 || ref.length > 400) return null;
  try {
    const raw = Buffer.from(ref, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', prefillKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const parsed = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')) as { p: string; s: string; e: number };
    if (parsed.s !== staffId || parsed.e < now.getTime()) return null;
    return parsed.p;
  } catch {
    return null;
  }
}

/**
 * Calls a number the agent may not see (21 Nov review S1): a WhatsApp
 * conversation with a new person, or a referral partner's lead. The same
 * checks and the same calling system as any click-to-call (the agent's
 * calling phone, Available, the recorded-call announcement), through
 * the telephony provider the call module uses; the call record has no person
 * yet and points at the conversation or lead. Nobody with a live "do not call"
 * on this number is rung.
 */
@Injectable()
export class LeadCallService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ids: IdService,
    private readonly pricing: PricingService,
    private readonly attendance: AttendanceService,
    private readonly messaging: MessagingService,
    private readonly clock: WhatsAppInboxClock,
    @Inject(TELEPHONY_PROVIDER) private readonly telephony: TelephonyProvider,
  ) {}

  /** Any record on this number with a live do not call (the number, not only a linked record). */
  async doNotCallOnNumber(phone: string): Promise<boolean> {
    for (const s of await this.subjectsOnNumber(phone)) {
      if ((await this.messaging.contactBlocksFor(s.type, s.id)).has('do_not_call')) return true;
    }
    return false;
  }

  /** Any live block (wrong number or do not call) on any record with this number. */
  async messagesBlockedOnNumber(phone: string): Promise<boolean> {
    for (const s of await this.subjectsOnNumber(phone)) {
      if ((await this.messaging.contactBlocksFor(s.type, s.id)).size > 0) return true;
    }
    return false;
  }

  /** Who is on this number by ANY phone field a record keeps (phone or WhatsApp number), for the call log; null when nobody. */
  async personOnNumber(phone: string): Promise<{ type: 'job_seeker' | 'business' | 'referral'; id: string; name: string; code: string } | null> {
    const parsed = parseIndianMobile(phone);
    if (!parsed) return null;
    // Owner, 21 Dec 2026: a saved extra number names its record on the call log too (it is never called through it here).
    const [first] = [...(await this.subjectsOnNumber(parsed)), ...(await extraNumberOwners(this.prisma, parsed)).map((o) => ({ type: o.subjectType as string, id: o.subjectId }))];
    if (!first) return null;
    const select = { id: true, name: true, code: true };
    const where = { id: first.id };
    const row =
      first.type === 'job_seeker'
        ? await this.prisma.jobSeeker.findUnique({ where, select })
        : first.type === 'business'
          ? await this.prisma.business.findUnique({ where, select })
          : await this.prisma.referral.findUnique({ where, select });
    return row ? { type: first.type as 'job_seeker' | 'business' | 'referral', ...row } : null;
  }

  private async subjectsOnNumber(phone: string): Promise<Array<{ type: string; id: string }>> {
    const values = mobileLookupValues(phone);
    if (values.length === 0) return [];
    const [seekers, businesses, partners] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] }, select: { id: true } }),
      this.prisma.business.findMany({ where: { OR: [{ phone: { in: values } }, { contactWhatsAppPhone: { in: values } }] }, select: { id: true } }),
      this.prisma.referral.findMany({ where: { OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] }, select: { id: true } }),
    ]);
    return [
      ...seekers.map((r) => ({ type: 'job_seeker', id: r.id })),
      ...businesses.map((r) => ({ type: 'business', id: r.id })),
      ...partners.map((r) => ({ type: 'referral', id: r.id })),
    ];
  }

  async call(actor: LeadCallActor, phone: string, related: { type: 'whatsapp_conversation' | 'referral_lead'; id: string }) {
    // Owner, 21 Dec 2026: the Call button in a chat is also for Team Leads, Managers and the CEO (their scope is the conversation's own).
    if (!DIAL_ROLES.includes(actor.role)) throw new ForbiddenException('Calls from this list are placed by office staff');
    const customerPhone = normaliseIndianMobile(phone);
    if (!customerPhone) throw new BadRequestException('There is no number to call');
    if (await this.doNotCallOnNumber(customerPhone)) {
      throw codedError(HttpStatus.FORBIDDEN, 'DO_NOT_CALL', 'This number asked not to be called (do not call). A Team Lead can lift it.');
    }
    // Only numbers with no record are called from here: a registered person is called
    // through their record (call-recording consent).
    const records = await this.subjectsOnNumber(customerPhone);
    if (records.length > 0) {
      throw codedError(HttpStatus.CONFLICT, 'USE_RECORD_CALL', 'Use Call on their record.', { subjectType: records[0].type, subjectId: records[0].id });
    }
    return this.placeToNumber(actor, customerPhone, related);
  }

  /**
   * 7 Dec: the Call tab's dial pad. Anyone who calls from the office may dial any number. A number that is on a person's,
   * business's or partner's record is NOT dialled here: the answer says whose it is and the screen calls through that
   * record (call-recording consent and the access rules stay where they are). A number with no record is dialled and
   * the call is kept as a call to an unknown number; the answer carries a 30-minute reference so the agent can add the
   * person's details after the call without the number ever reaching the browser.
   */
  async dial(actor: LeadCallActor, phone: string, now: Date) {
    if (!DIAL_ROLES.includes(actor.role)) throw new ForbiddenException('Calls from the dial pad are placed by office staff');
    // Only a real Indian mobile number is dialled from the pad (anything else is refused before any lookup).
    const customerPhone = parseIndianMobile(phone);
    if (!customerPhone) throw new BadRequestException('Type a 10-digit mobile number');
    return this.dialNumber(actor, customerPhone, now);
  }

  /**
   * The checks and the call of `dial`, for a number that is already canonical. The Call tab's "Call again" on a call-log row
   * (a dialled new number, or a missed call) comes here with the number the server kept, so every rule is the same as a typed number:
   * do not call, a number on a record is called through that record, the calling phone, Available.
   */
  async dialNumber(actor: LeadCallActor, customerPhone: string, now: Date) {
    if (!DIAL_ROLES.includes(actor.role)) throw new ForbiddenException('Calls from the dial pad are placed by office staff');
    if (await this.doNotCallOnNumber(customerPhone)) {
      throw codedError(HttpStatus.FORBIDDEN, 'DO_NOT_CALL', 'This number asked not to be called (do not call). A Team Lead can lift it.');
    }
    const records = await this.subjectsOnNumber(customerPhone);
    if (records.length > 0) {
      return { known: true as const, subjectType: records[0].type, subjectId: records[0].id, matches: records.length };
    }
    const placed = await this.placeToNumber(actor, customerPhone, null);
    return { known: false as const, ...placed, prefill: issueRegistrationPrefill(customerPhone, actor.id, now) };
  }

  /**
   * "Register" on a call-log row: a 30-minute registration prefill reference for a number with no record, for the agent it is
   * issued to (the number never reaches the browser). A number that has since been registered is refused with USE_RECORD_CALL.
   */
  async prefillFor(actor: LeadCallActor, customerPhone: string, now: Date): Promise<{ prefill: string }> {
    if (!DIAL_ROLES.includes(actor.role)) throw new ForbiddenException('Calls from the dial pad are placed by office staff');
    const parsed = parseIndianMobile(customerPhone);
    if (!parsed) throw new BadRequestException('This number cannot be registered from here');
    const records = await this.subjectsOnNumber(parsed);
    if (records.length > 0) {
      throw codedError(HttpStatus.CONFLICT, 'USE_RECORD_CALL', 'This number is already in Laboura. Use Call again.', { subjectType: records[0].type, subjectId: records[0].id });
    }
    return { prefill: issueRegistrationPrefill(parsed, actor.id, now) };
  }

  private async placeToNumber(
    actor: LeadCallActor,
    customerPhone: string,
    related: { type: 'whatsapp_conversation' | 'referral_lead'; id: string } | null,
  ) {
    // Owner, 21 Dec 2026: no new call until the outcome of the last answered call is picked (call agents).
    await assertNoPendingOutcome(this.prisma, actor);
    // Any time of day (owner decision, 5 Dec 2026): no calling window.
    const caller = await this.prisma.staff.findUnique({ where: { id: actor.id }, select: { callRoutingPhone: true } });
    if (!caller?.callRoutingPhone) {
      throw new BadRequestException('Set the phone the calling system rings before placing a call: Home → "Your calling phone"');
    }
    const agentPhone = normaliseIndianMobile(decryptCallRoutingPhone(caller.callRoutingPhone));
    // The CEO has no attendance day or status, so he may call any time.
    if (actor.role !== 'ceo' && !(await this.attendance.isAvailable(actor.id))) {
      throw new BadRequestException('Calls are placed only while you are Available');
    }
    const code = await this.ids.generateCode('call');
    const created = await this.prisma.callRecord.create({
      data: {
        code,
        provider: this.telephony.getCapacity().vendor,
        providerCallId: `pending-${code}`,
        direction: 'outbound',
        staffId: actor.id,
        subjectType: null,
        subjectId: null,
        purpose: 'general',
        relatedType: related?.type ?? null,
        relatedId: related?.id ?? null,
        providerStatus: 'initiated',
        answered: false,
        // 7 Dec: saved as played only when the calling system really plays the notice.
        announcementPlayed: false,
        // NO_CODE_PROOF: the number dialled, as a keyed hash, so this agent's answered call can prove it (null while the setting is off).
        customerPhoneHash: noCodeProofOn() ? phoneProofHash(customerPhone) : null,
        // 16 Dec 2026 (call log): the number kept sealed, and its last 4 digits, so "Call again" works without the browser holding it.
        dialledPhoneEncrypted: encryptDialledNumber(customerPhone),
        dialledPhoneLast4: phoneLast4(customerPhone),
      },
    });
    const result = await this.telephony.initiateOutboundCall({
      agentPhone,
      customerPhone,
      recordCall: true,
      ringAgentFirst: true,
      ringMode: 'browser', // office staff: the call comes to the browser
      announcement: CALL_ANNOUNCEMENT,
      metadata: { callRecordId: created.id },
    });
    if (result.status === 'failed') {
      await this.prisma.callRecord.update({ where: { id: created.id }, data: { providerStatus: 'failed' } });
      throw new ServiceUnavailableException('The call could not be placed: the calling system refused it. Nothing was dialled. Tell your Team Lead.');
    }
    const newCallId = result.callId && result.callId !== created.providerCallId ? result.callId : undefined;
    if (newCallId !== undefined) {
      await this.prisma.callRecord.update({ where: { id: created.id }, data: { providerCallId: newCallId } });
    }
    if (result.consentAnnounced) {
      await this.prisma.callRecord.update({ where: { id: created.id }, data: { announcementPlayed: true } });
    }
    await this.audit.log({
      actorId: actor.id,
      action: related ? `${related.type}.call_placed` : 'call.dialed_unknown_number',
      entityType: related ? related.type : 'call_record',
      entityCode: related ? related.id : code,
      after: { callRecordId: created.id, phoneLast4: phoneLast4(customerPhone) },
    });
    return { callRecordId: created.id, callCode: code };
  }
}
