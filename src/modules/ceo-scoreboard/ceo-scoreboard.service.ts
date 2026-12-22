import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { CeoMoneyService } from '../ceo-portal/ceo-money.service';
import { RECEIVED_STATUSES } from '../ceo-portal/ceo-common';
import { istDayStart, NOT_INTERESTED_REASONS } from '../contact-outcome/contact-outcomes';
import { decryptDialledNumber } from '../whatsapp-inbox/dialled-number';

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;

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

export interface Scoreboard {
  date: string;
  /** Owner, 21 Dec 2026: a lead is one distinct phone number that contacted us that day (a call, a missed call or a chat counts once). */
  leads: number;
  /** Leads whose number had no contact with us before that day. */
  newLeads: number;
  /** Job seekers who paid the Rs 499 that day. */
  closed: number;
  closedDefinition: 'job_seeker_paid_499';
  /** Everyone who contacted us that day and did not pay. */
  couldNotClose: number;
  /** Of those, the latest outcome the agents recorded that day, by reason (not_interested only); `noOutcome` has none recorded. */
  couldNotCloseReasons: { code: string; label: string; count: number }[];
  couldNotCloseNoReason: number;
  businessesOnboarded: number;
  /** A job seeker joined or an interview was held for the business that day. */
  businessesStaffed: number;
  /** All money received that day (GST included), integer paise. CEO only. */
  revenueTodayPaise: number;
}

@Injectable()
export class CeoScoreboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly money: CeoMoneyService,
  ) {}

  async scoreboard(dateValue: string | undefined, now: Date): Promise<Scoreboard> {
    const from = scoreboardDay(dateValue, now);
    const to = new Date(from.getTime() + DAY_MS); // exclusive
    const inDay = { gte: from, lt: to };

    // ---- who contacted us: chats, missed calls, answered inbound calls (one number once) ----
    const leads = new Set<string>();
    const keyByConversation = new Map<string, string>();
    const keyByTask = new Map<string, string>();
    const keyByCall = new Map<string, string>();
    const addKey = (key: string | null) => {
      if (key) leads.add(key);
      return key;
    };

    const inbound = await this.prisma.whatsAppMessage.findMany({ where: { direction: 'in', createdAt: inDay }, distinct: ['conversationId'], select: { conversationId: true } });
    if (inbound.length) {
      const convs = await this.prisma.whatsAppConversation.findMany({ where: { id: { in: inbound.map((m) => m.conversationId) } }, select: { id: true, phone: true } });
      for (const c of convs) {
        const k = addKey(leadKey(c.phone));
        if (k) keyByConversation.set(c.id, k);
      }
    }
    const tasks = await this.prisma.callbackTask.findMany({ where: { createdAt: inDay }, select: { id: true, phone: true } });
    for (const t of tasks) {
      const k = addKey(leadKey(t.phone));
      if (k) keyByTask.set(t.id, k);
    }
    const calls = await this.prisma.callRecord.findMany({
      where: { direction: 'inbound', answered: true, createdAt: inDay },
      select: { id: true, subjectType: true, subjectId: true, dialledPhoneEncrypted: true },
    });
    const callSubjects = await this.subjectPhones(calls.filter((c) => !c.dialledPhoneEncrypted));
    for (const c of calls) {
      let phone: string | null = null;
      if (c.dialledPhoneEncrypted) {
        try {
          phone = decryptDialledNumber(c.dialledPhoneEncrypted);
        } catch {
          phone = null;
        }
      } else if (c.subjectId) phone = callSubjects.get(`${c.subjectType}:${c.subjectId}`) ?? null;
      const k = leadKey(phone);
      // A call whose number we cannot read still happened: it counts once, as itself.
      if (k) {
        leads.add(k);
        keyByCall.set(c.id, k);
      } else leads.add(`call:${c.id}`);
    }

    // ---- new leads: no earlier chat or missed call from the number ----
    const keys = [...leads].filter((k) => !k.startsWith('call:'));
    const seenBefore = new Set<string>();
    if (keys.length) {
      const values = keys.flatMap((k) => mobileLookupValues(k));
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

    // ---- closed: job seekers whose Rs 499 was received that day ----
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
    const outcomes = await this.prisma.contactOutcome.findMany({
      where: { createdAt: inDay },
      orderBy: { createdAt: 'asc' },
      select: { conversationId: true, callbackTaskId: true, callRecordId: true, outcome: true, reasons: true },
    });
    const latest = new Map<string, { outcome: string; reasons: string[] }>();
    for (const o of outcomes) {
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

    // ---- money: the CEO money totals for that IST day ----
    const totals = await this.money.totals({ from, to: new Date(to.getTime() - 1) });

    return {
      date: new Date(from.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10),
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
    };
  }

  private async subjectPhones(calls: { subjectType: string | null; subjectId: string | null }[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const ids = (type: string) => [...new Set(calls.filter((c) => c.subjectType === type && c.subjectId).map((c) => c.subjectId as string))];
    const [seekers, businesses] = await Promise.all([
      ids('job_seeker').length ? this.prisma.jobSeeker.findMany({ where: { id: { in: ids('job_seeker') } }, select: { id: true, phone: true } }) : [],
      ids('business').length ? this.prisma.business.findMany({ where: { id: { in: ids('business') } }, select: { id: true, phone: true } }) : [],
    ]);
    for (const s of seekers) if (s.phone) out.set(`job_seeker:${s.id}`, s.phone);
    for (const b of businesses) if (b.phone) out.set(`business:${b.id}`, b.phone);
    return out;
  }
}
