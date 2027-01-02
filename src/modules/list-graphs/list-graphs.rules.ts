import { BadRequestException } from '@nestjs/common';
import { mobileLookupValues } from '../../common/phone/indian-mobile';
import { BALANCE_PAYMENT_TYPE } from '../../common/money/two-part-fee';
import { DAY_MS, istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { NOT_PAID_STATUSES } from '../ceo-portal/ceo-job-seekers.service';
import { makeTradeResolver, TradeResolver, TradeRow } from '../trade/related-trades';
import { LIVE_VACANCY_STATUSES } from '../vacancy/live-vacancy-count';

/**
 * Pure rules of the graph strips on the Job Seekers and Businesses pages (owner, 23 Dec 2026).
 * No database in here: the service reads rows, these functions count them, so every number is
 * testable. Every meaning is written in docs of the plan (plan-graphs-2026-12-23.md, section 1).
 */

export type GraphDays = 14 | 30;
export const TOP_TRADES = 8;

/** `days` of the query: missing = 14; 14 or 30; anything else is a 400. */
export function parseDays(value: unknown): GraphDays {
  if (value === undefined || value === null || value === '') return 14;
  if (Array.isArray(value)) throw new BadRequestException('days is 14 or 30');
  const text = String(value).trim();
  if (text === '14') return 14;
  if (text === '30') return 30;
  throw new BadRequestException('days is 14 or 30');
}

export interface GraphRange {
  days: GraphDays;
  fromDay: string;
  toDay: string;
  /** 00:00 IST of the first day. */
  from: Date;
  /** Now: today is a part day. */
  to: Date;
  /** Every IST day, oldest first, today last. Always `days` entries. */
  dayList: string[];
}

/** The last `days` IST days including today (plan 1.1). */
export function graphRange(now: Date, days: GraphDays): GraphRange {
  const toDay = istDayKey(now);
  const todayStart = istStartOfDay(toDay).getTime();
  const dayList: string[] = [];
  for (let i = days - 1; i >= 0; i--) dayList.push(istDayKey(new Date(todayStart - i * DAY_MS)));
  const fromDay = dayList[0];
  return { days, fromDay, toDay, from: istStartOfDay(fromDay), to: now, dayList };
}

/** The mobile numbers the owner wants left out of every graph (env GRAPHS_LEAVE_OUT_PHONES, a comma list; default none). */
export function leaveOutPhones(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.GRAPHS_LEAVE_OUT_PHONES ?? '';
  const values = raw
    .split(/[,;\s]+/)
    .map((v) => v.trim())
    .filter(Boolean)
    .flatMap((v) => mobileLookupValues(v));
  return [...new Set(values)];
}

/** How long a finished answer is kept (env LIST_GRAPHS_CACHE_SECONDS; default 60, 0 = off). */
export function cacheSeconds(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.LIST_GRAPHS_CACHE_SECONDS;
  if (raw === undefined || raw.trim() === '') return 60;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 60;
}

// ----- counting helpers -------------------------------------------------------------------------------------------

function inRange(at: Date | null | undefined, range: GraphRange): at is Date {
  return !!at && at.getTime() >= range.from.getTime() && at.getTime() <= range.to.getTime();
}

function countByDay(range: GraphRange, instants: ReadonlyArray<Date | null | undefined>): Map<string, number> {
  const out = new Map<string, number>(range.dayList.map((d) => [d, 0] as [string, number]));
  for (const at of instants) {
    if (!inRange(at, range)) continue;
    const key = istDayKey(at);
    if (out.has(key)) out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

function sumByDay(range: GraphRange, rows: ReadonlyArray<{ at: Date | null | undefined; value: number }>): Map<string, number> {
  const out = new Map<string, number>(range.dayList.map((d) => [d, 0] as [string, number]));
  for (const row of rows) {
    if (!inRange(row.at, range)) continue;
    const key = istDayKey(row.at);
    if (out.has(key)) out.set(key, (out.get(key) ?? 0) + row.value);
  }
  return out;
}

// ----- trade grouping ---------------------------------------------------------------------------------------------

/** Where a job seeker stands now (plan 1.3): the four parts of a trade bar. */
export type SeekerStage = 'notPaid' | 'paid' | 'placed' | 'ended';

const ENDED_STAGE_STATUSES = ['deactivated', 'closed', 'refunded'];

export function seekerStage(status: string): SeekerStage {
  if (NOT_PAID_STATUSES.includes(status)) return 'notPaid';
  if (status === 'placed') return 'placed';
  if (ENDED_STAGE_STATUSES.includes(status)) return 'ended';
  // paid_waiting_id, active, paused (and any status added later): paid, looking.
  return 'paid';
}

export interface StageCounts {
  people: number;
  notPaid: number;
  paid: number;
  placed: number;
  ended: number;
}

function emptyStages(): StageCounts {
  return { people: 0, notPaid: 0, paid: 0, placed: 0, ended: 0 };
}

function addPerson(into: StageCounts, stage: SeekerStage): void {
  into.people += 1;
  into[stage] += 1;
}

export interface SeekerRow {
  id: string;
  status: string;
  createdAt: Date;
  /** The names of his trades, as stored. */
  trades: readonly string[];
}

export interface TradeBar extends StageCounts {
  trade: string;
  listed: boolean;
}

export interface OtherSeekerTrades extends StageCounts {
  trades: number;
}

const byPeopleThenName = (a: { people: number; trade: string }, b: { people: number; trade: string }) =>
  b.people - a.people || a.trade.localeCompare(b.trade, 'en-IN') || (a.trade < b.trade ? -1 : a.trade > b.trade ? 1 : 0);

const listedKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN');

/** A name as shown: ends trimmed, inner runs of spaces made one. Display only: nothing stored changes. */
const tidyName = (name: string) => name.trim().replace(/\s+/g, ' ');

/**
 * The one spelling shown for a trade that someone typed, when the same trade was typed several ways that differ only in
 * capitals or spaces ("plumber", "Plumber ", "PLUMBER"): the one typed most often; on a tie one that starts with a capital,
 * then the first in A to Z. A trade on the list always shows its listed name.
 */
export function displaySpelling(spellings: ReadonlyMap<string, number>): string {
  const ranked = [...spellings.entries()].sort(
    (a, b) =>
      b[1] - a[1] ||
      Number(/^\p{Lu}/u.test(b[0])) - Number(/^\p{Lu}/u.test(a[0])) ||
      (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
  );
  return ranked[0]?.[0] ?? '';
}

/**
 * Every job seeker not left out, grouped by the canonical trade. A person is counted once in every trade he holds
 * (two of his trades that mean the same listed trade count once); a person with no trade goes to `noTradeBar`.
 */
export function seekerTradeBars(seekers: readonly SeekerRow[], tradeRows: readonly TradeRow[]) {
  const resolver: TradeResolver = makeTradeResolver(tradeRows);
  const listed = new Set(tradeRows.map((t) => listedKey(t.name)));
  const bars = new Map<string, TradeBar>();
  const spellings = new Map<string, Map<string, number>>();
  const noTradeBar = emptyStages();
  const totals = { ...emptyStages(), noTrade: 0 };
  for (const seeker of seekers) {
    const stage = seekerStage(seeker.status);
    addPerson(totals, stage);
    const seen = new Set<string>();
    for (const name of seeker.trades) {
      if (!name || !name.trim()) continue;
      const key = resolver.key(name);
      if (seen.has(key)) continue;
      seen.add(key);
      let bar = bars.get(key);
      if (!bar) {
        bar = { trade: resolver.resolve(name), listed: listed.has(key), ...emptyStages() };
        bars.set(key, bar);
      }
      if (!bar.listed) {
        const typed = tidyName(resolver.resolve(name));
        const counts = spellings.get(key) ?? new Map<string, number>();
        counts.set(typed, (counts.get(typed) ?? 0) + 1);
        spellings.set(key, counts);
      }
      addPerson(bar, stage);
    }
    if (seen.size === 0) {
      totals.noTrade += 1;
      addPerson(noTradeBar, stage);
    }
  }
  // A typed trade shows as one tidy name even when it was typed with different capitals or spaces.
  for (const [key, bar] of bars) {
    const counts = spellings.get(key);
    if (counts && !bar.listed) bar.trade = displaySpelling(counts);
  }
  const sorted = [...bars.values()].sort(byPeopleThenName);
  const top = sorted.slice(0, TOP_TRADES);
  const rest = sorted.slice(TOP_TRADES);
  let other: OtherSeekerTrades | null = null;
  if (rest.length) {
    other = { trades: rest.length, ...emptyStages() };
    for (const bar of rest) {
      other.people += bar.people;
      other.notPaid += bar.notPaid;
      other.paid += bar.paid;
      other.placed += bar.placed;
      other.ended += bar.ended;
    }
  }
  return { totals, byTrade: top, otherTrades: other, allTrades: sorted, noTradeBar: totals.noTrade > 0 ? noTradeBar : null };
}

// ----- job seeker payments ------------------------------------------------------------------------------------------

export type SeekerPaymentKind = 'first_part' | 'full' | 'balance' | 'again';
export const SEEKER_PAYMENT_KINDS: readonly SeekerPaymentKind[] = ['first_part', 'full', 'balance', 'again'];
/** The payment types of a job seeker that the strip counts. */
export const SEEKER_PAYMENT_TYPES = ['activation', 'reactivation', BALANCE_PAYMENT_TYPE];

export interface SeekerPaymentRow {
  type: string;
  amount: number;
  expectedAmountPaise: number | null;
  /** The day it was received: confirmedAt, else paidAt. */
  at: Date | null;
  jobSeekerId: string | null;
}

/** Kind of one received payment; null for anything the strip does not count (a Rs 0 row, another type). */
export function seekerPaymentKind(p: { type: string; amount: number; expectedAmountPaise?: number | null }, firstPaymentPrices: readonly number[]): SeekerPaymentKind | null {
  if (!(p.amount > 0)) return null;
  if (p.type === 'activation') return firstPaymentPrices.includes(p.amount) || firstPaymentPrices.includes(p.expectedAmountPaise ?? -1) ? 'first_part' : 'full';
  if (p.type === 'reactivation') return 'again';
  if (p.type === BALANCE_PAYMENT_TYPE) return 'balance';
  return null;
}

/** "Paid" for a person: the Rs 99 (or full) activation or a paid-again payment; the balance never counts him twice. */
const isPersonPaid = (kind: SeekerPaymentKind | null) => kind === 'first_part' || kind === 'full' || kind === 'again';

export interface JobSeekerGraphs {
  generatedAt: string;
  days: GraphDays;
  range: { fromDay: string; toDay: string };
  showsMoney: boolean;
  totals: { people: number; notPaid: number; paid: number; placed: number; ended: number; noTrade: number };
  inRange: { registered: number; paidPeople: number; joined: number; paymentsCount: number; receivedPaise?: number };
  daily: Array<{ day: string; registered: number; paidPeople: number; paymentsCount: number; receivedPaise?: number }>;
  /** The 8 biggest trades. Kept for older screens; the page now reads `allTrades`. */
  byTrade: TradeBar[];
  /** Everything after the 8 biggest, added together. Kept for older screens; no longer shown. */
  otherTrades: OtherSeekerTrades | null;
  /** Every trade by name with its people, biggest first (a typed trade shows its typed name). Added 27 Dec 2026. */
  allTrades: TradeBar[];
  /** The "No trade set" bar, split like the others (an addition to the plan's shape; null when nobody is without a trade). */
  noTradeBar: StageCounts | null;
  paymentKinds: Array<{ kind: SeekerPaymentKind; paymentsCount: number; receivedPaise?: number }>;
  truncated?: true;
}

export interface JobSeekerGraphInput {
  now: Date;
  days: GraphDays;
  money: boolean;
  tradeRows: readonly TradeRow[];
  seekers: readonly SeekerRow[];
  payments: readonly SeekerPaymentRow[];
  /** PricingPolicy first-payment prices (firstPaymentPrices). */
  firstPaymentPrices: readonly number[];
  /** Job seekers (one id each time) whose placement has a joining date in the range. */
  joinedSeekerIds: readonly string[];
}

export function buildJobSeekerGraphs(input: JobSeekerGraphInput): JobSeekerGraphs {
  const { money } = input;
  const range = graphRange(input.now, input.days);
  const { totals, byTrade, otherTrades, allTrades, noTradeBar } = seekerTradeBars(input.seekers, input.tradeRows);

  const registered = countByDay(range, input.seekers.map((s) => s.createdAt));

  const counted = input.payments
    .map((p) => ({ ...p, kind: seekerPaymentKind(p, input.firstPaymentPrices) }))
    .filter((p) => p.kind !== null && inRange(p.at, range)) as Array<SeekerPaymentRow & { kind: SeekerPaymentKind; at: Date }>;
  const paymentsByDay = countByDay(range, counted.map((p) => p.at));
  const receivedByDay = money ? sumByDay(range, counted.map((p) => ({ at: p.at, value: p.amount }))) : null;
  const paidPeopleByDay = new Map<string, Set<string>>(range.dayList.map((d) => [d, new Set<string>()] as [string, Set<string>]));
  const paidPeopleAll = new Set<string>();
  for (const p of counted) {
    if (!isPersonPaid(p.kind) || !p.jobSeekerId) continue;
    paidPeopleByDay.get(istDayKey(p.at))?.add(p.jobSeekerId);
    paidPeopleAll.add(p.jobSeekerId);
  }

  const daily = range.dayList.map((day) => {
    const row: JobSeekerGraphs['daily'][number] = {
      day,
      registered: registered.get(day) ?? 0,
      paidPeople: paidPeopleByDay.get(day)?.size ?? 0,
      paymentsCount: paymentsByDay.get(day) ?? 0,
    };
    if (receivedByDay) row.receivedPaise = receivedByDay.get(day) ?? 0;
    return row;
  });

  const paymentKinds = SEEKER_PAYMENT_KINDS.map((kind) => {
    const rows = counted.filter((p) => p.kind === kind);
    const item: JobSeekerGraphs['paymentKinds'][number] = { kind, paymentsCount: rows.length };
    if (money) item.receivedPaise = rows.reduce((sum, p) => sum + p.amount, 0);
    return item;
  });

  const inRangeTotals: JobSeekerGraphs['inRange'] = {
    registered: daily.reduce((s, d) => s + d.registered, 0),
    paidPeople: paidPeopleAll.size,
    joined: new Set(input.joinedSeekerIds).size,
    paymentsCount: counted.length,
  };
  if (money) inRangeTotals.receivedPaise = counted.reduce((s, p) => s + p.amount, 0);

  return {
    generatedAt: input.now.toISOString(),
    days: input.days,
    range: { fromDay: range.fromDay, toDay: range.toDay },
    showsMoney: money,
    totals,
    inRange: inRangeTotals,
    daily,
    byTrade,
    otherTrades,
    allTrades,
    noTradeBar,
    paymentKinds,
  };
}

// ----- businesses ---------------------------------------------------------------------------------------------------

export type BusinessPaymentKind = 'first_hire' | 'placement' | 'guarantee' | 'other';
export const BUSINESS_PAYMENT_KINDS: readonly BusinessPaymentKind[] = ['first_hire', 'placement', 'guarantee', 'other'];

/** Kind of one received business payment; null for a Rs 0 row or a type the strip does not count. */
export function businessPaymentKind(p: { type: string; amount: number }): BusinessPaymentKind | null {
  if (!(p.amount > 0)) return null;
  switch (p.type) {
    case 'first_hire_fee':
      return 'first_hire';
    case 'placement_fee':
      return 'placement';
    case 'guarantee_upgrade':
      return 'guarantee';
    case 'replacement_upgrade':
    case 'position_fee':
    case 'bypass_charge':
      return 'other';
    default:
      return null;
  }
}

/** A business counts once, on the day of its first signature. */
export function firstSignatures(rows: ReadonlyArray<{ businessId: string; signedAt: Date }>): Date[] {
  const first = new Map<string, Date>();
  for (const row of rows) {
    const had = first.get(row.businessId);
    if (!had || row.signedAt.getTime() < had.getTime()) first.set(row.businessId, row.signedAt);
  }
  return [...first.values()];
}

export interface VacancyRow {
  createdAt: Date;
  status: string;
  headcount: number;
  tradeSkill: string;
  replacementForPlacementId: string | null;
}

export interface BusinessPaymentRow {
  type: string;
  amount: number;
  at: Date | null;
  /** The payment's business, else its placement's business. */
  businessId: string | null;
}

export interface VacancyTradeBar {
  trade: string;
  vacancies: number;
  openings: number;
  openOpenings: number;
  waitingOpenings: number;
}

export interface OtherVacancyTrades {
  trades: number;
  vacancies: number;
  openings: number;
  openOpenings: number;
  waitingOpenings: number;
}

export interface BusinessGraphs {
  generatedAt: string;
  days: GraphDays;
  range: { fromDay: string; toDay: string };
  showsMoney: boolean;
  inRange: { added: number; signed: number; vacancies: number; openings: number; paymentsCount: number; businessesPaid: number; receivedPaise?: number };
  daily: Array<{ day: string; added: number; signed: number; vacancies: number; openings: number; paymentsCount: number; receivedPaise?: number }>;
  /** The 8 biggest trades. Kept for older screens; the page now reads `allVacanciesByTrade`. */
  vacanciesByTrade: VacancyTradeBar[];
  /** Everything after the 8 biggest, added together. Kept for older screens; no longer shown. */
  otherTrades: OtherVacancyTrades | null;
  /** Every trade that has a live vacancy, by name, biggest first (a typed trade shows its typed name). Added 27 Dec 2026. */
  allVacanciesByTrade: VacancyTradeBar[];
  paymentKinds: Array<{ kind: BusinessPaymentKind; paymentsCount: number; receivedPaise?: number }>;
  truncated?: true;
}

export interface BusinessGraphInput {
  now: Date;
  days: GraphDays;
  money: boolean;
  tradeRows: readonly TradeRow[];
  /** createdAt of every business saved in the range. */
  addedAt: readonly Date[];
  /** The first signature of every business (one date each, see firstSignatures). */
  firstSignedAt: readonly Date[];
  /** Vacancies created in the range or still live. */
  vacancies: readonly VacancyRow[];
  payments: readonly BusinessPaymentRow[];
}

export function buildBusinessGraphs(input: BusinessGraphInput): BusinessGraphs {
  const { money } = input;
  const range = graphRange(input.now, input.days);
  const resolver = makeTradeResolver(input.tradeRows);

  const added = countByDay(range, input.addedAt);
  const signed = countByDay(range, input.firstSignedAt);

  // Vacancies added per day: not cancelled, not a replacement (a replacement is not new demand).
  const fresh = input.vacancies.filter((v) => v.status !== 'cancelled' && !v.replacementForPlacementId && inRange(v.createdAt, range));
  const vacanciesByDay = countByDay(range, fresh.map((v) => v.createdAt));
  const openingsByDay = sumByDay(range, fresh.map((v) => ({ at: v.createdAt, value: Math.max(0, v.headcount) })));

  const counted = input.payments
    .map((p) => ({ ...p, kind: businessPaymentKind(p) }))
    .filter((p) => p.kind !== null && inRange(p.at, range)) as Array<BusinessPaymentRow & { kind: BusinessPaymentKind; at: Date }>;
  const paymentsByDay = countByDay(range, counted.map((p) => p.at));
  const receivedByDay = money ? sumByDay(range, counted.map((p) => ({ at: p.at, value: p.amount }))) : null;

  const daily = range.dayList.map((day) => {
    const row: BusinessGraphs['daily'][number] = {
      day,
      added: added.get(day) ?? 0,
      signed: signed.get(day) ?? 0,
      vacancies: vacanciesByDay.get(day) ?? 0,
      openings: openingsByDay.get(day) ?? 0,
      paymentsCount: paymentsByDay.get(day) ?? 0,
    };
    if (receivedByDay) row.receivedPaise = receivedByDay.get(day) ?? 0;
    return row;
  });

  // Live vacancies right now, by canonical trade, as openings (headcount).
  const bars = new Map<string, VacancyTradeBar>();
  const listedKeys = new Set(input.tradeRows.map((t) => listedKey(t.name)));
  const spellings = new Map<string, Map<string, number>>();
  for (const v of input.vacancies) {
    if (!LIVE_VACANCY_STATUSES.includes(v.status)) continue;
    const key = resolver.key(v.tradeSkill);
    let bar = bars.get(key);
    if (!bar) {
      bar = { trade: resolver.resolve(v.tradeSkill), vacancies: 0, openings: 0, openOpenings: 0, waitingOpenings: 0 };
      bars.set(key, bar);
    }
    if (!listedKeys.has(key)) {
      const typed = tidyName(resolver.resolve(v.tradeSkill));
      const counts = spellings.get(key) ?? new Map<string, number>();
      counts.set(typed, (counts.get(typed) ?? 0) + 1);
      spellings.set(key, counts);
    }
    const openings = Math.max(0, v.headcount);
    bar.vacancies += 1;
    bar.openings += openings;
    if (v.status === 'open') bar.openOpenings += openings;
    else bar.waitingOpenings += openings;
  }
  for (const [key, bar] of bars) {
    const counts = spellings.get(key);
    if (counts) bar.trade = displaySpelling(counts);
  }
  const sorted = [...bars.values()].sort((a, b) => b.openings - a.openings || a.trade.localeCompare(b.trade, 'en-IN') || (a.trade < b.trade ? -1 : a.trade > b.trade ? 1 : 0));
  const top = sorted.slice(0, TOP_TRADES);
  const rest = sorted.slice(TOP_TRADES);
  let other: OtherVacancyTrades | null = null;
  if (rest.length) {
    other = { trades: rest.length, vacancies: 0, openings: 0, openOpenings: 0, waitingOpenings: 0 };
    for (const bar of rest) {
      other.vacancies += bar.vacancies;
      other.openings += bar.openings;
      other.openOpenings += bar.openOpenings;
      other.waitingOpenings += bar.waitingOpenings;
    }
  }

  const paymentKinds = BUSINESS_PAYMENT_KINDS.map((kind) => {
    const rows = counted.filter((p) => p.kind === kind);
    const item: BusinessGraphs['paymentKinds'][number] = { kind, paymentsCount: rows.length };
    if (money) item.receivedPaise = rows.reduce((sum, p) => sum + p.amount, 0);
    return item;
  });

  const inRangeTotals: BusinessGraphs['inRange'] = {
    added: daily.reduce((s, d) => s + d.added, 0),
    signed: daily.reduce((s, d) => s + d.signed, 0),
    vacancies: daily.reduce((s, d) => s + d.vacancies, 0),
    openings: daily.reduce((s, d) => s + d.openings, 0),
    paymentsCount: counted.length,
    businessesPaid: new Set(counted.map((p) => p.businessId).filter((id): id is string => !!id)).size,
  };
  if (money) inRangeTotals.receivedPaise = counted.reduce((s, p) => s + p.amount, 0);

  return {
    generatedAt: input.now.toISOString(),
    days: input.days,
    range: { fromDay: range.fromDay, toDay: range.toDay },
    showsMoney: money,
    inRange: inRangeTotals,
    daily,
    vacanciesByTrade: top,
    otherTrades: other,
    allVacanciesByTrade: sorted,
    paymentKinds,
  };
}
