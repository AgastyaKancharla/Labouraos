import { Injectable, Logger } from '@nestjs/common';
import { CallRecord, ContactOutcome, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { mobileLookupValues, nationalMobileDigits } from '../../common/phone/indian-mobile';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { ContactOutcomeClock } from '../contact-outcome/contact-outcome.clock';
import { ContactOutcomeService } from '../contact-outcome/contact-outcome.service';
import { isContactOutcome } from '../contact-outcome/contact-outcomes';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { InboxFacts, InboxItemFields, InboxOutcomeFacts, deriveInboxItem } from './inbox-state';

/** Look-back for chats, missed calls and calls (owner plan: 14 days). */
export const PROJECT_WINDOW_DAYS = 14;
export const PROJECT_MAX_PHONES = 500;
/** Each tick re-reads this far before the cursor, so a row written a moment before it was saved is not missed. */
export const PROJECT_OVERLAP_MS = 2 * 60 * 1000;
export const PROJECTOR_CURSOR_KEY = '_inbox_projector_cursor';
const SOURCE_LIMIT = 500;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Items that may turn "Done, no reply" with the clock alone (48 hours of silence), looked at again each tick. */
const TIME_SWEEP_LIMIT = 200;

export interface ProjectorTickResult {
  ran: boolean;
  phones: number;
  written: number;
  cursor: string | null;
}

export type AfterTick = (phones: string[], now: Date) => Promise<void> | void;

type Candidate = { phone: string; at: Date };

const key = (phone: string | null | undefined): string => (phone ? nationalMobileDigits(phone) : '');
const validKey = (k: string) => k.length === 10;

/**
 * Overnight build, 21 Dec 2026 (shadow): fills InboxItem, one row per phone, from today's tables. It reads the WhatsApp,
 * missed-call, call and outcome tables and writes only InboxItem. Nobody reads the rows yet. Runs only when the
 * `inbox_items` switch is not `off`.
 */
@Injectable()
export class InboxProjectorService {
  private readonly logger = new Logger(InboxProjectorService.name);
  private readonly afterTickCallbacks: AfterTick[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly switches: RuntimeSwitchService,
    private readonly outcomes: ContactOutcomeService,
    private readonly clock: ContactOutcomeClock,
  ) {}

  /** Other builders register here (the hand-out engine); they never edit this file. */
  onAfterTick(fn: AfterTick): void {
    this.afterTickCallbacks.push(fn);
  }

  async tick(): Promise<ProjectorTickResult> {
    if ((await this.switches.value('inbox_items')) === 'off') return { ran: false, phones: 0, written: 0, cursor: null };
    const now = this.clock.now();
    const stored = await this.switches.getInternal(PROJECTOR_CURSOR_KEY);
    const parsed = stored ? new Date(stored) : null;
    const cursor = parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date(now.getTime() - PROJECT_WINDOW_DAYS * DAY_MS);
    const since = new Date(cursor.getTime() - PROJECT_OVERLAP_MS);

    const { candidates, limit } = await this.changedSince(since, now);
    // Oldest change first; at most 500 phones; the cursor moves to the last change that was handled.
    const sorted = candidates.filter((c) => !limit || c.at.getTime() <= limit.getTime()).sort((a, b) => a.at.getTime() - b.at.getTime());
    const chosen = new Map<string, Date>();
    let lastAt: Date | null = null;
    for (const c of sorted) {
      if (!chosen.has(c.phone) && chosen.size >= PROJECT_MAX_PHONES) break;
      chosen.set(c.phone, c.at);
      lastAt = c.at;
    }
    const cut = sorted.length > 0 && lastAt !== null && sorted.some((c) => c.at.getTime() > lastAt!.getTime() && !chosen.has(c.phone));
    // Nothing cut off and no source ran out of room: the cursor moves to this tick's start.
    const nextCursor = cut || limit ? lastAt ?? cursor : now;

    const phones = new Set<string>(chosen.keys());
    for (const p of await this.timeSweepPhones(now)) phones.add(p);
    const written = await this.projectMany([...phones], now);
    await this.switches.setInternal(PROJECTOR_CURSOR_KEY, nextCursor.toISOString());
    for (const fn of this.afterTickCallbacks) {
      try {
        await fn([...phones], now);
      } catch (error) {
        this.logger.warn(`inbox projector callback failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { ran: true, phones: phones.size, written, cursor: nextCursor.toISOString() };
  }

  /** Project one number now (for others). Returns true when the row changed. */
  async project(phone: string): Promise<boolean> {
    const k = key(phone);
    if (!validKey(k)) return false;
    return (await this.projectMany([k], this.clock.now())) > 0;
  }

  // ---------- what changed ----------

  private async changedSince(since: Date, now: Date): Promise<{ candidates: Candidate[]; limit: Date | null }> {
    const windowStart = new Date(now.getTime() - PROJECT_WINDOW_DAYS * DAY_MS);
    const from = since.getTime() < windowStart.getTime() ? windowStart : since;
    const candidates: Candidate[] = [];
    const truncated: Date[] = [];
    const add = (phone: string | null | undefined, at: Date) => {
      const k = key(phone);
      if (validKey(k)) candidates.push({ phone: k, at });
    };

    const chats = await this.prisma.whatsAppConversation.findMany({ where: { updatedAt: { gte: from } }, orderBy: { updatedAt: 'asc' }, take: SOURCE_LIMIT, select: { phone: true, updatedAt: true } });
    chats.forEach((c) => add(c.phone, c.updatedAt));
    if (chats.length >= SOURCE_LIMIT) truncated.push(chats[chats.length - 1].updatedAt);

    const tasks = await this.prisma.callbackTask.findMany({ where: { updatedAt: { gte: from } }, orderBy: { updatedAt: 'asc' }, take: SOURCE_LIMIT, select: { phone: true, updatedAt: true } });
    tasks.forEach((t) => add(t.phone, t.updatedAt));
    if (tasks.length >= SOURCE_LIMIT) truncated.push(tasks[tasks.length - 1].updatedAt);

    const calls = await this.prisma.callRecord.findMany({ where: { updatedAt: { gte: from } }, orderBy: { updatedAt: 'asc' }, take: SOURCE_LIMIT });
    for (const call of calls) add(await this.outcomes.phoneOfCall(call), call.updatedAt);
    if (calls.length >= SOURCE_LIMIT) truncated.push(calls[calls.length - 1].updatedAt);

    const made = await this.prisma.contactOutcome.findMany({ where: { createdAt: { gte: from } }, orderBy: { createdAt: 'asc' }, take: SOURCE_LIMIT });
    const fixed = await this.prisma.contactOutcome.findMany({ where: { correctedAt: { gte: from } }, orderBy: { correctedAt: 'asc' }, take: SOURCE_LIMIT });
    if (made.length >= SOURCE_LIMIT) truncated.push(made[made.length - 1].createdAt);
    if (fixed.length >= SOURCE_LIMIT && fixed[fixed.length - 1].correctedAt) truncated.push(fixed[fixed.length - 1].correctedAt as Date);
    for (const o of made) add(await this.phoneOfOutcome(o), o.createdAt);
    for (const o of fixed) add(await this.phoneOfOutcome(o), (o.correctedAt ?? o.createdAt) as Date);

    const limit = truncated.length ? new Date(Math.min(...truncated.map((d) => d.getTime()))) : null;
    return { candidates, limit };
  }

  private async phoneOfOutcome(o: ContactOutcome): Promise<string | null> {
    if (o.conversationId) {
      const c = await this.prisma.whatsAppConversation.findUnique({ where: { id: o.conversationId }, select: { phone: true } });
      if (c?.phone) return c.phone;
    }
    if (o.callRecordId) {
      const call = await this.prisma.callRecord.findUnique({ where: { id: o.callRecordId } });
      const phone = call ? await this.outcomes.phoneOfCall(call) : null;
      if (phone) return phone;
    }
    if (o.subjectType && o.subjectId) {
      const found = await this.recordPhone(o.subjectType, o.subjectId);
      if (found) return found;
    }
    return null;
  }

  private async recordPhone(type: string, id: string): Promise<string | null> {
    if (type === 'job_seeker') return (await this.prisma.jobSeeker.findUnique({ where: { id }, select: { phone: true } }))?.phone ?? null;
    if (type === 'business') return (await this.prisma.business.findUnique({ where: { id }, select: { phone: true } }))?.phone ?? null;
    if (type === 'referral') return (await this.prisma.referral.findUnique({ where: { id }, select: { phone: true } }))?.phone ?? null;
    return null;
  }

  /** The 48-hour "Done, no reply" rule runs on the clock alone: look again at items that could turn done. */
  private async timeSweepPhones(now: Date): Promise<string[]> {
    const rows = await this.prisma.inboxItem.findMany({
      where: { state: { in: ['new', 'waiting_us', 'tried'] }, callTries: { gte: 3 }, lastInboundAt: { lte: new Date(now.getTime() - 48 * 60 * 60 * 1000) } },
      take: TIME_SWEEP_LIMIT,
      select: { phone: true },
    });
    return rows.map((r) => r.phone);
  }

  // ---------- facts and writing ----------

  async projectMany(phones: string[], now: Date): Promise<number> {
    const list = [...new Set(phones.map(key).filter(validKey))];
    if (list.length === 0) return 0;
    const factsByPhone = await this.loadFacts(list, now);
    const existing = await this.prisma.inboxItem.findMany({ where: { phone: { in: list } } });
    const existingByPhone = new Map(existing.map((e) => [e.phone, e]));
    let written = 0;
    for (const phone of list) {
      const facts = factsByPhone.get(phone);
      const had = existingByPhone.get(phone);
      if (!facts) continue;
      // An item is made only for a number that wrote to us or rang us; calls out to a number do not make one.
      if (!had && !facts.chat && facts.callbacks.length === 0) continue;
      const f = deriveInboxItem(facts, now);
      if (had && sameFields(had, f)) continue;
      await this.write(phone, f, now);
      written += 1;
    }
    return written;
  }

  private async write(phone: string, f: InboxItemFields, now: Date): Promise<void> {
    await this.prisma.inboxItem.upsert({
      where: { phone },
      create: {
        phone,
        subjectType: f.subjectType,
        subjectId: f.subjectId,
        conversationId: f.conversationId,
        kind: f.kind,
        state: f.state,
        doneReason: f.doneReason,
        needsReply: f.needsReply,
        needsCall: f.needsCall,
        waitingSince: f.waitingSince,
        dueAt: f.dueAt,
        priority: f.priority,
        ownerStaffId: f.ownerStaffId,
        ownerSince: f.ownerSince,
        ownerReason: f.ownerReason,
        ownerConflict: f.ownerConflict,
        lastHandledByStaffId: f.lastHandledByStaffId,
        missedRings: f.missedRings,
        callTries: f.callTries,
        answeredOnWhatsAppAt: f.answeredOnWhatsAppAt,
        lastInboundAt: f.lastInboundAt,
        lastOutboundAt: f.lastOutboundAt,
        lastEventAt: f.lastEventAt,
        lastEventKind: f.lastEventKind,
        projectedAt: now,
      },
      update: {
        subjectType: f.subjectType,
        subjectId: f.subjectId,
        conversationId: f.conversationId,
        kind: f.kind,
        state: f.state,
        doneReason: f.doneReason,
        needsReply: f.needsReply,
        needsCall: f.needsCall,
        waitingSince: f.waitingSince,
        dueAt: f.dueAt,
        priority: f.priority,
        ownerStaffId: f.ownerStaffId,
        ownerSince: f.ownerSince,
        ownerReason: f.ownerReason,
        ownerConflict: f.ownerConflict,
        lastHandledByStaffId: f.lastHandledByStaffId,
        missedRings: f.missedRings,
        callTries: f.callTries,
        answeredOnWhatsAppAt: f.answeredOnWhatsAppAt,
        lastInboundAt: f.lastInboundAt,
        lastOutboundAt: f.lastOutboundAt,
        lastEventAt: f.lastEventAt,
        lastEventKind: f.lastEventKind,
        projectedAt: now,
      },
    });
  }

  /** Reads everything for these numbers in a handful of queries (never one query per number). */
  async loadFacts(phones: string[], now: Date): Promise<Map<string, InboxFacts>> {
    const windowStart = new Date(now.getTime() - PROJECT_WINDOW_DAYS * DAY_MS);
    const lookup = [...new Set(phones.flatMap((p) => mobileLookupValues(p)))];
    const hashOf = new Map(phones.map((p) => [p, phoneProofHash(p)]));
    const phoneOfHash = new Map([...hashOf].map(([p, h]) => [h, p]));

    const chats = await this.prisma.whatsAppConversation.findMany({ where: { phone: { in: lookup } } });
    const chatByPhone = new Map(chats.map((c) => [key(c.phone), c]));
    const tasks = await this.prisma.callbackTask.findMany({ where: { phone: { in: lookup }, createdAt: { gte: windowStart } }, orderBy: { createdAt: 'asc' } });

    // Records: the chat's own link first, else the number.
    const [seekers, businesses, referrals] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { OR: [{ phone: { in: lookup } }, { whatsappPhone: { in: lookup } }] }, select: { id: true, phone: true, whatsappPhone: true, paymentReceivedAt: true } }),
      this.prisma.business.findMany({ where: { OR: [{ phone: { in: lookup } }, { contactWhatsAppPhone: { in: lookup } }] }, select: { id: true, phone: true, contactWhatsAppPhone: true, firstHirePaidAt: true, firstHirePaidOutside: true } }),
      this.prisma.referral.findMany({ where: { phone: { in: lookup } }, select: { id: true, phone: true } }),
    ]);
    const linkedIds = chats.filter((c) => c.subjectType && c.subjectId);
    const records = new Map<string, NonNullable<InboxFacts['record']>>();
    const putRecord = (phone: string, rec: NonNullable<InboxFacts['record']>) => {
      if (!records.has(phone)) records.set(phone, rec);
    };
    const seekerById = new Map(seekers.map((s) => [s.id, s]));
    const businessById = new Map(businesses.map((b) => [b.id, b]));
    // Linked subjects not found by number (the chat was linked by hand).
    const missingSeekers = linkedIds.filter((c) => c.subjectType === 'job_seeker' && !seekerById.has(c.subjectId as string)).map((c) => c.subjectId as string);
    const missingBusinesses = linkedIds.filter((c) => c.subjectType === 'business' && !businessById.has(c.subjectId as string)).map((c) => c.subjectId as string);
    if (missingSeekers.length) for (const s of await this.prisma.jobSeeker.findMany({ where: { id: { in: missingSeekers } }, select: { id: true, phone: true, whatsappPhone: true, paymentReceivedAt: true } })) seekerById.set(s.id, s);
    if (missingBusinesses.length) for (const b of await this.prisma.business.findMany({ where: { id: { in: missingBusinesses } }, select: { id: true, phone: true, contactWhatsAppPhone: true, firstHirePaidAt: true, firstHirePaidOutside: true } })) businessById.set(b.id, b);
    for (const c of linkedIds) {
      const p = key(c.phone);
      if (c.subjectType === 'job_seeker' && seekerById.has(c.subjectId as string)) putRecord(p, { type: 'job_seeker', id: c.subjectId as string, paid: Boolean(seekerById.get(c.subjectId as string)!.paymentReceivedAt) });
      else if (c.subjectType === 'business' && businessById.has(c.subjectId as string)) {
        const b = businessById.get(c.subjectId as string)!;
        putRecord(p, { type: 'business', id: b.id, paid: Boolean(b.firstHirePaidAt || b.firstHirePaidOutside) });
      } else if (c.subjectType === 'referral') putRecord(p, { type: 'referral', id: c.subjectId as string, paid: false });
    }
    for (const s of seekers) {
      for (const raw of [s.phone, s.whatsappPhone]) if (raw) putRecord(key(raw), { type: 'job_seeker', id: s.id, paid: Boolean(s.paymentReceivedAt) });
    }
    for (const b of businesses) {
      for (const raw of [b.phone, b.contactWhatsAppPhone]) if (raw) putRecord(key(raw), { type: 'business', id: b.id, paid: Boolean(b.firstHirePaidAt || b.firstHirePaidOutside) });
    }
    for (const r of referrals) if (r.phone) putRecord(key(r.phone), { type: 'referral', id: r.id, paid: false });

    // Messages by a person.
    const chatIds = chats.map((c) => c.id);
    const humanRecent = chatIds.length
      ? await this.prisma.whatsAppMessage.findMany({ where: { conversationId: { in: chatIds }, direction: 'out', sentByStaffId: { not: null }, createdAt: { gte: windowStart } }, select: { conversationId: true, createdAt: true, sentByStaffId: true } })
      : [];
    const humanEver = chatIds.length
      ? await this.prisma.whatsAppMessage.findMany({ where: { conversationId: { in: chatIds }, direction: 'out', sentByStaffId: { not: null } }, distinct: ['conversationId'], select: { conversationId: true } })
      : [];
    const humanEverChats = new Set(humanEver.map((m) => m.conversationId));
    const phoneOfChat = new Map(chats.map((c) => [c.id, key(c.phone)]));

    // Calls: by the dialled-number hash, by the record, plus the calls whose number we can read.
    const subjectPairs = [...records.entries()].map(([, r]) => ({ subjectType: r.type, subjectId: r.id }));
    const callWhere: Prisma.CallRecordWhereInput[] = [{ customerPhoneHash: { in: [...phoneOfHash.keys()] } }];
    if (subjectPairs.length) callWhere.push(...subjectPairs);
    const calls: CallRecord[] = await this.prisma.callRecord.findMany({ where: { createdAt: { gte: windowStart }, OR: callWhere } });
    const phoneBySubject = new Map([...records.entries()].map(([p, r]) => [`${r.type}:${r.id}`, p]));
    const callsByPhone = new Map<string, InboxFacts['calls']>();
    for (const call of calls) {
      let phone: string | null = call.customerPhoneHash ? phoneOfHash.get(call.customerPhoneHash) ?? null : null;
      if (!phone && call.subjectType && call.subjectId) phone = phoneBySubject.get(`${call.subjectType}:${call.subjectId}`) ?? null;
      if (!phone) continue;
      const list = callsByPhone.get(phone) ?? [];
      list.push({ at: call.startedAt ?? call.createdAt, direction: call.direction === 'inbound' ? 'inbound' : 'outbound', answered: call.answered, staffId: call.staffId });
      callsByPhone.set(phone, list);
    }

    // Outcomes: by chat, by record, by number; the newest one per number.
    const outcomeWhere: Prisma.ContactOutcomeWhereInput[] = [{ phoneHash: { in: [...phoneOfHash.keys()] } }];
    if (chatIds.length) outcomeWhere.push({ conversationId: { in: chatIds } });
    if (subjectPairs.length) outcomeWhere.push(...subjectPairs);
    const outcomeRows = await this.prisma.contactOutcome.findMany({ where: { OR: outcomeWhere }, orderBy: { createdAt: 'desc' }, take: Math.max(200, phones.length * 6) });
    const outcomeByPhone = new Map<string, InboxOutcomeFacts>();
    const everOutcome = new Set<string>();
    for (const o of outcomeRows) {
      let phone: string | null = o.phoneHash ? phoneOfHash.get(o.phoneHash) ?? null : null;
      if (!phone && o.conversationId) phone = phoneOfChat.get(o.conversationId) ?? null;
      if (!phone && o.subjectType && o.subjectId) phone = phoneBySubject.get(`${o.subjectType}:${o.subjectId}`) ?? null;
      if (!phone || !isContactOutcome(o.outcome)) continue;
      everOutcome.add(phone);
      const at = o.correctedAt && o.correctedAt.getTime() > o.createdAt.getTime() ? o.correctedAt : o.createdAt;
      const had = outcomeByPhone.get(phone);
      if (!had || at.getTime() > had.at.getTime()) outcomeByPhone.set(phone, { code: o.outcome, at, followUpAt: o.followUpAt });
    }

    const result = new Map<string, InboxFacts>();
    for (const phone of phones) {
      const chat = chatByPhone.get(phone) ?? null;
      const answeredCall = (callsByPhone.get(phone) ?? []).some((c) => c.answered);
      const humanOutboundEver = Boolean(chat && humanEverChats.has(chat.id));
      result.set(phone, {
        record: records.get(phone) ?? null,
        chat: chat
          ? {
              id: chat.id,
              assignedStaffId: chat.assignedStaffId,
              assignedAt: chat.assignedAt,
              assignmentReason: chat.assignmentReason,
              waitingSince: chat.waitingSince,
              lastInboundAt: chat.lastInboundAt,
              lastOutboundAt: chat.lastOutboundAt,
              lastMessageAt: chat.lastMessageAt,
              botStep: chat.botStep,
              botKind: botAnswerText(chat.botAnswers, 'kind'),
              botEnded: botAnswerText(chat.botAnswers, 'ended'),
            }
          : null,
        callbacks: tasks.filter((t) => key(t.phone) === phone).map((t) => ({ createdAt: t.createdAt, open: t.status !== 'completed', assignedToStaffId: t.assignedToStaffId, assignedAt: t.assignedAt, assignmentReason: t.assignmentReason })),
        calls: callsByPhone.get(phone) ?? [],
        humanMessages: humanRecent.filter((m) => phoneOfChat.get(m.conversationId) === phone).map((m) => ({ at: m.createdAt, staffId: m.sentByStaffId as string })),
        humanContactEver: humanOutboundEver || answeredCall || everOutcome.has(phone),
        humanOutboundEver,
        outcome: outcomeByPhone.get(phone) ?? null,
      });
    }
    return result;
  }
}

function botAnswerText(answers: Prisma.JsonValue | null, field: string): string | null {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return null;
  const value = (answers as Record<string, Prisma.JsonValue>)[field];
  return typeof value === 'string' ? value : null;
}

const SAME_KEYS: Array<keyof InboxItemFields> = [
  'subjectType', 'subjectId', 'conversationId', 'kind', 'state', 'doneReason', 'needsReply', 'needsCall', 'waitingSince', 'dueAt', 'priority',
  'ownerStaffId', 'ownerSince', 'ownerReason', 'ownerConflict', 'lastHandledByStaffId', 'missedRings', 'callTries', 'answeredOnWhatsAppAt',
  'lastInboundAt', 'lastOutboundAt', 'lastEventAt', 'lastEventKind',
];

/** True when the stored row already says what we derived (so a repeat tick writes nothing). */
export function sameFields(row: Record<string, unknown>, f: InboxItemFields): boolean {
  return SAME_KEYS.every((k) => {
    const a = row[k];
    const b = f[k];
    if (a instanceof Date || b instanceof Date) return (a instanceof Date ? a.getTime() : null) === (b instanceof Date ? b.getTime() : null);
    return a === b;
  });
}
