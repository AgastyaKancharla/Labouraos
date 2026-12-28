import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { isOfficeOpen, OFFICE_HOURS_TEXT } from '../../common/office-hours';
import { PrismaService } from '../../common/prisma/prisma.service';
import { firstPaymentPrices } from '../pricing/first-payment-price';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { decryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { NO_ANSWER_OUTCOMES } from '../call/call-outcomes';
import { RESULT_CLOSES_ROW } from '../missed-call-rule/reach-state';
import { istDayOf, lastTen, missedDayWindows } from './missed-call-days';

/** At most this many sealed numbers are opened to match a call to a number. */
const MAX_DECRYPT = 3000;
const TRIES_CAP = 3;
const HOUR_MS = 60 * 60_000;

/** What we did, or they did, for one person since they rang. Read from existing data only. */
export interface PersonFacts {
  /** Calls with this person, oldest first: our outbound calls and live (answered) incoming calls. Unanswered incoming calls are missed calls, not here. */
  calls: Array<{ at: Date; outbound: boolean; answered: boolean; /** The agent marked an answered call "busy" or "switched off" (not reaching the person). */ noAnswerOutcome?: boolean }>;
  /** Messages a person on staff sent (never the bot or an automatic message), oldest first. */
  staffMessages: Date[];
  /** Messages the person sent, oldest first. */
  inbound: Date[];
  /** Newest staff message and newest message from the person, any date. */
  lastStaffMessageAt: Date | null;
  lastInboundAt: Date | null;
  chatId: string | null;
  chatAssignedStaffId: string | null;
  /** Filled only with `FactsOptions.reachRule` (the rule with the switch on): when an agent saved a result that closes a missed call (registered, not interested, wrong number ...). */
  outcomes?: Date[];
  /** Filled only with `FactsOptions.reachRule`: when the person was registered (consent taken) or paid, as far as the records say. */
  registeredAt?: Date[];
}

/**
 * Reading options of the rule with the switch reach_rule on (27 Dec 2026). All default to off, so every other screen reads
 * exactly what it read before.
 */
export interface FactsOptions {
  /**
   * Chats are also found through the record: the WhatsApp number saved on the job seeker / business / partner, extra numbers
   * marked for WhatsApp, and a chat linked to the record; and the saved results and registration times are read.
   */
  reachRule?: boolean;
}

/**
 * 23 Dec 2026: every missed person is in exactly ONE stage for the day, so the five numbers add up to `people`.
 * First match wins: reached, waiting, noReply24h, triedNoAnswer, notTouched.
 */
export interface DayStages {
  /** Someone answered a call with them (ours or theirs), or they replied to a message a staff member sent. */
  reached: number;
  /** A staff message went less than 24 hours ago and they have not replied. */
  waiting: number;
  /** A staff message went 24 hours ago or more and they have not replied. */
  noReply24h: number;
  /** We rang, nobody picked up (and they were not reached and no staff message went). */
  triedNoAnswer: number;
  /** No call and no staff message from us since they first rang. */
  notTouched: number;
}

export interface DayStrip {
  /** The IST day the phone rang, YYYY-MM-DD. */
  day: string;
  people: number;
  inOfficeHours: number;
  outsideOfficeHours: number;
  reachedByCall: number;
  reachedByWhatsApp: number;
  waitingForReply: number;
  triedNoAnswer: number;
  notTouchedYet: number;
  inChatWaitingForUs: number;
  /** A staff message went more than 24 h ago and the person never replied (not in "waiting for their reply", which is under 24 h). */
  messagedNoReplyOver24h: number;
  /** Hours since the first ring of the person who has waited longest with nothing from us; null when nobody is untouched. */
  oldestUntouchedHours: number | null;
  /** Exclusive stages: reached + waiting + noReply24h + triedNoAnswer + notTouched = people, always. The fields above overlap and keep their meaning. */
  stages: DayStages;
}

export interface Ring {
  ten: string;
  at: Date;
}

/**
 * The summary strip for ONE IST day, one count per PERSON (last 10 digits). Pure: the caller loads the facts.
 *
 * These definitions follow the approved rule "a missed call is Done only when the person is reached": they only READ what
 * happened, they never close or change a missed call. The counts overlap on purpose (someone reached by call may also have
 * been messaged); only "Not touched yet" is exclusive: nothing from us at all since the first ring that day.
 * - Office hours: the person's first ring of the day, Mon-Sat 9:00-19:00 IST (src/common/office-hours.ts).
 * - Reached by call: a call from us was ANSWERED, or an answered live call from the number, after the first ring.
 * - Reached by WhatsApp: a staff message after the first ring, then the person wrote after it.
 * - Waiting for their reply: a staff message after the first ring, no reply yet, newest one under 24 h old.
 * - Tried, no answer: we rang after the first ring, nobody picked up, and they were not reached by call.
 * - In chat, waiting for us: the person's last message is newer than our last staff message (any day).
 * `stages` (23 Dec 2026) is the exclusive version of the same rules: one stage per person, summing to `people`.
 */
export function buildDayStrip(day: string, rings: Ring[], facts: Map<string, PersonFacts>, now: Date): DayStrip {
  const first = new Map<string, Date>();
  for (const r of rings) {
    const seen = first.get(r.ten);
    if (!seen || r.at.getTime() < seen.getTime()) first.set(r.ten, r.at);
  }
  const strip: DayStrip = {
    day,
    people: first.size,
    inOfficeHours: 0,
    outsideOfficeHours: 0,
    reachedByCall: 0,
    reachedByWhatsApp: 0,
    waitingForReply: 0,
    triedNoAnswer: 0,
    notTouchedYet: 0,
    inChatWaitingForUs: 0,
    messagedNoReplyOver24h: 0,
    oldestUntouchedHours: null,
    stages: { reached: 0, waiting: 0, noReply24h: 0, triedNoAnswer: 0, notTouched: 0 },
  };
  let oldestMs = -1;
  for (const [ten, ringAt] of first) {
    if (isOfficeOpen(ringAt)) strip.inOfficeHours += 1;
    else strip.outsideOfficeHours += 1;
    const f = facts.get(ten);
    const after = (t: Date) => t.getTime() >= ringAt.getTime();
    const calls = (f?.calls ?? []).filter((c) => after(c.at));
    const staff = (f?.staffMessages ?? []).filter(after);
    const reachedByCall = calls.some((c) => c.answered);
    const triedNoAnswer = !reachedByCall && calls.some((c) => c.outbound && !c.answered);
    const firstStaff = staff[0];
    const reachedByWhatsApp = Boolean(firstStaff && (f?.inbound ?? []).some((t) => t.getTime() > firstStaff.getTime()));
    const lastStaff = staff[staff.length - 1];
    const noReply = Boolean(lastStaff) && !reachedByWhatsApp;
    const young = noReply && now.getTime() - lastStaff.getTime() < 24 * HOUR_MS;
    if (reachedByCall) strip.reachedByCall += 1;
    if (reachedByWhatsApp) strip.reachedByWhatsApp += 1;
    if (young) strip.waitingForReply += 1;
    else if (noReply) strip.messagedNoReplyOver24h += 1;
    if (triedNoAnswer) strip.triedNoAnswer += 1;
    if (calls.length === 0 && staff.length === 0) {
      strip.notTouchedYet += 1;
      oldestMs = Math.max(oldestMs, now.getTime() - ringAt.getTime());
    }
    // The one stage of this person (first match wins). The existing flags above are reused as they are, never re-derived.
    // "reached" covers both ways (call or WhatsApp). A person who was both called and messaged is counted once, in the highest stage.
    // Anything that is none of the first four had no call and no staff message, which is exactly "not touched yet".
    if (reachedByCall || reachedByWhatsApp) strip.stages.reached += 1;
    else if (young) strip.stages.waiting += 1;
    else if (noReply) strip.stages.noReply24h += 1;
    else if (triedNoAnswer) strip.stages.triedNoAnswer += 1;
    else strip.stages.notTouched += 1;
    if (f?.lastInboundAt && (!f.lastStaffMessageAt || f.lastInboundAt.getTime() > f.lastStaffMessageAt.getTime())) strip.inChatWaitingForUs += 1;
  }
  strip.oldestUntouchedHours = oldestMs >= 0 ? Math.round((Math.max(0, oldestMs) / HOUR_MS) * 10) / 10 : null;
  return strip;
}

/** The two columns of the strip, Today | Yesterday, counted by the IST day the phone rang. */
export function buildStrip(rings: Ring[], facts: Map<string, PersonFacts>, now: Date) {
  const w = missedDayWindows(now);
  const within = (from: Date, to: Date) => rings.filter((r) => r.at.getTime() >= from.getTime() && r.at.getTime() < to.getTime());
  return {
    now: now.toISOString(),
    officeHours: OFFICE_HOURS_TEXT,
    today: buildDayStrip(istDayOf(w.todayStart), within(w.todayStart, w.tomorrowStart), facts, now),
    yesterday: buildDayStrip(istDayOf(w.yesterdayStart), within(w.yesterdayStart, w.todayStart), facts, now),
  };
}

export interface RowDetail {
  /** What we know the number is: a job seeker, a business, a referral partner; null = a new number. */
  kind: 'job_seeker' | 'business' | 'referral' | null;
  /** Registered at all (a job seeker past "lead", any business or partner record). */
  registered: boolean;
  /** The job seeker's status word (lead, consented, active ...), null for anyone else. */
  seekerStatus: string | null;
  /** Words only, never an amount of rupees collected. */
  payment: 'paid_499' | 'paid_99' | 'not_paid' | null;
  trade: string | null;
  area: string | null;
  /** The chat, only when the viewer may see it. */
  chat: { id: string; lastLine: { from: 'them' | 'agent' | 'auto'; at: string; text: string } | null } | null;
  /** Calls we placed to this number since it first rang (0 to 3). */
  tries: number;
}

interface Subject {
  type: 'job_seeker' | 'business' | 'referral';
  id: string;
}

type RawCall = { staffId: string | null; direction: string | null; answered: boolean; agentOutcome: string | null; startedAt: Date | null; createdAt: Date };

/** Loads, for a batch of numbers, what the existing tables say we did and they did. Read-only. */
export class MissedCallInsight {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * `tens` are last-10-digit numbers; `since` is how far back calls and messages are read. Calls and messages are counted
   * whoever made them (the strip and "tries" are numbers only, so nothing of another team's work is shown); the text of a
   * chat is shown only where `canSeeChat` says the viewer may see that chat.
   */
  async facts(tens: string[], since: Date, withDetail = false, canSeeChat: (assigned: string | null) => boolean = () => true, opts: FactsOptions = {}) {
    const facts = new Map<string, PersonFacts>();
    const details = new Map<string, RowDetail>();
    if (!tens.length) return { facts, details };
    for (const ten of tens) {
      facts.set(ten, { calls: [], staffMessages: [], inbound: [], lastStaffMessageAt: null, lastInboundAt: null, chatId: null, chatAssignedStaffId: null, ...(opts.reachRule ? { outcomes: [], registeredAt: [] } : {}) });
    }
    const allValues = [...new Set(tens.flatMap((t) => mobileLookupValues(t)))];

    // --- who the numbers are
    const [seekers, businesses, partners] = await Promise.all([
      this.prisma.jobSeeker.findMany({
        where: { OR: [{ phone: { in: allValues } }, { whatsappPhone: { in: allValues } }], anonymisedAt: null },
        select: { id: true, phone: true, whatsappPhone: true, status: true, paymentReceivedAt: true, createdAt: true, locality: true, trades: { select: { trade: true, isPrimary: true }, orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }], take: 1 } },
      }),
      this.prisma.business.findMany({
        where: { OR: [{ phone: { in: allValues } }, { contactWhatsAppPhone: { in: allValues } }], anonymisedAt: null },
        select: { id: true, phone: true, contactWhatsAppPhone: true, businessType: true, businessTypeOther: true, locality: true, firstHirePaidAt: true, firstHirePaidOutside: true, createdAt: true },
      }),
      this.prisma.referral.findMany({ where: { OR: [{ phone: { in: allValues } }, { whatsappPhone: { in: allValues } }], anonymisedAt: null }, select: { id: true, phone: true, whatsappPhone: true } }),
    ]);
    const wanted = new Set(tens);
    const tensOf = (...phones: Array<string | null>) => [...new Set(phones.filter((p): p is string => Boolean(p)).map(lastTen))].filter((t) => wanted.has(t));
    const subjectsByTen = new Map<string, Subject[]>();
    const subjectTens = new Map<string, string[]>();
    const addSubject = (type: Subject['type'], id: string, owned: string[]) => {
      subjectTens.set(`${type}:${id}`, owned);
      for (const t of owned) subjectsByTen.set(t, [...(subjectsByTen.get(t) ?? []), { type, id }]);
    };
    for (const s of seekers) addSubject('job_seeker', s.id, tensOf(s.phone, s.whatsappPhone));
    for (const b of businesses) addSubject('business', b.id, tensOf(b.phone, b.contactWhatsAppPhone));
    for (const p of partners) addSubject('referral', p.id, tensOf(p.phone, p.whatsappPhone));

    // --- calls: by record, and a number with no record by its last 4 digits then confirmed by opening the sealed number
    const callSelect = { staffId: true, direction: true, answered: true, agentOutcome: true, startedAt: true, createdAt: true } as const;
    const subjectIds = [...subjectTens.keys()].map((k) => k.slice(k.indexOf(':') + 1));
    const byRecord = subjectIds.length
      ? await this.prisma.callRecord.findMany({
          where: { createdAt: { gte: since }, providerStatus: { not: 'failed' }, subjectId: { in: subjectIds } },
          select: { ...callSelect, subjectType: true, subjectId: true },
          take: 20000,
        })
      : [];
    const push = (ten: string, c: RawCall) => {
      const outbound = c.direction !== 'inbound';
      if (!outbound && !c.answered) return; // an unanswered incoming call is a missed call, not a touch
      const noAnswerOutcome = c.answered && Boolean(c.agentOutcome && NO_ANSWER_OUTCOMES.includes(c.agentOutcome));
      facts.get(ten)?.calls.push({ at: c.startedAt ?? c.createdAt, outbound, answered: c.answered, ...(noAnswerOutcome ? { noAnswerOutcome: true } : {}) });
    };
    for (const c of byRecord) for (const ten of subjectTens.get(`${c.subjectType}:${c.subjectId}`) ?? []) push(ten, c);
    const last4s = [...new Set(tens.map((t) => t.slice(-4)))];
    const sealed = await this.prisma.callRecord.findMany({
      where: { createdAt: { gte: since }, providerStatus: { not: 'failed' }, dialledPhoneLast4: { in: last4s }, dialledPhoneEncrypted: { not: null }, subjectId: null },
      orderBy: { createdAt: 'desc' },
      take: MAX_DECRYPT,
      select: { ...callSelect, dialledPhoneEncrypted: true },
    });
    for (const c of sealed) {
      let ten: string;
      try {
        ten = lastTen(decryptDialledNumber(c.dialledPhoneEncrypted as string));
      } catch {
        continue;
      }
      if (wanted.has(ten)) push(ten, c);
    }
    for (const f of facts.values()) f.calls.sort((a, b) => a.at.getTime() - b.at.getTime());

    // --- chat: the one WhatsApp conversation of each number
    // With the rule on (opts.reachRule) a person's chat is also found through their record: the other numbers on it, and a chat
    // linked to it. Without it the chat is found by the missed number only, exactly as before.
    const aliasOf = opts.reachRule ? await this.chatAliases(subjectTens, seekers, businesses, partners) : null;
    const convWhere = aliasOf
      ? { OR: [{ phone: { in: [...new Set([...allValues, ...[...aliasOf.byTen.keys()].flatMap((t) => mobileLookupValues(t))])] } }, ...(aliasOf.subjectIds.length ? [{ subjectId: { in: aliasOf.subjectIds } }] : [])] }
      : { phone: { in: allValues } };
    const convs = await this.prisma.whatsAppConversation.findMany({
      where: convWhere,
      select: { id: true, phone: true, subjectType: true, subjectId: true, assignedStaffId: true, lastMessagePreview: true, lastMessageAt: true },
      orderBy: { lastMessageAt: { sort: 'asc', nulls: 'first' } },
    });
    // The same person may have more than one conversation if the number was ever saved in another spelling (23 Dec 2026):
    // every one of them counts for the person (messages), and the newest one is the row's chat.
    const convByTen = new Map<string, (typeof convs)[number]>();
    const tensOfConv = new Map<string, string[]>();
    for (const c of convs) {
      const own = lastTen(c.phone);
      const owners = new Set<string>();
      if (wanted.has(own)) owners.add(own);
      if (aliasOf) {
        for (const t of aliasOf.byTen.get(own) ?? []) owners.add(t);
        if (c.subjectType && c.subjectId) for (const t of aliasOf.bySubject.get(`${c.subjectType}:${c.subjectId}`) ?? []) owners.add(t);
      }
      if (owners.size === 0) continue;
      tensOfConv.set(c.id, [...owners]);
      for (const ten of owners) {
        convByTen.set(ten, c);
        const f = facts.get(ten)!;
        f.chatId = c.id;
        f.chatAssignedStaffId = c.assignedStaffId;
      }
    }
    const convIds = [...tensOfConv.keys()];
    if (convIds.length) {
      const staffSent = { direction: 'out', sentByStaffId: { not: null }, status: { not: 'failed' } } as const;
      const [recent, lastStaff, lastIn] = await Promise.all([
        this.prisma.whatsAppMessage.findMany({
          where: { conversationId: { in: convIds }, createdAt: { gte: since }, reaction: null },
          orderBy: { createdAt: 'asc' },
          take: 50000,
          select: { conversationId: true, direction: true, sentByStaffId: true, status: true, createdAt: true },
        }),
        this.prisma.whatsAppMessage.groupBy({ by: ['conversationId'], where: { conversationId: { in: convIds }, ...staffSent }, _max: { createdAt: true } }),
        this.prisma.whatsAppMessage.groupBy({ by: ['conversationId'], where: { conversationId: { in: convIds }, direction: 'in', reaction: null }, _max: { createdAt: true } }),
      ]);
      for (const m of recent) {
        for (const ten of tensOfConv.get(m.conversationId) ?? []) {
          const f = facts.get(ten);
          if (!f) continue;
          if (m.direction === 'in') f.inbound.push(m.createdAt);
          else if (m.sentByStaffId && m.status !== 'failed') f.staffMessages.push(m.createdAt);
        }
      }
      for (const g of lastStaff) {
        for (const ten of tensOfConv.get(g.conversationId) ?? []) {
          const f = facts.get(ten);
          if (f && g._max.createdAt && (!f.lastStaffMessageAt || g._max.createdAt > f.lastStaffMessageAt)) f.lastStaffMessageAt = g._max.createdAt;
        }
      }
      for (const g of lastIn) {
        for (const ten of tensOfConv.get(g.conversationId) ?? []) {
          const f = facts.get(ten);
          if (f && g._max.createdAt && (!f.lastInboundAt || g._max.createdAt > f.lastInboundAt)) f.lastInboundAt = g._max.createdAt;
        }
      }
      // Messages of two chats of one person come in chat order; the rule reads them in time order.
      if (aliasOf) {
        for (const f of facts.values()) {
          f.inbound.sort((x, y) => x.getTime() - y.getTime());
          f.staffMessages.sort((x, y) => x.getTime() - y.getTime());
        }
      }
    }
    if (opts.reachRule) await this.readResultsAndRegistration(facts, tens, since, subjectTens, seekers, businesses);
    if (!withDetail) return { facts, details };

    // --- what the row shows (names and numbers of money never; words only)
    const jobSeekerIds = seekers.map((s) => s.id);
    const first99 = jobSeekerIds.length
      ? await this.prisma.payment.findMany({
          where: { jobSeekerId: { in: jobSeekerIds }, type: 'activation', expectedAmountPaise: { in: await firstPaymentPrices(this.prisma) }, status: { in: ['succeeded', 'completed'] } },
          select: { jobSeekerId: true },
        })
      : [];
    const paid99 = new Set(first99.map((p) => p.jobSeekerId));
    const lines = convIds.length
      ? await this.prisma.whatsAppMessage.findMany({
          where: { conversationId: { in: convIds }, reaction: null },
          orderBy: [{ conversationId: 'asc' }, { createdAt: 'desc' }],
          distinct: ['conversationId'],
          select: { conversationId: true, direction: true, sentByStaffId: true, body: true, kind: true, mediaType: true, createdAt: true },
        })
      : [];
    // The newest line across all of a person's conversations.
    const lineOfTen = new Map<string, (typeof lines)[number]>();
    for (const l of lines) {
      for (const t of tensOfConv.get(l.conversationId) ?? []) {
        const seen = lineOfTen.get(t);
        if (!seen || l.createdAt > seen.createdAt) lineOfTen.set(t, l);
      }
    }
    const mediaWord = (t: string | null) => (t === 'image' ? 'Photo' : t === 'audio' ? 'Voice note' : t === 'video' ? 'Video' : t === 'document' ? 'Document' : 'Message');
    for (const ten of tens) {
      const subject = subjectsByTen.get(ten)?.[0] ?? null;
      const seeker = subject?.type === 'job_seeker' ? seekers.find((s) => s.id === subject.id) : undefined;
      const business = subject?.type === 'business' ? businesses.find((b) => b.id === subject.id) : undefined;
      const conv = convByTen.get(ten);
      const line = conv ? lineOfTen.get(ten) : undefined;
      const visible = Boolean(conv && canSeeChat(conv.assignedStaffId));
      const tries = Math.min(TRIES_CAP, (facts.get(ten)?.calls ?? []).filter((c) => c.outbound).length);
      details.set(ten, {
        kind: subject?.type ?? null,
        registered: seeker ? seeker.status !== 'lead' : Boolean(subject),
        seekerStatus: seeker?.status ?? null,
        payment: seeker ? (seeker.paymentReceivedAt ? 'paid_499' : paid99.has(seeker.id) ? 'paid_99' : 'not_paid') : business ? (business.firstHirePaidAt || business.firstHirePaidOutside ? 'paid_499' : 'not_paid') : null,
        trade: seeker ? (seeker.trades[0]?.trade ?? null) : business ? (business.businessType === 'other' ? business.businessTypeOther : business.businessType) ?? null : null,
        area: seeker?.locality ?? business?.locality ?? null,
        chat:
          conv && visible
            ? {
                id: conv.id,
                lastLine: line
                  ? {
                      from: line.direction === 'in' ? 'them' : line.sentByStaffId ? 'agent' : 'auto',
                      at: line.createdAt.toISOString(),
                      text: (line.body ?? conv.lastMessagePreview ?? mediaWord(line.mediaType)).slice(0, 80),
                    }
                  : null,
              }
            : null,
        tries,
      });
    }
    return { facts, details };
  }

  /** Every other number a missed number's record carries (WhatsApp number, extra numbers marked for WhatsApp) and the records themselves. */
  private async chatAliases(
    subjectTens: Map<string, string[]>,
    seekers: Array<{ id: string; phone: string; whatsappPhone: string | null }>,
    businesses: Array<{ id: string; phone: string; contactWhatsAppPhone: string | null }>,
    partners: Array<{ id: string; phone: string; whatsappPhone: string | null }>,
  ): Promise<ChatAliases> {
    const ids = [...subjectTens.keys()].map((k) => k.slice(k.indexOf(':') + 1));
    const extras = ids.length
      ? await this.prisma.extraContactNumber.findMany({ where: { subjectId: { in: ids }, useFor: { in: ['whatsapp', 'both'] } }, select: { subjectType: true, subjectId: true, phone: true } })
      : [];
    const extraOf = (type: string, id: string) => extras.filter((e) => e.subjectType === type && e.subjectId === id).map((e) => e.phone);
    const records: Parameters<typeof buildChatAliases>[0] = [];
    for (const s of seekers) records.push({ type: 'job_seeker', id: s.id, owned: subjectTens.get(`job_seeker:${s.id}`) ?? [], numbers: [s.phone, s.whatsappPhone, ...extraOf('job_seeker', s.id)] });
    for (const b of businesses) records.push({ type: 'business', id: b.id, owned: subjectTens.get(`business:${b.id}`) ?? [], numbers: [b.phone, b.contactWhatsAppPhone, ...extraOf('business', b.id)] });
    for (const p of partners) records.push({ type: 'referral', id: p.id, owned: subjectTens.get(`referral:${p.id}`) ?? [], numbers: [p.phone, p.whatsappPhone] });
    return buildChatAliases(records);
  }

  /**
   * The rule with the switch on: when an agent saved a result for the person (registered, not interested, wrong number ...), and
   * when the person was registered or paid (job seeker past "lead", any business). Read-only.
   */
  private async readResultsAndRegistration(
    facts: Map<string, PersonFacts>,
    tens: string[],
    since: Date,
    subjectTens: Map<string, string[]>,
    seekers: Array<{ id: string; status: string; createdAt: Date; paymentReceivedAt: Date | null }>,
    businesses: Array<{ id: string; createdAt: Date; firstHirePaidAt: Date | null }>,
  ): Promise<void> {
    const hashToTen = new Map<string, string>();
    try {
      for (const t of tens) hashToTen.set(phoneProofHash(t), t);
    } catch {
      hashToTen.clear(); // no hash key in this environment: results are then found through the record only
    }
    const subjectIds = [...subjectTens.keys()].map((k) => k.slice(k.indexOf(':') + 1));
    const or: Array<Record<string, unknown>> = [];
    if (hashToTen.size) or.push({ phoneHash: { in: [...hashToTen.keys()] } });
    if (subjectIds.length) or.push({ subjectId: { in: subjectIds } });
    if (or.length) {
      const rows = await this.prisma.contactOutcome.findMany({
        where: { createdAt: { gte: since }, outcome: { in: [...RESULT_CLOSES_ROW] }, OR: or },
        select: { phoneHash: true, subjectType: true, subjectId: true, createdAt: true },
        take: 20000,
      });
      for (const r of rows) {
        const owners = new Set<string>();
        const byHash = r.phoneHash ? hashToTen.get(r.phoneHash) : undefined;
        if (byHash) owners.add(byHash);
        if (r.subjectType && r.subjectId) for (const t of subjectTens.get(`${r.subjectType}:${r.subjectId}`) ?? []) owners.add(t);
        for (const t of owners) facts.get(t)?.outcomes?.push(r.createdAt);
      }
    }
    const add = (type: string, id: string, at: Date | null | undefined) => {
      if (!at) return;
      for (const t of subjectTens.get(`${type}:${id}`) ?? []) facts.get(t)?.registeredAt?.push(at);
    };
    const registered = seekers.filter((s) => s.status !== 'lead');
    const history = registered.length
      ? await this.prisma.statusHistory.findMany({
          where: { subjectType: 'job_seeker', subjectId: { in: registered.map((s) => s.id) }, toStatus: { not: 'lead' } },
          select: { subjectId: true, changedAt: true },
          orderBy: { changedAt: 'asc' },
        })
      : [];
    const firstChange = new Map<string, Date>();
    for (const h of history) if (!firstChange.has(h.subjectId)) firstChange.set(h.subjectId, h.changedAt);
    for (const s of seekers) {
      if (s.status !== 'lead') add('job_seeker', s.id, firstChange.get(s.id) ?? s.createdAt);
      add('job_seeker', s.id, s.paymentReceivedAt);
    }
    for (const b of businesses) {
      add('business', b.id, b.createdAt);
      add('business', b.id, b.firstHirePaidAt);
    }
    for (const f of facts.values()) {
      f.outcomes?.sort((x, y) => x.getTime() - y.getTime());
      f.registeredAt?.sort((x, y) => x.getTime() - y.getTime());
    }
  }
}

