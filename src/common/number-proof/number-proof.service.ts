import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { codedError } from '../http/coded-error';
import { parseIndianMobile, phoneLast4 } from '../phone/indian-mobile';
import { FULL_NUMBER_SEARCH_ACTION, recordFullNumberSearch } from '../phone/full-number-search';
import { getBanHashKey } from '../../modules/conduct/permanent-ban.check';
import { PROOF_LABELS, SERVER_PROOF_METHODS } from './proof-methods';
import type { ServerProofMethod } from './proof-methods';
import type { NumberProof, ProofCheckAnswer, ProofStatus, ProofSubject } from './number-proof.types';

/** An inbound WhatsApp message proves the number for this long (Meta's free reply window). */
export const WHATSAPP_PROOF_WINDOW_MS = 24 * 60 * 60 * 1000;
/** An answered call by the same agent proves the number for this long (agent forms). */
export const CALL_PROOF_WINDOW_MS = 30 * 60 * 1000;
/**
 * A proof already linked to a record (saved with it, or a link page that was opened with it) still counts for that record's
 * link pages for this long, so a person who sent "Hi" and then takes their time on the page is not sent back to start.
 */
export const LINKED_PROOF_WINDOW_MS = 48 * 60 * 60 * 1000;
/** A call answered a moment "in the future" (clock difference between the calling system and us) still counts. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

export const NUMBER_NOT_PROVED_CODE = 'NUMBER_NOT_PROVED';
export const NUMBER_NOT_PROVED_MESSAGE =
  'This number is not proved yet. Ask them to send Hi to the Laboura WhatsApp number, or use your own answered call to this number.';

export interface ResolveForSaveInput {
  /** The agent saving the form (a recorded call counts only for his own call). */
  staffId: string;
  /** The number being proved, any typed form. */
  phone: string;
  /** What the agent pressed: the Hi check or "No WhatsApp: use my call". Omitted: either is accepted (Hi first). */
  method?: ServerProofMethod;
  now?: Date;
}

export interface ProofOnFileInput extends ProofSubject {
  /** The number the link goes to. */
  linkPhone: string;
  /** The record's main phone (a recorded call on it counts when the link goes to a family WhatsApp number). */
  mainPhone?: string;
  now?: Date;
}

type ProofRow = Prisma.PhoneProofGetPayload<object>;

/**
 * Keyed hash of a number (never the number itself): PhoneProof.phoneHash and CallRecord.customerPhoneHash. A function on its own,
 * so the call module can write it at dial time without the service.
 */
export function phoneProofHash(phone: string): string {
  const digits = phone.replace(/\D/g, '').slice(-10);
  return createHmac('sha256', getBanHashKey()).update(`proof-phone:${digits}`, 'utf8').digest('hex');
}

function baseRef(ref: string): string {
  return ref.split('|')[0];
}

function toProof(row: ProofRow): NumberProof {
  return {
    id: row.id,
    method: row.method as ServerProofMethod,
    label: PROOF_LABELS[row.method as ServerProofMethod],
    // A row made for a second record carries a suffix after '|'; the proof's own reference (message or call id) is what comes before it.
    proofRef: baseRef(row.proofRef),
    provedAt: row.provedAt,
    phoneLast4: row.phoneLast4,
  };
}

@Injectable()
export class NumberProofService {
  constructor(
    protected readonly prisma: PrismaService,
    @Optional() protected readonly audit?: AuditService,
  ) {}

  /** Keyed hash of a number (never the number itself) for PhoneProof and CallRecord.customerPhoneHash. */
  hashPhone(phone: string): string {
    return phoneProofHash(phone);
  }

  /** (1) The person's "Hi": reads the inbox's stored last inbound message of this number and records the proof. */
  async checkWhatsApp(phone: string, now: Date = new Date()): Promise<ProofStatus> {
    const number = parseIndianMobile(phone);
    if (!number) return { proved: false, reason: 'none' };
    const conversation = await this.prisma.whatsAppConversation.findUnique({ where: { phone: number }, select: { id: true } });
    if (!conversation) return { proved: false, reason: 'none' };
    const message = await this.prisma.whatsAppMessage.findFirst({
      where: { conversationId: conversation.id, direction: 'in', providerMessageId: { not: null } },
      orderBy: { createdAt: 'desc' },
      select: { providerMessageId: true, createdAt: true },
    });
    if (!message?.providerMessageId) return { proved: false, reason: 'none' };
    if (now.getTime() - message.createdAt.getTime() > WHATSAPP_PROOF_WINDOW_MS) return { proved: false, reason: 'too_old' };
    const row = await this.upsertProof({
      phone: number,
      method: 'whatsapp_inbound',
      proofRef: message.providerMessageId,
      staffId: null,
      provedAt: message.createdAt,
    });
    return { proved: true, proof: toProof(row) };
  }

