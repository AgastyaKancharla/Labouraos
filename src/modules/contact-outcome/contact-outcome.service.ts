import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CallRecord, ContactOutcome, Prisma, WhatsAppConversation } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OwnTeam } from '../../common/rbac/own-team';
import { managerTreeIds } from '../../common/rbac/manager-scope';
import { decryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { ContactChannel, ContactOutcomeCode, OutcomeInput, ValidOutcome, istDayStart, sameIstDay, validateOutcome } from './contact-outcomes';
import { assertNoPendingOutcome, pendingOutcomeCalls } from './pending-outcome';

export interface OutcomeActor {
  id: string;
  role: string;
}

/** What a history row needs besides the validated outcome. */
export interface WriteContact {
  channel: ContactChannel;
  source: string | null;
  staffId: string;
  valid: ValidOutcome;
  phone?: string | null;
  subjectType?: string | null;
  subjectId?: string | null;
  conversationId?: string | null;
  callRecordId?: string | null;
  callbackTaskId?: string | null;
  openedAt?: Date | null;
  now: Date;
}

function tenDigits(value: string | null | undefined): string {
  return String(value ?? '').replace(/\D/g, '').slice(-10);
}

/**
 * Contact outcomes (owner, 21 Dec 2026): the history of what came of every call, missed call, chat round and partner lead.
 * A row is never overwritten by the next contact; a correction keeps what it replaced in `previous`. Every write is audited
 * with codes only (no note, no reason text, no phone).
 */
@Injectable()
export class ContactOutcomeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The hash that stands for a number in this table (never the number). */
  hashOf(phone: string | null | undefined): string | null {
    const digits = tenDigits(phone);
    return digits.length === 10 ? phoneProofHash(digits) : null;
  }

  // ---------- the hard block ----------

  /** 409 OUTCOME_REQUIRED while this call agent has an answered call without an outcome. Other roles are never blocked. */
  async assertNoPendingOutcome(actor: OutcomeActor): Promise<void> {
    await assertNoPendingOutcome(this.prisma, actor);
  }

  async pendingFor(staffId: string) {
    const [first] = await pendingOutcomeCalls(this.prisma, [staffId]);
    return first ? { callRecordId: first.callRecordId, code: first.code, endedAt: first.endedAt?.toISOString() ?? null, hasRecord: first.hasRecord } : null;
  }

  // ---------- writing ----------

  /** One row; a call or a chat round that already has one is corrected instead (same rules as `correct`). */
  async write(input: WriteContact): Promise<ContactOutcome> {
    const { valid, now } = input;
    const existing = input.callRecordId
      ? await this.prisma.contactOutcome.findUnique({ where: { callRecordId: input.callRecordId } })
      : null;
    if (existing) {
      return this.applyCorrection(existing, valid, input.staffId, 'self_resubmit', null, now);
    }
    let round = 1;
    if (input.conversationId) {
      const last = await this.prisma.contactOutcome.findFirst({
        where: { conversationId: input.conversationId },
        orderBy: { round: 'desc' },
        select: { round: true },
      });
      round = (last?.round ?? 0) + 1;
    }
    const row = await this.prisma.contactOutcome.create({
      data: {
        phoneHash: this.hashOf(input.phone),
        subjectType: input.subjectType ?? null,
        subjectId: input.subjectId ?? null,
        channel: input.channel,
        source: input.source,
        conversationId: input.conversationId ?? null,
        callRecordId: input.callRecordId ?? null,
        callbackTaskId: input.callbackTaskId ?? null,
        staffId: input.staffId,
        outcome: valid.outcome,
        reasons: valid.reasons,
        note: valid.note,
        followUpAt: valid.followUpAt,
        followUpMonth: valid.followUpMonth,
        round,
        openedAt: input.openedAt ?? null,
        createdAt: now,
      },
    });
    await this.audit.log({
      actorId: input.staffId,
      action: 'contact_outcome.recorded',
      entityType: 'contact_outcome',
      entityCode: row.id,
      after: { channel: row.channel, outcome: row.outcome, reasons: row.reasons, round: row.round },
      changedFields: ['outcome'],
    });
    await this.applyFollowUps(row, now);
    return row;
  }

  /** Old-style value (an old call or chat or partner-lead outcome): mapped, not validated, never breaks old callers. */
  legacyValid(outcome: ContactOutcomeCode, extra: { followUpAt?: Date | null; note?: string | null } = {}): ValidOutcome {
    return { outcome, reasons: [], note: extra.note ? extra.note.slice(0, 200) : null, followUpAt: extra.followUpAt ?? null, followUpMonth: null };
  }

  validate(input: OutcomeInput, now: Date): ValidOutcome {
    return validateOutcome(input, now);
  }

  // ---------- what follows ----------

  /**
   * call_back → a callback task on that date and time for the same agent; future → the person appears in the same agent's
   * call list on the 1st of the month (and the automatic WhatsApp goes that morning, `FutureFollowUpService`).
   * Only for a person with a record: a task needs one. A person with no record keeps the follow-up on this row, shown on
   * the agent's Home card.
   */
  private async applyFollowUps(row: ContactOutcome, now: Date): Promise<void> {
    if (!row.subjectType || !row.subjectId || !row.followUpAt) return;
    if (row.outcome !== 'call_back' && row.outcome !== 'future') return;
    const sourceCallRecordId = row.callRecordId;
    if (sourceCallRecordId) {
      await this.prisma.callTask.upsert({
        where: { sourceCallRecordId_kind: { sourceCallRecordId, kind: 'callback' } },
        create: { staffId: row.staffId, subjectType: row.subjectType, subjectId: row.subjectId, kind: 'callback', dueAt: row.followUpAt, sourceCallRecordId },
        update: { dueAt: row.followUpAt, status: 'open', doneAt: null, doneCallRecordId: null, staffId: row.staffId },
      });
    } else {
      const open = await this.prisma.callTask.findFirst({
        where: { staffId: row.staffId, subjectType: row.subjectType, subjectId: row.subjectId, kind: 'callback', status: 'open', sourceCallRecordId: null },
        select: { id: true },
      });
      if (open) await this.prisma.callTask.update({ where: { id: open.id }, data: { dueAt: row.followUpAt } });
      else {
        await this.prisma.callTask.create({
          data: { staffId: row.staffId, subjectType: row.subjectType, subjectId: row.subjectId, kind: 'callback', dueAt: row.followUpAt },
        });
      }
    }
    void now;
  }

  // ---------- correction ----------

  /**
   * The agent changes his own outcome the same IST day; after that only his Team Lead (own team), his Manager (own tree) or
   * the CEO, with a reason (3 to 200 characters, kept on the row, never in the audit log).
   */
  async correct(actor: OutcomeActor, id: string, input: OutcomeInput, reason: unknown, now: Date): Promise<ContactOutcome> {
    const row = await this.prisma.contactOutcome.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Outcome not found');
    const sameDay = sameIstDay(row.createdAt, now);
    const own = row.staffId === actor.id;
    const text = typeof reason === 'string' ? reason.trim() : '';
    if (own && sameDay) {
      return this.applyCorrection(row, validateOutcome(input, now), actor.id, 'own_same_day', text || null, now);
    }
    const senior = await this.mayCorrectLater(actor, row);
    if (!senior) {
      throw new ForbiddenException(own ? 'You can change your own outcome only on the day you recorded it. Ask your Team Lead.' : 'Access denied: this outcome is outside your team');
    }
    if (text.length < 3 || text.length > 200) {
      throw new BadRequestException({ statusCode: 400, code: 'CORRECTION_REASON_REQUIRED', message: 'A reason (3 to 200 characters) is required' });
    }
    return this.applyCorrection(row, validateOutcome(input, now), actor.id, 'senior', text, now);
  }

  private async mayCorrectLater(actor: OutcomeActor, row: ContactOutcome): Promise<boolean> {
    if (actor.role === 'ceo') return true;
    if (actor.role === 'team_lead') return new OwnTeam(this.prisma).includes(actor.id, row.staffId);
    if (actor.role === 'manager') return (await managerTreeIds(this.prisma, actor.id)).includes(row.staffId);
    return false;
  }

  private async applyCorrection(row: ContactOutcome, valid: ValidOutcome, byStaffId: string, how: string, reason: string | null, now: Date): Promise<ContactOutcome> {
    const snapshot = {
      outcome: row.outcome,
      reasons: row.reasons,
      followUpAt: row.followUpAt?.toISOString() ?? null,
      followUpMonth: row.followUpMonth,
      at: (row.correctedAt ?? row.createdAt).toISOString(),
      byStaffId: row.correctedByStaffId ?? row.staffId,
    };
    const history = Array.isArray(row.previous) ? (row.previous as Prisma.JsonArray) : [];
    const updated = await this.prisma.contactOutcome.update({
      where: { id: row.id },
      data: {
        outcome: valid.outcome,
        reasons: valid.reasons,
        note: valid.note,
        followUpAt: valid.followUpAt,
        followUpMonth: valid.followUpMonth,
        // A future month that changed gets its message decision again.
        futureMessageAt: valid.outcome === 'future' && valid.followUpMonth === row.followUpMonth ? row.futureMessageAt : null,
        futureMessageStatus: valid.outcome === 'future' && valid.followUpMonth === row.followUpMonth ? row.futureMessageStatus : null,
        correctedAt: now,
        correctedByStaffId: byStaffId,
        correctionReason: reason,
        previous: history.concat([snapshot as Prisma.JsonValue]) as Prisma.InputJsonValue,
      },
    });
    await this.audit.log({
      actorId: byStaffId,
      action: 'contact_outcome.corrected',
      entityType: 'contact_outcome',
      entityCode: row.id,
      before: { outcome: row.outcome, reasons: row.reasons },
      after: { outcome: updated.outcome, reasons: updated.reasons, how },
      changedFields: ['outcome', 'reasons'],
    });
    await this.applyFollowUps(updated, now);
    return updated;
  }

  // ---------- helpers for the callers ----------

  /** The other person's number on a call (record phone, or the sealed dialled number). Null when unknown. */
  async phoneOfCall(call: CallRecord): Promise<string | null> {
    // Owner, 21 Dec 2026: a call to one of the record's extra numbers went to that number.
    if (call.extraNumberId) {
      const extra = await this.prisma.extraContactNumber.findUnique({ where: { id: call.extraNumberId }, select: { phone: true } });
      if (extra?.phone) return extra.phone;
    }
    if (call.subjectType && call.subjectId) {
      const table = call.subjectType === 'job_seeker' ? this.prisma.jobSeeker : call.subjectType === 'business' ? this.prisma.business : call.subjectType === 'referral' ? this.prisma.referral : null;
      if (table) {
        const found = await (table as unknown as { findUnique(a: unknown): Promise<{ phone: string | null } | null> }).findUnique({ where: { id: call.subjectId }, select: { phone: true } });
        if (found?.phone) return found.phone;
      }
    }
    if (call.dialledPhoneEncrypted) {
      try {
        return decryptDialledNumber(call.dialledPhoneEncrypted);
      } catch {
        return null;
      }
    }
    return null;
  }

  /** missed_call when this call was the call back of a missed call (it closed that missed call as its first try), else call. */
  async channelOfCall(call: CallRecord): Promise<{ channel: ContactChannel; callbackTaskId: string | null }> {
    const phone = await this.phoneOfCall(call);
    const digits = tenDigits(phone);
    const at = call.startedAt ?? call.createdAt;
    const task = await this.prisma.callbackTask.findFirst({
      where: { firstAttemptAt: at, status: 'completed', ...(digits.length === 10 ? { phone: { endsWith: digits } } : { id: '__none__' }) },
      select: { id: true },
    });
    if (task && call.direction !== 'inbound') return { channel: 'missed_call', callbackTaskId: task.id };
    return { channel: 'call', callbackTaskId: null };
  }

  sourceOfChat(conversation: Pick<WhatsAppConversation, 'adSourceId'>): string {
    return conversation.adSourceId ? 'ad' : 'walk_in_chat';
  }

  /** Chats this agent answered today that have no outcome yet (the end-of-day sweep). */
  async chatsWithoutOutcome(staffId: string, now: Date) {
    const dayStart = istDayStart(now);
    const rows = await this.prisma.whatsAppConversation.findMany({
      where: { assignedStaffId: staffId, status: 'open', lastOutboundAt: { gte: dayStart }, messages: { some: { direction: 'out', sentByStaffId: staffId, createdAt: { gte: dayStart } } } },
      orderBy: { lastOutboundAt: 'desc' },
      select: { id: true, profileName: true, subjectType: true, subjectId: true, lastMessagePreview: true, lastOutboundAt: true, phone: true },
      take: 200,
    });
    return rows.map((c) => ({
      conversationId: c.id,
      name: c.profileName,
      subjectType: c.subjectType,
      subjectId: c.subjectId,
      preview: c.lastMessagePreview,
      lastReplyAt: c.lastOutboundAt?.toISOString() ?? null,
    }));
  }

  /** The suggested outcome for a chat (pre-ticked, the agent confirms). */
  async suggestForChat(conversation: WhatsAppConversation): Promise<ContactOutcomeCode | null> {
    if (conversation.subjectType && conversation.subjectId) {
      const link = await this.prisma.publicLink.findFirst({
        where: { subjectType: conversation.subjectType, subjectId: conversation.subjectId, createdAt: { gte: conversation.openedAt } },
        select: { id: true },
      });
      if (link) return 'registered';
      const seeker = conversation.subjectType === 'job_seeker'
        ? await this.prisma.jobSeeker.findUnique({ where: { id: conversation.subjectId }, select: { createdAt: true } })
        : null;
      if (seeker) return seeker.createdAt >= conversation.openedAt ? 'registered' : 'already_registered';
    }
    return null;
  }
}
