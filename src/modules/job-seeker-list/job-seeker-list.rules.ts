import { BadRequestException } from '@nestjs/common';
import { formatDayTime12IST } from '../../common/time/clock12';
import { areaNameKey } from '../area/area.service';
import { tallyAreas } from '../area/area-filter';
import { DAY_MS, istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import type { TradeResolver } from '../trade/related-trades';
import { Attention, FacetOption, ListRow, Mark, PaidKind, STEPS, Step, Tiles, TradeLine } from './job-seeker-list.types';

/**
 * Pure rules of the job seeker list (one-page rollout, 28 Dec 2026). No database here: the service reads, these
 * functions place each person on one step, count the tiles, filter, sort and word the "what is happening now" line.
 */

/** One person with everything the tiles, filters, rows and the download need. */
export interface Person {
  id: string;
  code: string;
  name: string;
  phone: string;
  whatsappPhone: string | null;
  status: string;
  createdAt: Date;
  activeSince: Date | null;
  trades: string[];
  salaryMinPaise: number;
  salaryMaxPaise: number;
  salaryPeriod: string | null;
  /** The lowest salary wanted as a month's figure (a daily rate times the days per month in Settings). */
  monthlyMinPaise: number;
  area: string | null;
  preferredAreas: string[];
  pincode: string | null;
  travelKm: number | null;
  heardFrom: string | null;
  languages: string[];
  gender: string | null;
  age: number | null;
  hasApp: boolean;
  doNotCall: boolean;
  hasCv: boolean;
  handledBy: { id: string; name: string } | null;
  registeredBy: string | null;

  consentDoneAt: Date | null;
  consentLink: { sentAt: Date; openedAt: Date | null } | null;
  paymentLink: { sentAt: Date; openedAt: Date | null } | null;
  lastLinkByStaff: { at: Date; by: string } | null;
  saysPaid: boolean;

  paid: { kind: PaidKind; at: Date | null; amountPaise: number; balancePaise: number } | null;
  refunds: Array<{ paidOut: boolean; amountPaise: number }>;
  /** The day-30 refund this person could get if the window passes (the shared eligibility rule); null = none. */
  refundable: { amountPaise: number; from: Date } | null;

  daysLeft: number | null;
  hits: number;
  interviews: Array<{ at: Date; status: string; business: string }>;
  placement: { selected: boolean; joinedAt: Date | null; joiningDate: Date | null } | null;
  vacancies: { count: number; first: { trade: string; business: string; needs: number } | null };

  waitingSince: Date | null;
  lastOutCall: { at: Date; answered: boolean; by: string | null } | null;
  outCalls: number;
  lastInCall: { at: Date; answered: boolean } | null;
  lastWroteUs: Date | null;
  lastWeWrote: Date | null;
}

export const isPaid = (p: Person) => p.paid !== null;
const ENDED_STEPS: readonly Step[] = ['closed', 'forfeited', 'refunded', 'banned'];
export const isEnded = (s: Step) => ENDED_STEPS.includes(s);
const LIVE_INTERVIEW = ['offered', 'confirmed'];
export const bookedInterview = (p: Person) => p.interviews.find((i) => LIVE_INTERVIEW.includes(i.status)) ?? null;

export function stepOf(p: Person): Step {
  if (p.status === 'banned') return 'banned';
  if (p.status === 'refunded') return 'refunded';
  if (p.status === 'deactivated') return 'forfeited';
  if (p.status === 'closed') return 'closed';
  if (p.placement?.joinedAt) return 'joined';
  if (p.placement?.selected || p.status === 'placed') return 'selected';
  if (p.paid) {
    if (p.status === 'paused') return 'paused';
    if (p.status === 'paid_waiting_id') return 'paid_waiting_id';
    if (bookedInterview(p)) return 'interview_booked';
    return p.vacancies.count > 0 ? 'pool_with_vacancy' : 'pool_no_vacancy';
  }
  if (p.consentDoneAt) return p.paymentLink ? 'pay_link_not_paid' : 'pay_link_not_sent';
  if (!p.consentLink) return 'consent_not_sent';
  return p.consentLink.openedAt ? 'consent_opened' : 'consent_not_opened';
}

export function marksOf(p: Person, step: Step): ListRow['steps'] {
  const consent: Mark = p.consentDoneAt || p.paid ? 'done' : 'current';
  const pay: Mark = p.paid ? 'done' : p.consentDoneAt ? 'current' : 'todo';
  const match: Mark =
    step === 'interview_booked' || step === 'selected' || step === 'joined' ? 'done' : step === 'pool_with_vacancy' ? 'current' : step === 'pool_no_vacancy' ? 'problem' : 'todo';
  const interview: Mark = step === 'selected' || step === 'joined' ? 'done' : step === 'interview_booked' ? 'current' : 'todo';
  const joined: Mark = step === 'joined' ? 'done' : step === 'selected' ? 'current' : 'todo';
  return { consent, pay, match, interview, joined };
}

export function lastWeTouch(p: Person): ListRow['lastWe'] {
  const all: NonNullable<ListRow['lastWe']>[] = [];
  if (p.lastOutCall) all.push({ at: p.lastOutCall.at.toISOString(), how: 'call', answered: p.lastOutCall.answered, by: p.lastOutCall.by });
  if (p.lastWeWrote) all.push({ at: p.lastWeWrote.toISOString(), how: 'whatsapp' });
  if (p.lastLinkByStaff) all.push({ at: p.lastLinkByStaff.at.toISOString(), how: 'link', by: p.lastLinkByStaff.by });
  return all.sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

export function lastThemTouch(p: Person): ListRow['lastThem'] {
  const all: NonNullable<ListRow['lastThem']>[] = [];
  if (p.lastInCall) all.push({ at: p.lastInCall.at.toISOString(), how: 'call', answered: p.lastInCall.answered });
  if (p.lastWroteUs) all.push({ at: p.lastWroteUs.toISOString(), how: 'whatsapp' });
  return all.sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

/** The latest contact either way; null when there never was one. */
export function lastTalk(p: Person): Date | null {
  const at = [lastWeTouch(p)?.at, lastThemTouch(p)?.at].filter((x): x is string => !!x).sort();
  return at.length ? new Date(at[at.length - 1]) : null;
}

const lastCallUnanswered = (p: Person) => p.lastOutCall !== null && !p.lastOutCall.answered;
const neverCalled = (p: Person) => p.outCalls === 0;

export function attentionOf(p: Person, step: Step): Attention {
  if (p.waitingSince && step !== 'banned') return 'needs_us';
  if (isEnded(step)) return 'ended';
  if (p.paid && step !== 'joined' && neverCalled(p)) return 'needs_us';
  if (p.paid && p.daysLeft !== null && p.daysLeft <= 5 && (step === 'pool_no_vacancy' || step === 'pool_with_vacancy')) return 'needs_us';
  if (!p.paid || step === 'paid_waiting_id' || step === 'paused' || lastCallUnanswered(p)) return 'waiting';
  return 'on_track';
}

const day = (d: Date) => formatDayTime12IST(d).split(',')[0];

/** "What is happening now": one line. A Manager's answer names no price. */
export function nowLine(p: Person, step: Step, seesPrices: boolean): string {
  const link = seesPrices ? '₹99 link' : 'payment link';
  if (step === 'banned') return 'Banned';
  if (p.waitingSince) return `Waiting for our reply since ${formatDayTime12IST(p.waitingSince)}`;
  if (step === 'refunded') return 'Refunded';
  if (step === 'forfeited') return 'Forfeited (3 hits)';
  if (step === 'closed') return 'Found a job on their own · profile closed';
  if (p.paid && step !== 'joined' && neverCalled(p)) return 'Never called';
  if (lastCallUnanswered(p) && step !== 'joined') return `Our last call ${formatDayTime12IST(p.lastOutCall!.at)} was not answered · try again`;
  const talk = lastTalk(p);
  const talked = talk ? ` · last talk ${day(talk)}` : '';
  switch (step) {
    case 'consent_not_sent':
      return 'Consent link not sent yet';
    case 'consent_not_opened':
      return `Consent link sent ${formatDayTime12IST(p.consentLink!.sentAt)} · not opened yet`;
    case 'consent_opened':
      return `Consent link opened ${formatDayTime12IST(p.consentLink!.openedAt!)} · not finished`;
    case 'pay_link_not_sent':
      return `Consent done ${day(p.consentDoneAt!)} · ${link} not sent yet`;
    case 'pay_link_not_paid':
      return `${link} sent ${formatDayTime12IST(p.paymentLink!.sentAt)} · not paid`;
    case 'paid_waiting_id':
      return 'Paid · ID check left';
    case 'interview_booked':
      return `Interview booked ${formatDayTime12IST(bookedInterview(p)!.at)}`;
    case 'selected':
      return p.placement?.joiningDate ? `Selected · joining ${day(p.placement.joiningDate)}` : 'Selected · joining date not set';
    case 'joined':
      return p.placement?.joinedAt ? `Joined ${day(p.placement.joinedAt)}` : 'Joined';
    case 'paused':
      return 'Paused';
    case 'pool_with_vacancy':
      return `In pool${talked} · a vacancy of this work is open`;
    default:
      return `In pool${talked} · looking for a vacancy`;
  }
}

export const STATUS_LABEL: Record<string, string> = {
  lead: 'Lead',
  consented: 'Consent done',
  pending_activation: 'Payment pending',
  paid_waiting_id: 'Paid, waiting for ID',
  active: 'Active',
  paused: 'Paused',
  deactivated: 'Forfeited (3 hits)',
  placed: 'Placed',
  closed: 'Closed',
  refunded: 'Refunded',
  banned: 'Banned',
};

// ----- filters -----------------------------------------------------------------------------------------------------

export const PAID_FILTERS = ['paid_99', 'paid_499', 'paid_400', 'not_paid', 'says_paid'] as const;
export const CONTACT_FILTERS = ['waiting_reply', 'never_called', 'last_call_not_answered', 'no_contact_3d', 'called_today'] as const;
export const DAYS_FILTERS = ['over', '0_5', '6_15', '16_30'] as const;
export const HITS_FILTERS = ['0', '1', '2', 'forfeited'] as const;
export const SALARY_FILTERS = ['upto_15000', '15000_25000', '25000_40000', 'above_40000'] as const;
export const AGE_FILTERS = ['18_24', '25_34', '35_44', '45_plus', 'unknown'] as const;
export const TRAVEL_FILTERS = ['upto_5', 'upto_10', 'upto_20', 'above_20', 'unknown'] as const;
export const YES_FILTERS = ['app', 'do_not_call', 'has_cv'] as const;
export const ATTENTION_FILTERS: readonly Attention[] = ['needs_us', 'waiting', 'on_track', 'ended'];
export const SORTS = ['needs_us', 'refund_soonest', 'newest', 'oldest', 'name'] as const;
export type Sort = (typeof SORTS)[number];

export interface Filters {
  paid: string[];
  step: Step[];
  trade: string[];
  areas: string[];
  handledBy: string[];
  contact: string[];
  days: string[];
  hits: string[];
  salary: string[];
  heardFrom: string[];
  language: string[];
  gender: string[];
  age: string[];
  travel: string[];
  has: string[];
  attention: Attention[];
  sort: Sort;
}

/** A comma list (or repeated value) of plain words; anything not in `allowed` is a 400. */
export function list(value: unknown, name: string, allowed?: readonly string[]): string[] {
  if (value === undefined || value === null || value === '') return [];
  const parts = (Array.isArray(value) ? value : [value]).flatMap((v) => {
    if (typeof v !== 'string' || v.length > 2000) throw new BadRequestException(`${name} is not valid`);
    return v.split(',');
  });
  const out = [...new Set(parts.map((v) => v.trim()).filter(Boolean))].slice(0, 100);
  if (allowed) for (const v of out) if (!allowed.includes(v)) throw new BadRequestException(`${name} is one of ${allowed.join(', ')}`);
  return out;
}

export function parseFilters(q: Record<string, unknown>): Filters {
  const sort = (typeof q.sort === 'string' && q.sort) || 'needs_us';
  if (!(SORTS as readonly string[]).includes(sort)) throw new BadRequestException(`sort is one of ${SORTS.join(', ')}`);
  return {
    paid: list(q.paid, 'paid', PAID_FILTERS),
    step: list(q.step, 'step', STEPS) as Step[],
    trade: list(q.trade, 'trade'),
    areas: list(q.areas, 'areas'),
    handledBy: list(q.handledBy, 'handledBy'),
    contact: list(q.contact, 'contact', CONTACT_FILTERS),
    days: list(q.days, 'days', DAYS_FILTERS),
    hits: list(q.hits, 'hits', HITS_FILTERS),
    salary: list(q.salary, 'salary', SALARY_FILTERS),
    heardFrom: list(q.heardFrom, 'heardFrom'),
    language: list(q.language, 'language'),
    gender: list(q.gender, 'gender'),
    age: list(q.age, 'age', AGE_FILTERS),
    travel: list(q.travel, 'travel', TRAVEL_FILTERS),
    has: list(q.has, 'has', YES_FILTERS),
    attention: list(q.attention, 'attention', ATTENTION_FILTERS) as Attention[],
    sort: sort as Sort,
  };
}

/** The registered-day range (IST). Nothing = all time. */
export function parseRange(from: unknown, to: unknown): { from: string | null; to: string | null; gte?: Date; lt?: Date } {
  const read = (v: unknown, name: string): string | null => {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(istStartOfDay(v).getTime()) || istDayKey(istStartOfDay(v)) !== v) {
      throw new BadRequestException(`${name} is a date like 2026-12-28`);
    }
    return v;
  };
  const f = read(from, 'from');
  const t = read(to, 'to');
  if (f && t && f > t) throw new BadRequestException('from is after to');
  return { from: f, to: t, ...(f ? { gte: istStartOfDay(f) } : {}), ...(t ? { lt: new Date(istStartOfDay(t).getTime() + DAY_MS) } : {}) };
}

export function salaryBand(p: Person): (typeof SALARY_FILTERS)[number] {
  const m = p.monthlyMinPaise;
  return m <= 1_500_000 ? 'upto_15000' : m <= 2_500_000 ? '15000_25000' : m <= 4_000_000 ? '25000_40000' : 'above_40000';
}
export function ageBand(p: Person): (typeof AGE_FILTERS)[number] {
  if (p.age === null) return 'unknown';
  return p.age <= 24 ? '18_24' : p.age <= 34 ? '25_34' : p.age <= 44 ? '35_44' : '45_plus';
}
export function travelBand(p: Person): (typeof TRAVEL_FILTERS)[number] {
  if (p.travelKm === null) return 'unknown';
  return p.travelKm <= 5 ? 'upto_5' : p.travelKm <= 10 ? 'upto_10' : p.travelKm <= 20 ? 'upto_20' : 'above_20';
}

/** The options of each filter that this person counts under. A person passes a filter when one of his is picked. */
export function optionsOf(p: Person, step: Step, resolver: TradeResolver, now: Date): Record<Exclude<keyof Filters, 'sort' | 'areas'>, string[]> {
  const paid: string[] = [];
  if (!p.paid) paid.push('not_paid');
  else {
    paid.push(p.paid.kind === 'first_part' ? 'paid_99' : 'paid_499');
    if (p.paid.balancePaise > 0) paid.push('paid_400');
  }
  if (!p.paid && p.saysPaid) paid.push('says_paid');
  const contact: string[] = [];
  if (p.waitingSince) contact.push('waiting_reply');
  if (neverCalled(p)) contact.push('never_called');
  if (lastCallUnanswered(p)) contact.push('last_call_not_answered');
  if (now.getTime() - (lastTalk(p) ?? p.createdAt).getTime() >= 3 * DAY_MS) contact.push('no_contact_3d');
  if (p.lastOutCall && istDayKey(p.lastOutCall.at) === istDayKey(now)) contact.push('called_today');
  const left = p.daysLeft;
  return {
    paid,
    step: [step],
    trade: [...new Set(p.trades.map((t) => resolver.key(t)))],
    handledBy: [p.handledBy?.id ?? 'nobody'],
    contact,
    days: left === null ? [] : [left <= 0 ? 'over' : left <= 5 ? '0_5' : left <= 15 ? '6_15' : '16_30'],
    hits: step === 'forfeited' ? ['forfeited'] : [String(Math.min(p.hits, 2))],
    salary: [salaryBand(p)],
    heardFrom: p.heardFrom ? [p.heardFrom] : [],
    language: p.languages.map((l) => l.toLowerCase()),
    gender: [(p.gender ?? 'unknown').toLowerCase()],
    age: [ageBand(p)],
    travel: [travelBand(p)],
    has: [p.hasApp ? 'app' : '', p.doNotCall ? 'do_not_call' : '', p.hasCv ? 'has_cv' : ''].filter(Boolean),
    attention: [attentionOf(p, step)],
  };
}

const areaKeys = (p: Person) => [p.area, ...p.preferredAreas].filter((a): a is string => !!a && !!a.trim()).map(areaNameKey);

/** AND across filters, OR inside one. Banned people appear only when the "Banned" step is picked. */
export function passes(p: Person, f: Filters, resolver: TradeResolver, now: Date): boolean {
  const step = stepOf(p);
  if (step === 'banned' && !f.step.includes('banned')) return false;
  const mine = optionsOf(p, step, resolver, now);
  for (const key of Object.keys(mine) as Array<keyof typeof mine>) {
    let wanted: string[] = f[key];
    if (!wanted.length) continue;
    if (key === 'trade') wanted = wanted.map((t) => resolver.key(t));
    if (key === 'language' || key === 'gender') wanted = wanted.map((v) => v.toLowerCase());
    if (!mine[key].some((v) => wanted.includes(v))) return false;
  }
  if (f.areas.length) {
    const wanted = new Set(f.areas.map(areaNameKey));
    if (!areaKeys(p).some((k) => wanted.has(k))) return false;
  }
  return true;
}

const ORDER: Record<Attention, number> = { needs_us: 0, waiting: 1, on_track: 2, ended: 3 };

export function sortPeople(people: Person[], sort: Sort): Person[] {
  const newest = (a: Person, b: Person) => b.createdAt.getTime() - a.createdAt.getTime() || a.code.localeCompare(b.code);
  const far = Number.MAX_SAFE_INTEGER;
  return [...people].sort((a, b) => {
    if (sort === 'newest') return newest(a, b);
    if (sort === 'oldest') return -newest(a, b);
    if (sort === 'name') return a.name.localeCompare(b.name, 'en-IN') || newest(a, b);
    if (sort === 'refund_soonest') return (a.daysLeft ?? far) - (b.daysLeft ?? far) || newest(a, b);
    return (
      ORDER[attentionOf(a, stepOf(a))] - ORDER[attentionOf(b, stepOf(b))] ||
      // Longest waiting for our reply first.
      (a.waitingSince?.getTime() ?? far) - (b.waitingSince?.getTime() ?? far) ||
      (a.daysLeft ?? far) - (b.daysLeft ?? far) ||
      newest(a, b)
    );
  });
}

export function toRow(p: Person, maxHits: number, seesPrices: boolean): ListRow {
  const step = stepOf(p);
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    phone: p.phone,
    status: p.status,
    statusLabel: STATUS_LABEL[p.status] ?? p.status,
    step,
    attention: attentionOf(p, step),
    now: nowLine(p, step, seesPrices),
    steps: marksOf(p, step),
    trade: p.trades[0] ?? null,
    trades: p.trades,
    salaryMinPaise: p.salaryMinPaise,
    salaryMaxPaise: p.salaryMaxPaise,
    salaryPeriod: p.salaryPeriod,
    area: p.area,
    pincode: p.pincode,
    registeredAt: p.createdAt.toISOString(),
    activeSince: p.activeSince?.toISOString() ?? null,
    daysLeft: p.daysLeft,
    hits: p.hits,
    maxHits,
    vacancies: p.vacancies,
    lastWe: lastWeTouch(p),
    lastThem: lastThemTouch(p),
    handledBy: p.handledBy,
    consentLinkSentAt: p.consentLink?.sentAt.toISOString() ?? null,
    paymentLinkSentAt: p.paymentLink?.sentAt.toISOString() ?? null,
  };
}

// ----- tiles -------------------------------------------------------------------------------------------------------

/** The three tiles. `money` true (CEO only) adds the rupee figures. */
export function buildTiles(people: readonly Person[], money: boolean): Tiles {
  const jobSeekers: Tiles['jobSeekers'] = {
    total: people.length,
    paid: { total: 0, firstPart: 0, fullAtOnce: 0, balancePaid: 0 },
    consentNotDone: 0,
    paymentNotPaid: { total: 0, linkNotSent: 0 },
    banned: 0,
  };
  const paidNow: Tiles['paidNow'] = { total: 0, withVacancy: 0, withoutVacancy: 0, interviewBooked: 0, selected: 0, joined: 0, waitingForId: 0 };
  const promise = { running: 0, over: 0, ends0to5: 0, ends6to15: 0, ends16to30: 0, refundable: 0 };
  const refunds = { asked: 0, paid: 0 };
  let refundablePaise = 0;
  let askedPaise = 0;
  let paidPaise = 0;
  let from: Date | null = null;
  let to: Date | null = null;

  for (const p of people) {
    const step = stepOf(p);
    for (const r of p.refunds) {
      refunds.asked += 1;
      askedPaise += r.amountPaise;
      if (r.paidOut) {
        refunds.paid += 1;
        paidPaise += r.amountPaise;
      }
    }
    if (step === 'banned') {
      jobSeekers.banned += 1;
      continue;
    }
    if (p.paid) {
      jobSeekers.paid.total += 1;
      if (p.paid.kind === 'first_part') jobSeekers.paid.firstPart += 1;
      else jobSeekers.paid.fullAtOnce += 1;
      if (p.paid.balancePaise > 0) jobSeekers.paid.balancePaid += 1;
    } else if (p.consentDoneAt) {
      jobSeekers.paymentNotPaid.total += 1;
      if (!p.paymentLink) jobSeekers.paymentNotPaid.linkNotSent += 1;
    } else jobSeekers.consentNotDone += 1;
    if (!p.paid) continue;

    // "In the pool": paid and active, not selected or working (the same meaning as `inPool`).
    if (p.status === 'active' && step !== 'selected' && step !== 'joined') {
      paidNow.total += 1;
      if (p.vacancies.count > 0) paidNow.withVacancy += 1;
      else paidNow.withoutVacancy += 1;
      if (bookedInterview(p)) paidNow.interviewBooked += 1;
    }
    if (step === 'selected') paidNow.selected += 1;
    if (step === 'joined') paidNow.joined += 1;
    if (step === 'paid_waiting_id') paidNow.waitingForId += 1;

    if (p.daysLeft !== null) {
      promise.running += 1;
      if (p.daysLeft <= 0) promise.over += 1;
      else if (p.daysLeft <= 5) promise.ends0to5 += 1;
      else if (p.daysLeft <= 15) promise.ends6to15 += 1;
      else promise.ends16to30 += 1;
      if (p.refundable) {
        promise.refundable += 1;
        refundablePaise += p.refundable.amountPaise;
        if (!from || p.refundable.from < from) from = p.refundable.from;
        if (!to || p.refundable.from > to) to = p.refundable.from;
      }
    }
  }
  return {
    jobSeekers,
    paidNow,
    promise: {
      ...promise,
      ...(money ? { refundablePaise } : {}),
      moneyBackFrom: from ? istDayKey(from) : null,
      moneyBackTo: to ? istDayKey(to) : null,
      refunds: { ...refunds, ...(money ? { askedPaise, paidPaise } : {}) },
    },
  };
}

export interface OpenVacancy {
  tradeSkill: string;
  /** Openings still to fill. */
  left: number;
  business: string;
}

/** By trade: who we have and what businesses have open now. A person is counted once in each of his trades. */
export function tradeLines(people: readonly Person[], vacancies: readonly OpenVacancy[], resolver: TradeResolver): TradeLine[] {
  const lines = new Map<string, TradeLine>();
  const line = (name: string) => {
    const key = resolver.key(name);
    let l = lines.get(key);
    if (!l) {
      l = { trade: resolver.resolve(name).trim(), jobSeekers: 0, paid: 0, vacancies: 0, peopleWanted: 0, hint: 'no_business' };
      lines.set(key, l);
    }
    return l;
  };
  for (const p of people) {
    const step = stepOf(p);
    if (step === 'banned') continue;
    const inPool = p.paid !== null && p.status === 'active' && step !== 'selected' && step !== 'joined';
    for (const l of new Set(p.trades.map(line))) {
      l.jobSeekers += 1;
      if (inPool) l.paid += 1;
    }
  }
  for (const v of vacancies) {
    const l = line(v.tradeSkill);
    l.vacancies += 1;
    l.peopleWanted += v.left;
  }
  for (const l of lines.values()) l.hint = l.vacancies === 0 ? 'no_business' : l.paid === 0 ? 'ask_to_pay' : 'book_now';
  return [...lines.values()].sort((a, b) => b.jobSeekers - a.jobSeekers || b.peopleWanted - a.peopleWanted || a.trade.localeCompare(b.trade, 'en-IN'));
}

// ----- filter choices with counts ----------------------------------------------------------------------------------

export function buildFacets(people: readonly Person[], resolver: TradeResolver, now: Date, listAreas: ReadonlyMap<string, string>, withBanned: boolean) {
  const counts = new Map<string, Map<string, number>>();
  const names = new Map<string, string>();
  const bump = (facet: string, key: string) => {
    const m = counts.get(facet) ?? new Map<string, number>();
    m.set(key, (m.get(key) ?? 0) + 1);
    counts.set(facet, m);
  };
  const shown = people.filter((p) => stepOf(p) !== 'banned');
  for (const p of shown) {
    const mine = optionsOf(p, stepOf(p), resolver, now);
    for (const [facet, keys] of Object.entries(mine)) for (const key of keys) bump(facet, key);
    for (const t of p.trades) names.set(`trade:${resolver.key(t)}`, resolver.resolve(t).trim());
    names.set(`handledBy:${p.handledBy?.id ?? 'nobody'}`, p.handledBy?.name ?? 'Nobody yet');
  }
  const options = (facet: string, fixed?: readonly string[]): FacetOption[] => {
    const m = counts.get(facet) ?? new Map<string, number>();
    const keys = fixed ?? [...m.keys()];
    const out = keys.map((key) => ({ key, ...(names.has(`${facet}:${key}`) ? { name: names.get(`${facet}:${key}`) } : {}), count: m.get(key) ?? 0 }));
    return fixed ? out : out.sort((a, b) => b.count - a.count || (a.name ?? a.key).localeCompare(b.name ?? b.key, 'en-IN'));
  };
  const step = options('step', STEPS.filter((s) => s !== 'banned'));
  if (withBanned) step.push({ key: 'banned', count: people.length - shown.length });
  return {
    total: shown.length,
    paid: options('paid', PAID_FILTERS),
    step,
    trade: options('trade'),
    areas: tallyAreas(shown.map((p) => [p.area, ...p.preferredAreas]), listAreas),
    handledBy: options('handledBy'),
    contact: options('contact', CONTACT_FILTERS),
    days: options('days', DAYS_FILTERS),
    hits: options('hits', HITS_FILTERS),
    salary: options('salary', SALARY_FILTERS),
    heardFrom: options('heardFrom'),
    language: options('language'),
    gender: options('gender'),
    age: options('age', AGE_FILTERS),
    travel: options('travel', TRAVEL_FILTERS),
    has: options('has', YES_FILTERS),
    attention: options('attention', ATTENTION_FILTERS),
  };
}