  /** (2) The agent's own answered call to this number in the last 30 minutes (answered is written only from the TeleCMI report). */
  async checkCall(staffId: string, phone: string, now: Date = new Date()): Promise<ProofStatus> {
    const number = parseIndianMobile(phone);
    if (!number) return { proved: false, reason: 'none' };
    const hash = this.hashPhone(number);
    const calls = await this.prisma.callRecord.findMany({
      where: { staffId, customerPhoneHash: hash, answered: true, answeredAt: { not: null } },
      orderBy: { answeredAt: 'desc' },
      take: 1,
      select: { id: true, answeredAt: true },
    });
    const call = calls[0];
    if (!call?.answeredAt) return { proved: false, reason: 'none' };
    const age = now.getTime() - call.answeredAt.getTime();
    if (age > CALL_PROOF_WINDOW_MS || age < -CLOCK_SKEW_MS) return { proved: false, reason: 'too_old' };
    const row = await this.upsertProof({ phone: number, method: 'recorded_call', proofRef: call.id, staffId, provedAt: call.answeredAt });
    return { proved: true, proof: toProof(row) };
  }

  /** The "Check" button of the agent forms: both answers in one call, so the screen can show either. */
  async checkForAgent(staffId: string, phone: string, now: Date = new Date()): Promise<{ whatsapp: ProofCheckAnswer; call: ProofCheckAnswer }> {
    const [whatsapp, call] = await Promise.all([this.checkWhatsApp(phone, now), this.checkCall(staffId, phone, now)]);
    return { whatsapp: this.toAnswer(whatsapp), call: this.toAnswer(call) };
  }

  /** What a save needs: finds the proof again on the server (never trusts the screen) or refuses with 409 NUMBER_NOT_PROVED. */
  async resolveForSave(input: ResolveForSaveInput): Promise<NumberProof> {
    const now = input.now ?? new Date();
    const methods: readonly ServerProofMethod[] = input.method ? [input.method] : SERVER_PROOF_METHODS;
    for (const method of methods) {
      const status = method === 'whatsapp_inbound' ? await this.checkWhatsApp(input.phone, now) : await this.checkCall(input.staffId, input.phone, now);
      if (status.proved) return status.proof;
    }
    throw codedError(HttpStatus.CONFLICT, NUMBER_NOT_PROVED_CODE, NUMBER_NOT_PROVED_MESSAGE);
  }

  /** On save: links the proof to the new record; for a WhatsApp proof also links the chat to the record and its agent. */
  async attachToSubject(proof: NumberProof, subject: ProofSubject, staffId: string): Promise<void> {
    await this.linkRow(proof, subject);
    if (proof.method === 'whatsapp_inbound') await this.linkChat(proof, subject, staffId);
    await this.audit?.log({
      actorId: staffId,
      action: 'number_proof.attached',
      entityType: subject.subjectType,
      entityCode: subject.subjectId,
      after: { proofId: proof.id, method: proof.method, phoneLast4: proof.phoneLast4 },
      changedFields: ['numberProof'],
    });
  }

  /**
   * Links a proof row to a record. A proof row belongs to one record: when it already belongs to another (one "Hi" for a
   * number that is a job seeker and a business owner), this record gets its own row with the same proof reference.
   */
  async linkRow(proof: NumberProof, subject: ProofSubject): Promise<ProofRow> {
    const row = await this.prisma.phoneProof.findUniqueOrThrow({ where: { id: proof.id } });
    if (!row.subjectId) {
      const claimed = await this.prisma.phoneProof.updateMany({
        where: { id: row.id, subjectId: null },
        data: { subjectType: subject.subjectType, subjectId: subject.subjectId },
      });
      if (claimed.count === 1) return { ...row, subjectType: subject.subjectType, subjectId: subject.subjectId };
      return this.linkRow(proof, subject);
    }
    if (row.subjectType === subject.subjectType && row.subjectId === subject.subjectId) return row;
    const proofRef = `${baseRef(row.proofRef)}|${subject.subjectType}:${subject.subjectId}`;
    const existing = await this.prisma.phoneProof.findUnique({ where: { method_proofRef: { method: row.method, proofRef } } });
    if (existing) return existing;
    try {
      return await this.prisma.phoneProof.create({
        data: {
          phoneHash: row.phoneHash,
          phoneLast4: row.phoneLast4,
          method: row.method,
          proofRef,
          staffId: row.staffId,
          provedAt: row.provedAt,
          subjectType: subject.subjectType,
          subjectId: subject.subjectId,
        },
      });
    } catch (err) {
      if ((err as { code?: string })?.code !== 'P2002') throw err;
      return this.prisma.phoneProof.findUniqueOrThrow({ where: { method_proofRef: { method: row.method, proofRef } } });
    }
  }