export interface ChatAliases {
  /** Another 10-digit number of a record -> the missed numbers (of the batch) that record owns. */
  byTen: Map<string, string[]>;
  /** `type:id` of a record -> the missed numbers it owns, for a chat linked to the record. */
  bySubject: Map<string, string[]>;
  subjectIds: string[];
}

/** Pure part of the alias reading: which other numbers of a record belong to the missed numbers it owns. */
export function buildChatAliases(
  records: Array<{ type: string; id: string; owned: string[]; numbers: Array<string | null | undefined> }>,
): ChatAliases {
  const byTen = new Map<string, string[]>();
  const bySubject = new Map<string, string[]>();
  const subjectIds: string[] = [];
  for (const r of records) {
    if (r.owned.length === 0) continue;
    bySubject.set(`${r.type}:${r.id}`, r.owned);
    subjectIds.push(r.id);
    for (const n of r.numbers) {
      const ten = n ? lastTen(n) : '';
      if (ten.length !== 10) continue;
      byTen.set(ten, [...new Set([...(byTen.get(ten) ?? []), ...r.owned])]);
    }
  }
  return { byTen, bySubject, subjectIds };
}

/** Calls from this person "since" the first ring of a group count as tries; kept here so the list route and the strip share one reading. */
export function triesSince(f: PersonFacts | undefined, since: Date): number {
  return Math.min(TRIES_CAP, (f?.calls ?? []).filter((c) => c.outbound && c.at.getTime() >= since.getTime()).length);
}
