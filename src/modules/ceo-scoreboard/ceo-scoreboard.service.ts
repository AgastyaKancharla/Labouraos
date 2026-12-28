import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { notBannedCaller, notBannedChat } from '../../common/banned/banned-callers';
import { ONLY_BANNED_SEEKER } from '../../common/banned/not-banned';
import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { CeoMoneyService } from '../ceo-portal/ceo-money.service';
import { RECEIVED_STATUSES } from '../ceo-portal/ceo-common';
import { BUSINESS_PAID_TYPES } from '../ceo-portal/ceo-businesses.service';
import { ACCEPTED_INTERVIEW_STATUSES } from '../ceo-portal/job-seeker-funnel';
import { notCalledBackWhere } from '../telephony/missed-call-days';
import { istDayStart, NOT_INTERESTED_REASONS } from '../contact-outcome/contact-outcomes';
import { decryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { leadBreakdown, type LeadBreakdown, type LeadKind, type LeadRow, type LeadSource } from './ceo-scoreboard.leads';
import { chatCameFromAd, contactSplit, earliestReach, isAnswered, leadsBox, TOLD_BLANK, TOLD_NO_RECORD, type ContactPerson, type ContactSplit, type FirstReach, type LeadsBox } from './contact-split';
import { needsUsNow, type NeedPerson, type NeedsUsNow } from './needs-us-now';
import { callSplitWhere } from '../ceo-portal/call-split';
import { filterBusinesses, filterSeekers, section1, type BusinessLine, type Section1, type Section1Box, type Section1Row, type SeekerLine } from './section1';
import { businessRows, openVacancyRows, seekerRows } from './section1-read';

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
  /** Additive (27 Dec 2026, B09): the same people split by WhatsApp / call / both, new or came before, answered or waiting, and how they first reached us. Counts of people only. */
  contactSplit: ContactSplit;
  /** Additive (27 Dec 2026): the Leads tile. WhatsApp, calls, both, answered or not, and the funnel to Joined. Counts of people only. */
  leadsBox: LeadsBox;
  /** Additive (27 Dec 2026): the people waiting on us right now, ALL days (not only the chosen range). Counts of people only. */
  needsUsNow: NeedsUsNow;
  /** Additive (27 Dec 2026, section 1): the Job seekers and Businesses tiles. Counts only. */
  section1: Section1;
}

/** What the software knows about the saved record behind a number (a job seeker or a business). */
interface LeadRecord {
  type: LeadKind;
  id: string;
  code: string;
  name: string;
  heardFrom: string | null;
  createdAt: Date;
  /** A job seeker saved with a referral partner named. */
  referred: boolean;
}
interface LeadProfile {
  kind: LeadKind | null;
  trade: string | null;
  record: LeadRecord | null;
  chatName: string | null;
}

interface LeadAcc {
  firstAt: Date;
  source: LeadSource;
}
const SOURCE_RANK: Record<LeadSource, number> = { chat: 0, missed_call: 1, answered_call: 2 };
/** When nothing earlier is known, the way they came in the chosen days is how they first reached us (a chat with no ad saved). */
const FALLBACK_REACH: Record<LeadSource, FirstReach> = { chat: 'whatsapp', missed_call: 'missed_call', answered_call: 'picked_up_call' };

type SubjectRef = { type: LeadKind; id: string };
const asRef = (type: string | null | undefined, id: string | null | undefined): SubjectRef | null => (id && (type === 'job_seeker' || type === 'business') ? { type, id } : null);