  /** The "Hi" chat lands in the WhatsApp inbox, perhaps with another agent: it follows the new record and the agent who saved it. */
  private async linkChat(proof: NumberProof, subject: ProofSubject, staffId: string): Promise<void> {
    const message = await this.prisma.whatsAppMessage.findUnique({
      where: { providerMessageId: baseRef(proof.proofRef) },
      select: { conversationId: true },
    });
    if (!message) return;
    const conversation = await this.prisma.whatsAppConversation.findUnique({ where: { id: message.conversationId } });
    if (!conversation) return;
    // A chat already linked to another record stays with it (a Team Lead decides that, in the inbox).
    if (conversation.subjectId && (conversation.subjectType !== subject.subjectType || conversation.subjectId !== subject.subjectId)) return;
    // A chat that is open and with another agent moves to the agent who saved the record; a closed one only gets the link.
    if (conversation.status === 'open' && conversation.assignedStaffId !== staffId) {
      await this.prisma.whatsAppConversation.update({
        where: { id: conversation.id },
        data: {
          subjectType: subject.subjectType,
          subjectId: subject.subjectId,
          assignedStaffId: staffId,
          assignedAt: new Date(),
          assignmentReason: 'own_agent',
          escalatedAt: null,
          escalatedFromStaffId: null,
        },
      });
      return;
    }
    await this.prisma.whatsAppConversation.update({
      where: { id: conversation.id },
      data: { subjectType: subject.subjectType, subjectId: subject.subjectId },
    });
  }

  /**
   * The agent's proof check is a lookup by a full number, so it counts against the shared full-number limit (and is audited,
   * last 4 digits only), but once per number per 30 minutes, not once per refresh of the screen. At the limit: 429.
   */
  async countLookupOnce(actor: { id: string; role?: string }, purpose: string, phone: string, now: Date = new Date()): Promise<void> {
    if (!this.audit) return;
    // The same number is told apart from another by the keyed hash of the FULL number, never by its last 4 digits (two numbers can
    // share those): the hash (cut to 24 characters, not a number) is part of the audit row's screen name.
    const screen = `number_proof_${purpose}:${this.hashPhone(phone).slice(0, 24)}`;
    const already = await this.prisma.auditLog.findFirst({
      where: {
        actorId: actor.id,
        action: FULL_NUMBER_SEARCH_ACTION,
        entityCode: screen,
        createdAt: { gte: new Date(now.getTime() - CALL_PROOF_WINDOW_MS) },
      },
      select: { id: true },
    });
    if (already) return;
    await recordFullNumberSearch(this.prisma, this.audit, actor, screen, phone, now);
  }

  /**
   * (3) "Is this number proved for this subject, and by what" (the server's question; never the screen's tick).
   * Order: the person's own "Hi" in the last 24 hours (live from the inbox); else a proof already linked to this record, for the
   * number the link went to or, when the link went to a separate WhatsApp number, a recorded call on the main phone, within 48 hours.
   */
  async proofOnFile(input: ProofOnFileInput): Promise<ProofStatus> {
    const now = input.now ?? new Date();
    const live = await this.checkWhatsApp(input.linkPhone, now);
    if (live.proved) return live;
    const hashes = [this.hashPhone(input.linkPhone)];
    const rows = await this.prisma.phoneProof.findMany({
      where: { subjectType: input.subjectType, subjectId: input.subjectId, provedAt: { gte: new Date(now.getTime() - LINKED_PROOF_WINDOW_MS) } },
      orderBy: { provedAt: 'desc' },
    });
    const mainHash = input.mainPhone ? this.hashPhone(input.mainPhone) : hashes[0];
    for (const row of rows) {
      const forLinkNumber = row.phoneHash === hashes[0];
      const callOnMainPhone = row.method === 'recorded_call' && row.phoneHash === mainHash;
      if (forLinkNumber || callOnMainPhone) return { proved: true, proof: toProof(row) };
    }
    return live;
  }

  /** The screen's answer for a status (no ids, no number). */
  toAnswer(status: ProofStatus): ProofCheckAnswer {
    if (!status.proved) return { proved: false, method: null, label: null, provedAt: null, reason: status.reason };
    return {
      proved: true,
      method: status.proof.method,
      label: status.proof.label,
      provedAt: status.proof.provedAt.toISOString(),
      reason: null,
    };
  }

  private async upsertProof(input: { phone: string; method: ServerProofMethod; proofRef: string; staffId: string | null; provedAt: Date }): Promise<ProofRow> {
    const key = { method_proofRef: { method: input.method, proofRef: input.proofRef } };
    const found = await this.prisma.phoneProof.findUnique({ where: key });
    if (found) return found;
    try {
      return await this.prisma.phoneProof.create({
        data: {
          phoneHash: this.hashPhone(input.phone),
          phoneLast4: phoneLast4(input.phone),
          method: input.method,
          proofRef: input.proofRef,
          staffId: input.staffId,
          provedAt: input.provedAt,
        },
      });
    } catch (err) {
      if ((err as { code?: string })?.code !== 'P2002') throw err;
      return this.prisma.phoneProof.findUniqueOrThrow({ where: key });
    }
  }
}
