import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { CeoMoneyService } from '../ceo-portal/ceo-money.service';
import { RECEIVED_STATUSES } from '../ceo-portal/ceo-common';
import { istDayStart, NOT_INTERESTED_REASONS } from '../contact-outcome/contact-outcomes';
import { decryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { leadBreakdown, type LeadBreakdown, type LeadKind, type LeadRow, type LeadSource } from './ceo-scoreboard.leads';

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
/** The longest range the scoreboard answers for (a year). */
const MAX_RANGE_DAYS = 366;
/** Lists sent to the database in pieces, so one query never carries thousands of values. */
const CHUNK = 2000;

const chunks = <T>(list: T[], size = CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/** The last 10 digits: one person however the number was written. */
export const leadKey = (phone: string | null | undefined): string | null => {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
};

/** 'YYYY-MM-DD' (an IST day) → its start instant; no value = the IST day of `now`. */
export function scoreboardDay(value: string | undefined, now: Date): Date {
  if (value === undefined || value === '') return istDayStart(now);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) throw new BadRequestException('date must be YYYY-MM-DD');
  const start = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - IST_OFFSET_MS);
  if (new Date(start.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10) !== value) throw new BadRequestException('date must be a real day, YYYY-MM-DD');
  return start;
}

/** The chosen IST days, first day to last day inclusive (23 Dec 2026: the scoreboard follows the page's date range). No `to` = one day. */
export function scoreboardRange(fromValue: string | undefined, toValue: string | undefined, now: Date): { from: Date; lastDay: Date; to: Date } {
  const from = scoreboardDay(fromValue, now);
  const lastDay = toValue === undefined || toValue === '' ? from : scoreboardDay(toValue, now);
  if (lastDay.getTime() < from.getTime()) throw new BadRequestException('to must not be before from');
  if (Math.round((lastDay.getTime() - from.getTime()) / DAY_MS) + 1 > MAX_RANGE_DAYS) throw new BadRequestException(`the range can be at most ${MAX_RANGE_DAYS} days`);
  return { from, lastDay, to: new Date(lastDay.getTime() + DAY_MS) }; // `to` is exclusive
}