@Injectable()
export class CeoScoreboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly money: CeoMoneyService,
  ) {}

  async scoreboard(dateValue: string | undefined, now: Date, toValue?: string): Promise<Scoreboard> {
    const { board } = await this.compute(dateValue, now, toValue);
    const range = scoreboardRange(dateValue, toValue, now);
    const [seekers, businesses, open] = await Promise.all([seekerRows(this.prisma, range), businessRows(this.prisma, range), openVacancyRows(this.prisma)]);
    return { ...board, section1: section1(seekers, businesses, open) };
  }

  /**
   * The list behind a number of section 1 that is not a list of leads: job seekers, businesses, open vacancies, calls we made and
   * the times people rang us. Each uses the same rows or the same `where` as the number.
   */
  async section1List(box: Section1Box, line: string | undefined, dateValue: string | undefined, now: Date, toValue?: string): Promise<{ from: string; to: string; rows: Section1Row[] }> {
    const range = scoreboardRange(dateValue, toValue, now);
    const out = (rows: Section1Row[]) => ({ from: dayKeyOf(range.from), to: dayKeyOf(range.lastDay), rows });
    const person = <T extends { id: string; code: string; name: string | null; phone: string | null; at: Date }>(type: LeadKind, what: (r: T) => string) => (r: T): Section1Row => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      at: r.at.toISOString(),
      what: what(r),
      record: { type, id: r.id, code: r.code },
    });
    if (box === 'job_seekers') return out(filterSeekers(await seekerRows(this.prisma, range), line as SeekerLine | undefined).map(person('job_seeker', (r) => r.state)));
    if (box === 'businesses') return out(filterBusinesses(await businessRows(this.prisma, range), line as BusinessLine | undefined).map(person('business', (r) => (r.paid ? 'paid' : 'not_paid'))));
    if (box === 'open_vacancies') {
      return out(
        (await openVacancyRows(this.prisma)).map((v) => ({
          id: v.id,
          name: v.business.name,
          phone: v.business.phone,
          at: v.createdAt.toISOString(),
          what: `${v.tradeSkill} × ${v.headcount}`,
          record: { type: 'business' as const, id: v.business.id, code: v.business.code },
        })),
      );
    }
    // The same days as the Command Center's call numbers: both ends included.
    const inclusive = { from: range.from, to: new Date(range.to.getTime() - 1) };
    const calls = await this.prisma.callRecord.findMany({
      where: { ...callSplitWhere(inclusive), direction: box === 'rings' ? 'inbound' : { not: 'inbound' }, ...(box === 'rings' ? { answered: true } : {}) },
      orderBy: { createdAt: 'asc' },
      select: { id: true, createdAt: true, answered: true, subjectType: true, subjectId: true, dialledPhoneEncrypted: true, extraNumberId: true },
    });
    const wanted = calls.filter((c) => box === 'rings' || line === undefined || (line === 'picked_up') === Boolean(c.answered));
    const phones = await this.callPhones(wanted);
    const rows: Section1Row[] = wanted.map((c) => ({ id: c.id, name: null, phone: phones.get(c.id) ?? null, at: c.createdAt.toISOString(), what: c.answered ? 'picked_up' : 'not_picked_up', record: null }));
    if (box === 'rings') {
      // The missed rings: every missed call of these days that the "missed" count counts.
      const tasks = await this.prisma.callbackTask.findMany({
        where: { AND: [{ createdAt: { gte: inclusive.from, lte: inclusive.to } }, await notBannedCaller(this.prisma)] },
        select: { id: true, phone: true, createdAt: true },
      });
      rows.push(...tasks.map((t) => ({ id: t.id, name: null, phone: t.phone, at: t.createdAt.toISOString(), what: 'missed', record: null })));
      rows.sort((a, b) => a.at.localeCompare(b.at));
    }
    const keys = [...new Set(rows.map((r) => leadKey(r.phone)).filter((k): k is string => k !== null))];
    const profiles = await this.leadProfiles(keys, new Map());
    return out(
      rows.map((r) => {
        const profile = profiles.get(leadKey(r.phone) ?? '');
        const record = profile?.record ?? null;
        return { ...r, name: record?.name ?? profile?.chatName ?? null, record: record ? { type: record.type, id: record.id, code: record.code } : null };
      }),
    );
  }

  /**
   * The people who contacted us in the chosen days, one row each (B09). The Home number, the split, the Reports tables and the
   * list a number opens all come from this one answer, so they cannot disagree.
   */
  async contactPeople(dateValue: string | undefined, now: Date, toValue?: string): Promise<{ from: string; to: string; people: ContactPerson[]; needs: NeedPerson[] }> {
    const { board, people, needs } = await this.compute(dateValue, now, toValue);
    return { from: board.from, to: board.to, people, needs };
  }

  /** Who waits on us right now, all days: a chat waiting for a person's reply, or a missed call not called back (banned people left out, as in the Chats and Missed calls lists). */
  private async waitingNow(now: Date): Promise<{ chats: Map<string, { since: Date; name: string | null; ref: SubjectRef | null }>; missed: Map<string, Date> }> {
    const chats = new Map<string, { since: Date; name: string | null; ref: SubjectRef | null }>();
    const convs = await this.prisma.whatsAppConversation.findMany({
      where: { AND: [{ status: 'open', waitingSince: { not: null } }, await notBannedChat(this.prisma)] },
      select: { phone: true, waitingSince: true, profileName: true, subjectType: true, subjectId: true },
    });
    for (const c of convs) {
      const k = leadKey(c.phone);
      if (!k || !c.waitingSince) continue;
      const cur = chats.get(k);
      if (!cur || c.waitingSince.getTime() < cur.since.getTime()) chats.set(k, { since: c.waitingSince, name: c.profileName, ref: asRef(c.subjectType, c.subjectId) });
    }
    const missed = new Map<string, Date>();
    const groups = await this.prisma.callbackTask.groupBy({
      by: ['phone'],
      where: { AND: [notCalledBackWhere(now).allDays, await notBannedCaller(this.prisma)] },
      _min: { createdAt: true },
    });
    for (const g of groups) {
      const k = leadKey(g.phone);
      const at = g._min.createdAt;
      if (!k || !at) continue;
      const cur = missed.get(k);
      if (!cur || at.getTime() < cur.getTime()) missed.set(k, at);
    }
    return { chats, missed };
  }

  private async compute(dateValue: string | undefined, now: Date, toValue?: string): Promise<{ board: Omit<Scoreboard, 'section1'>; people: ContactPerson[]; needs: NeedPerson[] }> {
    const { from, lastDay, to } = scoreboardRange(dateValue, toValue, now);
    const inDay = { gte: from, lt: to };

    // ---- who contacted us: chats, missed calls, answered inbound calls (one number once) ----
    // Each lead remembers when and how it FIRST reached us in the range.
    const leadInfo = new Map<string, LeadAcc>();
    // Which of the three ways each lead reached us in the range (B09): wrote, rang and was missed, rang and was picked up.
    const channels = new Map<string, { chat: boolean; missed: boolean; picked: boolean }>();
    const noteLead = (id: string | null, at: Date, source: LeadSource) => {
      if (!id) return;
      const ch = channels.get(id) ?? { chat: false, missed: false, picked: false };
      if (source === 'chat') ch.chat = true;
      else if (source === 'missed_call') ch.missed = true;
      else ch.picked = true;
      channels.set(id, ch);
      const cur = leadInfo.get(id);
      if (!cur || at.getTime() < cur.firstAt.getTime() || (at.getTime() === cur.firstAt.getTime() && SOURCE_RANK[source] < SOURCE_RANK[cur.source])) leadInfo.set(id, { firstAt: at, source });
    };
    const keyByConversation = new Map<string, string>();
    const keyByTask = new Map<string, string>();
    const keyByCall = new Map<string, string>();
    const explicit = new Map<string, SubjectRef>(); // a record the chat, missed call or call is already linked to

    // 27 Dec 2026: one rule for every number on Home: a banned person's chats and missed calls are left out (as in the Chats and Missed calls lists).
    const hiddenChats = await notBannedChat(this.prisma);
    const bannedCaller = await notBannedCaller(this.prisma);
    // A banned person's answered call is left out too (the same people the two filters above drop, found by number).
    const bannedKeys = new Set<string>();
    for (const b of await this.prisma.jobSeeker.findMany({ where: { ...ONLY_BANNED_SEEKER, anonymisedAt: null }, select: { phone: true, whatsappPhone: true } })) {
      for (const n of [b.phone, b.whatsappPhone]) {
        const k = leadKey(n);
        if (k) bannedKeys.add(k);
      }
    }
    const waiting = await this.waitingNow(now);
    const inbound = await this.prisma.whatsAppMessage.groupBy({ by: ['conversationId'], where: { direction: 'in', createdAt: inDay }, _min: { createdAt: true } });
    const chatFirst = new Map(inbound.map((m) => [m.conversationId, m._min.createdAt as Date]));
    for (const ids of chunks([...chatFirst.keys()])) {
      const convs = await this.prisma.whatsAppConversation.findMany({ where: { AND: [{ id: { in: ids } }, hiddenChats] }, select: { id: true, phone: true, subjectType: true, subjectId: true } });
      for (const c of convs) {
        const k = leadKey(c.phone);
        if (!k) continue;
        keyByConversation.set(c.id, k);
        noteLead(k, chatFirst.get(c.id) as Date, 'chat');
        const ref = asRef(c.subjectType, c.subjectId);
        if (ref) explicit.set(k, ref);
      }
    }
    const tasks = await this.prisma.callbackTask.findMany({ where: { AND: [{ createdAt: inDay }, bannedCaller] }, select: { id: true, phone: true, createdAt: true, jobSeekerId: true } });
    for (const t of tasks) {
      const k = leadKey(t.phone);
      if (!k) continue;
      keyByTask.set(t.id, k);
      noteLead(k, t.createdAt, 'missed_call');
      if (t.jobSeekerId && !explicit.has(k)) explicit.set(k, { type: 'job_seeker', id: t.jobSeekerId });
    }

    // Calls since the range began: answered inbound calls (leads) and calls staff made (they only map an agent's recorded outcome back to the person).
    const calls = await this.prisma.callRecord.findMany({
      where: { createdAt: { gte: from }, OR: [{ direction: 'inbound', answered: true }, { direction: 'outbound', staffId: { not: null } }] },
      select: { id: true, direction: true, createdAt: true, subjectType: true, subjectId: true, dialledPhoneEncrypted: true, extraNumberId: true },
    });
    const callPhone = await this.callPhones(calls);
    for (const c of calls) {
      const k = leadKey(callPhone.get(c.id));
      if (k) keyByCall.set(c.id, k);
      if (c.direction === 'inbound' && c.createdAt.getTime() < to.getTime()) {
        if (k && bannedKeys.has(k)) continue;
        if (k) {
          noteLead(k, c.createdAt, 'answered_call');
          const ref = asRef(c.subjectType, c.subjectId);
          if (ref && !explicit.has(k)) explicit.set(k, ref);
        } else {
          // A call whose number we cannot read still happened: it counts once, as itself (staff picked it up).
          noteLead(`call:${c.id}`, c.createdAt, 'answered_call');
        }
      }
    }
    const leads = new Set(leadInfo.keys());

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
    // 27 Dec 2026 (Leads tile): a business payment received in the range also counts as "paid" for the funnel (counts of people only; "closed" and "not paid yet" stay job seekers).
    const businessPayments = await this.prisma.payment.findMany({
      where: {
        type: { in: BUSINESS_PAID_TYPES },
        status: { in: RECEIVED_STATUSES },
        amount: { gt: 0 },
        businessId: { not: null },
        OR: [{ confirmedAt: inDay }, { confirmedAt: null, paidAt: inDay }],
      },
      select: { businessId: true, business: { select: { phone: true } } },
    });
    const paidBusinessIds = new Set(businessPayments.map((p) => p.businessId as string));
    const paidBusinessKeys = new Set(businessPayments.map((p) => leadKey(p.business?.phone)).filter((k): k is string => k !== null));

    // ---- could not close: contacted us, did not pay ----
    const notPaid = [...leads].filter((k) => !paidKeys.has(k));
    const couldNotClose = notPaid.length;
    const notPaidSet = new Set(notPaid);
    // Outcomes recorded since the range began: the ones inside it give the reasons.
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
    // One reading of the record behind every number: the leads and, for the "Needs us now" list, everyone waiting on us.
    const needKeys = [...new Set([...waiting.chats.keys(), ...waiting.missed.keys()])];
    const everyProfile = await this.leadProfiles([...new Set([...keys, ...needKeys])], explicit);
    const profiles = new Map([...everyProfile].filter(([k]) => leads.has(k)));
    const marksOf = (id: string) => {
      const ch = channels.get(id) ?? { chat: false, missed: false, picked: false };
      return { ...ch, chatWaiting: waiting.chats.has(id), missedOpen: waiting.missed.has(id) };
    };
    const rowOf = (id: string): LeadRow => {
      const info = leadInfo.get(id) as LeadAcc;
      const profile = profiles.get(id);
      return {
        firstAt: info.firstAt,
        source: info.source,
        // Strict (27 Dec 2026): answered = nobody of ours owes this person a reply or a call back right now.
        touched: isAnswered(marksOf(id)),
        kind: profile?.kind ?? null,
        trade: profile?.trade ?? null,
      };
    };
    const leadsDetail = leadBreakdown([...leads].map(rowOf), now);
    const couldNotCloseDetail = leadBreakdown(notPaid.map(rowOf), now);

    // ---- the split (B09): one row per person, then every count is a filter over these rows ----
    const reaches = await this.firstReaches(keys, profiles, to);
    const steps = await this.journeySteps([...profiles.values()].map((p) => p.record).filter((r): r is LeadRecord => r !== null));
    const people: ContactPerson[] = [...leads]
      .map((id): ContactPerson => {
        const row = rowOf(id);
        const marks = marksOf(id);
        const profile = profiles.get(id);
        const record = profile?.record ?? null;
        const unreadable = id.startsWith('call:');
        return {
          id,
          phone: unreadable ? null : `+91${id}`,
          name: record?.name ?? profile?.chatName ?? null,
          firstAt: row.firstAt,
          chat: marks.chat,
          missed: marks.missed,
          picked: marks.picked,
          chatWaiting: marks.chatWaiting,
          missedOpen: marks.missedOpen,
          isNew: unreadable || !seenBefore.has(id),
          firstReach: unreadable ? 'picked_up_call' : (reaches.get(id) ?? FALLBACK_REACH[row.source]),
          kind: row.kind,
          record: record ? { type: record.type, id: record.id, code: record.code } : null,
          told: record ? (record.heardFrom?.trim() ? record.heardFrom : TOLD_BLANK) : TOLD_NO_RECORD,
          meeting: record !== null && steps.meeting.has(`${record.type}:${record.id}`),
          selected: record !== null && steps.selected.has(`${record.type}:${record.id}`),
          joined: record !== null && steps.joined.has(`${record.type}:${record.id}`),
          paid: paidKeys.has(id) || paidBusinessKeys.has(id) || (record?.type === 'business' && paidBusinessIds.has(record.id)),
        };
      })
      .sort((a, b) => a.firstAt.getTime() - b.firstAt.getTime() || a.id.localeCompare(b.id));

    // ---- Needs us now (27 Dec 2026): everyone waiting on us, all days, one person once ----
    const needs: NeedPerson[] = needKeys.map((id): NeedPerson => {
      const chat = waiting.chats.get(id);
      const missedSince = waiting.missed.get(id);
      const profile = everyProfile.get(id);
      const record = profile?.record ?? null;
      const since = [chat?.since, missedSince].filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
      return {
        id,
        phone: `+91${id}`,
        name: record?.name ?? profile?.chatName ?? chat?.name ?? null,
        since,
        chat: !!chat,
        missed: !!missedSince,
        kind: profile?.kind ?? null,
        record: record ? { type: record.type, id: record.id, code: record.code } : null,
      };
    });

    const board: Omit<Scoreboard, 'section1'> = {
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
      contactSplit: contactSplit(people),
      leadsBox: leadsBox(people),
      needsUsNow: needsUsNow(needs),
    };
    return { board, people, needs };
  }

  /**
   * How each person FIRST reached us, ever, measured from what the software saved. The earliest of: their first WhatsApp message
   * (a Meta ad click when one was saved on that chat with it), their first missed call, the first call we picked up, the moment
   * their customer app account was made, the first field visit to their shop, the moment a job seeker was saved with a referral
   * partner named. A person we know nothing earlier about is not in the map (the caller falls back to the way they came in the days).
   */
  private async firstReaches(keys: string[], profiles: Map<string, LeadProfile>, to: Date): Promise<Map<string, FirstReach>> {
    const events = new Map<string, { at: Date; reach: FirstReach }[]>();
    const add = (key: string | null, at: Date | null | undefined, reach: FirstReach) => {
      if (!key || !at) return;
      const list = events.get(key) ?? [];
      list.push({ at, reach });
      events.set(key, list);
    };
    const wanted = new Set(keys);

    for (const part of chunks(keys, 700)) {
      const values = part.flatMap((k) => mobileLookupValues(k));
      const [convs, tasks, accounts] = await Promise.all([
        this.prisma.whatsAppConversation.findMany({ where: { phone: { in: values } }, select: { id: true, phone: true, adSourceId: true, adAt: true } }),
        this.prisma.callbackTask.groupBy({ by: ['phone'], where: { phone: { in: values } }, _min: { createdAt: true } }),
        this.prisma.customerAccount.findMany({ where: { phone: { in: values } }, select: { phone: true, createdAt: true } }),
      ]);
      const firstIn = new Map<string, Date>();
      for (const ids of chunks(convs.map((c) => c.id))) {
        const rows = await this.prisma.whatsAppMessage.groupBy({ by: ['conversationId'], where: { conversationId: { in: ids }, direction: 'in' }, _min: { createdAt: true } });
        for (const r of rows) if (r._min.createdAt) firstIn.set(r.conversationId, r._min.createdAt);
      }
      for (const c of convs) {
        const first = firstIn.get(c.id);
        if (first) add(leadKey(c.phone), first, chatCameFromAd(c, first) ? 'meta_ad' : 'whatsapp');
      }
      for (const t of tasks) add(leadKey(t.phone), t._min.createdAt, 'missed_call');
      for (const a of accounts) add(leadKey(a.phone), a.createdAt, 'customer_app');
    }

    // Every call we picked up, from the start: few, and the number is sealed so it is read here.
    const picked = await this.prisma.callRecord.findMany({
      where: { direction: 'inbound', answered: true, createdAt: { lt: to } },
      select: { id: true, createdAt: true, subjectType: true, subjectId: true, dialledPhoneEncrypted: true, extraNumberId: true },
    });
    const pickedPhone = await this.callPhones(picked);
    for (const c of picked) {
      const k = leadKey(pickedPhone.get(c.id));
      if (k && wanted.has(k)) add(k, c.createdAt, 'picked_up_call');
    }

    // The saved record: made through a referral partner, or a shop a field agent visited.
    const businessKeys = new Map<string, string[]>();
    for (const [k, profile] of profiles) {
      const r = profile.record;
      if (!r) continue;
      if (r.type === 'job_seeker' && r.referred) add(k, r.createdAt, 'referral_link');
      if (r.type === 'business') businessKeys.set(r.id, [...(businessKeys.get(r.id) ?? []), k]);
    }
    for (const ids of chunks([...businessKeys.keys()])) {
      const visits = await this.prisma.businessVisit.groupBy({ by: ['businessId'], where: { businessId: { in: ids } }, _min: { createdAt: true } });
      for (const v of visits) for (const k of businessKeys.get(v.businessId ?? '') ?? []) add(k, v._min.createdAt, 'field_visit');
    }

    const out = new Map<string, FirstReach>();
    for (const [k, list] of events) {
      const reach = earliestReach(list);
      if (reach) out.set(k, reach);
    }
    return out;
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

  /**
   * How far each saved record has got (27 Dec 2026, Leads funnel), read from what the software saved: a meeting = an interview a
   * job seeker accepted (confirmed, completed, no show or no result); selected = the business's result "selected"; joined = a
   * placement with a joining date that is not cancelled. Keys are `<type>:<record id>`.
   */
  private async journeySteps(records: LeadRecord[]): Promise<{ meeting: Set<string>; selected: Set<string>; joined: Set<string> }> {
    const meeting = new Set<string>();
    const selected = new Set<string>();
    const joined = new Set<string>();
    const ids = (type: LeadKind) => [...new Set(records.filter((r) => r.type === type).map((r) => r.id))];
    for (const part of chunks(ids('job_seeker'))) {
      const [interviews, placements] = await Promise.all([
        this.prisma.interview.findMany({ where: { jobSeekerId: { in: part }, status: { in: ACCEPTED_INTERVIEW_STATUSES } }, select: { jobSeekerId: true, result: true } }),
        this.prisma.placement.findMany({ where: { jobSeekerId: { in: part }, joinedDate: { not: null }, status: { not: 'cancelled' } }, select: { jobSeekerId: true } }),
      ]);
      for (const i of interviews) {
        meeting.add(`job_seeker:${i.jobSeekerId}`);
        if (i.result === 'selected') selected.add(`job_seeker:${i.jobSeekerId}`);
      }
      for (const pl of placements) joined.add(`job_seeker:${pl.jobSeekerId}`);
    }
    for (const part of chunks(ids('business'))) {
      const [interviews, placements] = await Promise.all([
        this.prisma.interview.findMany({ where: { businessId: { in: part }, status: { in: ACCEPTED_INTERVIEW_STATUSES } }, select: { businessId: true, result: true } }),
        this.prisma.placement.findMany({ where: { businessId: { in: part }, joinedDate: { not: null }, status: { not: 'cancelled' } }, select: { businessId: true } }),
      ]);
      for (const i of interviews) {
        meeting.add(`business:${i.businessId}`);
        if (i.result === 'selected') selected.add(`business:${i.businessId}`);
      }
      for (const pl of placements) joined.add(`business:${pl.businessId}`);
    }
    return { meeting, selected, joined };
  }

  /**
   * Job seeker or business, and the trade wanted, for each lead number we can place (rules only, no guessing):
   * a record the chat, missed call or call is linked to, else the job seeker or business with that number, else a saved extra
   * number's record, else what the details bot learned (job or staff; a trade only when it is on our trade list).
   */
  private async leadProfiles(keys: string[], explicit: Map<string, SubjectRef>): Promise<Map<string, LeadProfile>> {
    const out = new Map<string, LeadProfile>();
    if (!keys.length) return out;
    const byPhone = {
      conv: new Map<string, { ref: SubjectRef | null; botKind: LeadKind | null; botWork: string | null; name: string | null }>(),
      seeker: new Map<string, string>(),
      business: new Map<string, string>(),
      extra: new Map<string, SubjectRef>(),
    };
    for (const part of chunks(keys, 700)) {
      const values = part.flatMap((k) => mobileLookupValues(k));
      const [convs, seekers, businesses, extras] = await Promise.all([
        this.prisma.whatsAppConversation.findMany({ where: { phone: { in: values } }, select: { phone: true, subjectType: true, subjectId: true, botAnswers: true, profileName: true } }),
        this.prisma.jobSeeker.findMany({ where: { phone: { in: values } }, select: { id: true, phone: true } }),
        this.prisma.business.findMany({ where: { phone: { in: values } }, select: { id: true, phone: true } }),
        this.prisma.extraContactNumber.findMany({ where: { phone: { in: values } }, select: { phone: true, subjectType: true, subjectId: true } }),
      ]);
      for (const c of convs) {
        const k = leadKey(c.phone);
        if (!k) continue;
        const bot = (c.botAnswers ?? {}) as { kind?: string; work?: string };
        byPhone.conv.set(k, { ref: asRef(c.subjectType, c.subjectId), botKind: bot.kind === 'job' ? 'job_seeker' : bot.kind === 'staff' ? 'business' : null, botWork: typeof bot.work === 'string' ? bot.work : null, name: c.profileName });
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
    const records = new Map<string, LeadRecord>();
    for (const part of chunks(seekerIds)) {
      for (const r of await this.prisma.jobSeeker.findMany({ where: { id: { in: part } }, select: { id: true, code: true, name: true, heardFrom: true, createdAt: true, referredById: true } })) {
        records.set(`job_seeker:${r.id}`, { type: 'job_seeker', id: r.id, code: r.code, name: r.name, heardFrom: r.heardFrom, createdAt: r.createdAt, referred: r.referredById !== null });
      }
    }
    for (const part of chunks(businessIds)) {
      for (const r of await this.prisma.business.findMany({ where: { id: { in: part } }, select: { id: true, code: true, name: true, heardFrom: true, createdAt: true } })) {
        records.set(`business:${r.id}`, { type: 'business', id: r.id, code: r.code, name: r.name, heardFrom: r.heardFrom, createdAt: r.createdAt, referred: false });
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
      out.set(k, { kind: ref?.type ?? conv?.botKind ?? null, trade: fromRecord ?? fromBot ?? null, record: ref ? (records.get(`${ref.type}:${ref.id}`) ?? null) : null, chatName: conv?.name ?? null });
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