const dayKeyOf = (start: Date) => new Date(start.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

export interface Scoreboard {
  /** The first day of the range (the one day, when one was asked for). */
  date: string;
  /** Additive (23 Dec 2026): the range the numbers are for, IST days, both included. */
  from: string;
  to: string;
  /** Owner, 21 Dec 2026: a lead is one distinct phone number that contacted us in the range (a call, a missed call or a chat counts once). */
  leads: number;
  /** Leads whose number had no contact with us before the range. */
  newLeads: number;
  /** Job seekers who paid the Rs 499 in the range. */
  closed: number;
  closedDefinition: 'job_seeker_paid_499';
  /** Everyone who contacted us in the range and did not pay. */
  couldNotClose: number;
  /** Of those, the latest outcome the agents recorded in the range, by reason (not_interested only); `noOutcome` has none recorded. */
  couldNotCloseReasons: { code: string; label: string; count: number }[];
  couldNotCloseNoReason: number;
  businessesOnboarded: number;
  /** A job seeker joined or an interview was held for the business in the range. */
  businessesStaffed: number;
  /** All money received in the range (GST included), integer paise. CEO only. */
  revenueTodayPaise: number;
  /** Additive (23 Dec 2026): the leads, touched and not touched, by age, by how they first reached us and by what they want. Counts of people only. */
  leadsDetail: LeadBreakdown;
  /** The same breakdown for the people who did not pay (the "Could not close" card). */
  couldNotCloseDetail: LeadBreakdown;
}

interface LeadAcc {
  firstAt: Date;
  source: LeadSource;
}
const SOURCE_RANK: Record<LeadSource, number> = { chat: 0, missed_call: 1, answered_call: 2 };

type SubjectRef = { type: LeadKind; id: string };
const asRef = (type: string | null | undefined, id: string | null | undefined): SubjectRef | null => (id && (type === 'job_seeker' || type === 'business') ? { type, id } : null);

@Injectable()
export class CeoScoreboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly money: CeoMoneyService,
  ) {}

  async scoreboard(dateValue: string | undefined, now: Date, toValue?: string): Promise<Scoreboard> {
    const { from, lastDay, to } = scoreboardRange(dateValue, toValue, now);
    const inDay = { gte: from, lt: to };

    // ---- who contacted us: chats, missed calls, answered inbound calls (one number once) ----
    // Each lead remembers when and how it FIRST reached us in the range.
    const leadInfo = new Map<string, LeadAcc>();
    const noteLead = (id: string | null, at: Date, source: LeadSource) => {
      if (!id) return;
      const cur = leadInfo.get(id);
      if (!cur || at.getTime() < cur.firstAt.getTime() || (at.getTime() === cur.firstAt.getTime() && SOURCE_RANK[source] < SOURCE_RANK[cur.source])) leadInfo.set(id, { firstAt: at, source });
    };
    const keyByConversation = new Map<string, string>();
    const keyByTask = new Map<string, string>();
    const keyByCall = new Map<string, string>();
    const explicit = new Map<string, SubjectRef>(); // a record the chat, missed call or call is already linked to

    const inbound = await this.prisma.whatsAppMessage.groupBy({ by: ['conversationId'], where: { direction: 'in', createdAt: inDay }, _min: { createdAt: true } });
    const chatFirst = new Map(inbound.map((m) => [m.conversationId, m._min.createdAt as Date]));
    for (const ids of chunks([...chatFirst.keys()])) {
      const convs = await this.prisma.whatsAppConversation.findMany({ where: { id: { in: ids } }, select: { id: true, phone: true, subjectType: true, subjectId: true } });
      for (const c of convs) {
        const k = leadKey(c.phone);
        if (!k) continue;
        keyByConversation.set(c.id, k);
        noteLead(k, chatFirst.get(c.id) as Date, 'chat');
        const ref = asRef(c.subjectType, c.subjectId);
        if (ref) explicit.set(k, ref);
      }
    }
    const tasks = await this.prisma.callbackTask.findMany({ where: { createdAt: inDay }, select: { id: true, phone: true, createdAt: true, jobSeekerId: true } });
    for (const t of tasks) {
      const k = leadKey(t.phone);
      if (!k) continue;
      keyByTask.set(t.id, k);
      noteLead(k, t.createdAt, 'missed_call');
      if (t.jobSeekerId && !explicit.has(k)) explicit.set(k, { type: 'job_seeker', id: t.jobSeekerId });
    }

    // Calls since the range began: answered inbound calls (leads, and a touch) and calls staff made (a touch).
    const calls = await this.prisma.callRecord.findMany({
      where: { createdAt: { gte: from }, OR: [{ direction: 'inbound', answered: true }, { direction: 'outbound', staffId: { not: null } }] },
      select: { id: true, direction: true, createdAt: true, subjectType: true, subjectId: true, dialledPhoneEncrypted: true, extraNumberId: true },
    });
    const callPhone = await this.callPhones(calls);
    const lastTouch = new Map<string, Date>();
    const touch = (key: string | null, at: Date | null) => {
      if (!key || !at) return;
      const cur = lastTouch.get(key);
      if (!cur || at.getTime() > cur.getTime()) lastTouch.set(key, at);
    };
    const unreadableCalls = new Set<string>();
    for (const c of calls) {
      const k = leadKey(callPhone.get(c.id));
      if (k) keyByCall.set(c.id, k);
      touch(k, c.createdAt); // staff made it, or staff answered it
      if (c.direction === 'inbound' && c.createdAt.getTime() < to.getTime()) {
        if (k) {
          noteLead(k, c.createdAt, 'answered_call');
          const ref = asRef(c.subjectType, c.subjectId);
          if (ref && !explicit.has(k)) explicit.set(k, ref);
        } else {
          // A call whose number we cannot read still happened: it counts once, as itself (and staff answered it).
          noteLead(`call:${c.id}`, c.createdAt, 'answered_call');
          unreadableCalls.add(`call:${c.id}`);
        }
      }
    }
    const leads = new Set(leadInfo.keys());

    // ---- touched: a staff WhatsApp message, a call made, a missed call called back, an outcome recorded (all since the range began, up to now) ----
    const staffSent = await this.prisma.whatsAppMessage.groupBy({
      by: ['conversationId'],
      where: { direction: 'out', sentByStaffId: { not: null }, status: { not: 'failed' }, createdAt: { gte: from } },
      _max: { createdAt: true },
    });
    const sentLast = new Map(staffSent.map((m) => [m.conversationId, m._max.createdAt as Date]));
    const convPhones = await this.conversationPhones([...sentLast.keys()]);
    for (const [id, at] of sentLast) touch(leadKey(convPhones.get(id)), at);
    for (const t of await this.prisma.callbackTask.findMany({ where: { firstAttemptAt: { gte: from } }, select: { phone: true, firstAttemptAt: true } })) touch(leadKey(t.phone), t.firstAttemptAt);

    // ---- new leads: no earlier chat or missed call from the number ----
    const keys = [...leads].filter((k) => !k.startsWith('call:'));
    const seenBefore = new Set<string>();
    for (const part of chunks(keys, 700)) {
      const values = part.flatMap((k) => mobileLookupValues(k));
      const [oldChats, oldTasks] = await Promise.all([
        this.prisma.whatsAppConversation.findMany({ where: { phone: { in: values }, openedAt: { lt: from } }, select: { phone: true } }),
        this.prisma.callbackTask.findMany({ where: { phone: { in: values }, createdAt: { lt: from } }, select: { phone: true } }),
      ]);
      for (const r of [...oldChats, ...oldTasks]) {
        const k = leadKey(r.phone);
        if (k) seenBefore.add(k);
      }
    }
    const newLeads = leads.size - keys.filter((k) => seenBefore.has(k)).length;

    // ---- closed: job seekers whose Rs 499 was received in the range ----
    const payments = await this.prisma.payment.findMany({
      where: {
        type: { in: ['activation', 'reactivation'] },
        status: { in: RECEIVED_STATUSES },
        jobSeekerId: { not: null },
        OR: [{ confirmedAt: inDay }, { confirmedAt: null, paidAt: inDay }],
      },
      select: { jobSeekerId: true, jobSeeker: { select: { phone: true } } },
    });
    const paidSeekers = new Set(payments.map((p) => p.jobSeekerId as string));
    const paidKeys = new Set(payments.map((p) => leadKey(p.jobSeeker?.phone)).filter((k): k is string => k !== null));
    const closed = paidSeekers.size;

    // ---- could not close: contacted us, did not pay ----
    const notPaid = [...leads].filter((k) => !paidKeys.has(k));
    const couldNotClose = notPaid.length;
    const notPaidSet = new Set(notPaid);
    // Outcomes recorded since the range began: the ones inside it give the reasons; every one is a touch (an agent handled the person).
    const outcomes = await this.prisma.contactOutcome.findMany({
      where: { createdAt: { gte: from } },
      orderBy: { createdAt: 'asc' },
      select: { conversationId: true, callbackTaskId: true, callRecordId: true, outcome: true, reasons: true, createdAt: true },
    });
    const latest = new Map<string, { outcome: string; reasons: string[] }>();
    for (const o of outcomes) {
      if (o.createdAt.getTime() >= to.getTime()) continue;
      const k = (o.conversationId && keyByConversation.get(o.conversationId)) || (o.callbackTaskId && keyByTask.get(o.callbackTaskId)) || (o.callRecordId && keyByCall.get(o.callRecordId)) || null;
      if (k && notPaidSet.has(k)) latest.set(k, { outcome: o.outcome, reasons: o.reasons });
    }
    await this.touchFromOutcomes(outcomes, keyByConversation, keyByTask, keyByCall, touch);
    const reasonCounts = new Map<string, number>();
    let withReason = 0;
    for (const v of latest.values()) {
      if (v.outcome !== 'not_interested') continue;
      withReason += 1;
      for (const r of v.reasons) reasonCounts.set(r, (reasonCounts.get(r) ?? 0) + 1);
    }
    const couldNotCloseReasons = NOT_INTERESTED_REASONS.map((r) => ({ code: r.code, label: r.label, count: reasonCounts.get(r.code) ?? 0 }))
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count);

    // ---- businesses ----
    const [vacancies, joined, interviews] = await Promise.all([
      this.prisma.vacancy.findMany({ where: { confirmedAt: inDay }, select: { businessId: true } }),
      this.prisma.placement.findMany({ where: { joinedDate: inDay, status: { not: 'cancelled' } }, select: { businessId: true } }),
      this.prisma.interview.findMany({ where: { status: 'completed', slotStartsAt: inDay }, select: { businessId: true } }),
    ]);
    const businessesOnboarded = new Set(vacancies.map((v) => v.businessId)).size;
    const businessesStaffed = new Set([...joined.map((p) => p.businessId), ...interviews.map((i) => i.businessId)]).size;

    // ---- money: the CEO money totals for the range ----
    const totals = await this.money.totals({ from, to: new Date(to.getTime() - 1) });

    // ---- the lead detail: touched or not, how long ago, how they first reached us, what they want ----
    const profiles = await this.leadProfiles(keys, explicit);
    const rowOf = (id: string): LeadRow => {
      const info = leadInfo.get(id) as LeadAcc;
      const last = lastTouch.get(id);
      const profile = profiles.get(id);
      return {
        firstAt: info.firstAt,
        source: info.source,
        touched: unreadableCalls.has(id) || (last !== undefined && last.getTime() >= info.firstAt.getTime()),
        kind: profile?.kind ?? null,
        trade: profile?.trade ?? null,
      };
    };
    const leadsDetail = leadBreakdown([...leads].map(rowOf), now);
    const couldNotCloseDetail = leadBreakdown(notPaid.map(rowOf), now);

    return {
      date: dayKeyOf(from),
      from: dayKeyOf(from),
      to: dayKeyOf(lastDay),
      leads: leads.size,
      newLeads,
      closed,
      closedDefinition: 'job_seeker_paid_499',
      couldNotClose,
      couldNotCloseReasons,
      couldNotCloseNoReason: Math.max(0, couldNotClose - withReason),
      businessesOnboarded,
      businessesStaffed,
      revenueTodayPaise: totals.receivedInclGstPaise,
      leadsDetail,
      couldNotCloseDetail,
    };
  }

  /** The phone behind each call, by call id: the sealed number dialled, else a saved extra number, else the record's own number. */
  private async callPhones(calls: { id: string; subjectType: string | null; subjectId: string | null; dialledPhoneEncrypted: string | null; extraNumberId: string | null }[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const open = calls.filter((c) => {
      if (!c.dialledPhoneEncrypted) return true;
      try {
        out.set(c.id, decryptDialledNumber(c.dialledPhoneEncrypted));
        return false;
      } catch {
        return true;
      }
    });
    const extraIds = [...new Set(open.map((c) => c.extraNumberId).filter((x): x is string => !!x))];
    const extras = new Map<string, string>();
    for (const ids of chunks(extraIds)) for (const e of await this.prisma.extraContactNumber.findMany({ where: { id: { in: ids } }, select: { id: true, phone: true } })) extras.set(e.id, e.phone);
    const subjects = await this.subjectPhones(open.filter((c) => !(c.extraNumberId && extras.has(c.extraNumberId))));
    for (const c of open) {
      const phone = (c.extraNumberId && extras.get(c.extraNumberId)) || (c.subjectId ? subjects.get(`${c.subjectType}:${c.subjectId}`) : undefined);
      if (phone) out.set(c.id, phone);
    }
    return out;
  }

  private async conversationPhones(ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const part of chunks(ids)) for (const c of await this.prisma.whatsAppConversation.findMany({ where: { id: { in: part } }, select: { id: true, phone: true } })) out.set(c.id, c.phone);
    return out;
  }

  /** Every outcome an agent recorded is a touch of that person, whatever day it was recorded on after the range began. */
  private async touchFromOutcomes(
    outcomes: { conversationId: string | null; callbackTaskId: string | null; callRecordId: string | null; createdAt: Date }[],
    keyByConversation: Map<string, string>,
    keyByTask: Map<string, string>,
    keyByCall: Map<string, string>,
    touch: (key: string | null, at: Date | null) => void,
  ): Promise<void> {
    const wantConv = [...new Set(outcomes.map((o) => o.conversationId).filter((x): x is string => !!x && !keyByConversation.has(x)))];
    const wantTask = [...new Set(outcomes.map((o) => o.callbackTaskId).filter((x): x is string => !!x && !keyByTask.has(x)))];
    const wantCall = [...new Set(outcomes.map((o) => o.callRecordId).filter((x): x is string => !!x && !keyByCall.has(x)))];
    const convPhones = await this.conversationPhones(wantConv);
    const taskPhones = new Map<string, string>();
    for (const part of chunks(wantTask)) for (const t of await this.prisma.callbackTask.findMany({ where: { id: { in: part } }, select: { id: true, phone: true } })) taskPhones.set(t.id, t.phone);
    const callPhones = new Map<string, string>();
    for (const part of chunks(wantCall)) {
      const rows = await this.prisma.callRecord.findMany({ where: { id: { in: part } }, select: { id: true, subjectType: true, subjectId: true, dialledPhoneEncrypted: true, extraNumberId: true } });
      for (const [id, phone] of await this.callPhones(rows)) callPhones.set(id, phone);
    }
    for (const o of outcomes) {
      const key =
        (o.conversationId && (keyByConversation.get(o.conversationId) ?? leadKey(convPhones.get(o.conversationId)))) ||
        (o.callbackTaskId && (keyByTask.get(o.callbackTaskId) ?? leadKey(taskPhones.get(o.callbackTaskId)))) ||
        (o.callRecordId && (keyByCall.get(o.callRecordId) ?? leadKey(callPhones.get(o.callRecordId)))) ||
        null;
      touch(key, o.createdAt);
    }
  }

  /**
   * Job seeker or business, and the trade wanted, for each lead number we can place (rules only, no guessing):
   * a record the chat, missed call or call is linked to, else the job seeker or business with that number, else a saved extra
   * number's record, else what the details bot learned (job or staff; a trade only when it is on our trade list).
   */
  private async leadProfiles(keys: string[], explicit: Map<string, SubjectRef>): Promise<Map<string, { kind: LeadKind | null; trade: string | null }>> {
    const out = new Map<string, { kind: LeadKind | null; trade: string | null }>();
    if (!keys.length) return out;
    const byPhone = {
      conv: new Map<string, { ref: SubjectRef | null; botKind: LeadKind | null; botWork: string | null }>(),
      seeker: new Map<string, string>(),
      business: new Map<string, string>(),
      extra: new Map<string, SubjectRef>(),
    };
    for (const part of chunks(keys, 700)) {
      const values = part.flatMap((k) => mobileLookupValues(k));
      const [convs, seekers, businesses, extras] = await Promise.all([
        this.prisma.whatsAppConversation.findMany({ where: { phone: { in: values } }, select: { phone: true, subjectType: true, subjectId: true, botAnswers: true } }),
        this.prisma.jobSeeker.findMany({ where: { phone: { in: values } }, select: { id: true, phone: true } }),
        this.prisma.business.findMany({ where: { phone: { in: values } }, select: { id: true, phone: true } }),
        this.prisma.extraContactNumber.findMany({ where: { phone: { in: values } }, select: { phone: true, subjectType: true, subjectId: true } }),
      ]);
      for (const c of convs) {
        const k = leadKey(c.phone);
        if (!k) continue;
        const bot = (c.botAnswers ?? {}) as { kind?: string; work?: string };
        byPhone.conv.set(k, { ref: asRef(c.subjectType, c.subjectId), botKind: bot.kind === 'job' ? 'job_seeker' : bot.kind === 'staff' ? 'business' : null, botWork: typeof bot.work === 'string' ? bot.work : null });
      }
      for (const s of seekers) byPhone.seeker.set(leadKey(s.phone) as string, s.id);
      for (const b of businesses) byPhone.business.set(leadKey(b.phone) as string, b.id);
      for (const e of extras) {
        const ref = asRef(e.subjectType, e.subjectId);
        const k = leadKey(e.phone);
        if (ref && k) byPhone.extra.set(k, ref);
      }
    }

    const refOf = new Map<string, SubjectRef | null>();
    for (const k of keys) {
      const conv = byPhone.conv.get(k);
      const seekerId = byPhone.seeker.get(k);
      const businessId = byPhone.business.get(k);
      refOf.set(k, explicit.get(k) ?? conv?.ref ?? (seekerId ? { type: 'job_seeker', id: seekerId } : null) ?? (businessId ? { type: 'business', id: businessId } : null) ?? byPhone.extra.get(k) ?? null);
    }
    const seekerIds = [...new Set([...refOf.values()].filter((r): r is SubjectRef => r?.type === 'job_seeker').map((r) => r.id))];
    const businessIds = [...new Set([...refOf.values()].filter((r): r is SubjectRef => r?.type === 'business').map((r) => r.id))];
    const seekerTrade = new Map<string, { trade: string; primary: boolean; at: number }>();
    for (const part of chunks(seekerIds)) {
      for (const t of await this.prisma.jobSeekerTrade.findMany({ where: { jobSeekerId: { in: part } }, select: { jobSeekerId: true, trade: true, isPrimary: true, createdAt: true } })) {
        const cur = seekerTrade.get(t.jobSeekerId);
        const better = !cur || (t.isPrimary && !cur.primary) || (t.isPrimary === cur.primary && t.createdAt.getTime() < cur.at);
        if (better) seekerTrade.set(t.jobSeekerId, { trade: t.trade, primary: t.isPrimary, at: t.createdAt.getTime() });
      }
    }
    const businessTrade = new Map<string, string>();
    for (const part of chunks(businessIds)) {
      for (const v of await this.prisma.vacancy.findMany({ where: { businessId: { in: part } }, orderBy: { createdAt: 'desc' }, select: { businessId: true, tradeSkill: true } })) {
        if (!businessTrade.has(v.businessId) && v.tradeSkill) businessTrade.set(v.businessId, v.tradeSkill);
      }
    }
    const listed = new Map((await this.prisma.trade.findMany({ where: { active: true }, select: { name: true } })).map((t) => [t.name.trim().toLowerCase(), t.name]));

    for (const k of keys) {
      const ref = refOf.get(k) ?? null;
      const conv = byPhone.conv.get(k);
      const fromRecord = ref?.type === 'job_seeker' ? seekerTrade.get(ref.id)?.trade : ref?.type === 'business' ? businessTrade.get(ref.id) : undefined;
      const fromBot = conv?.botWork ? listed.get(conv.botWork.trim().toLowerCase()) : undefined;
      out.set(k, { kind: ref?.type ?? conv?.botKind ?? null, trade: fromRecord ?? fromBot ?? null });
    }
    return out;
  }

  private async subjectPhones(calls: { subjectType: string | null; subjectId: string | null }[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const ids = (type: string) => [...new Set(calls.filter((c) => c.subjectType === type && c.subjectId).map((c) => c.subjectId as string))];
    for (const part of chunks(ids('job_seeker'))) for (const s of await this.prisma.jobSeeker.findMany({ where: { id: { in: part } }, select: { id: true, phone: true } })) if (s.phone) out.set(`job_seeker:${s.id}`, s.phone);
    for (const part of chunks(ids('business'))) for (const b of await this.prisma.business.findMany({ where: { id: { in: part } }, select: { id: true, phone: true } })) if (b.phone) out.set(`business:${b.id}`, b.phone);
    return out;
  }
}
