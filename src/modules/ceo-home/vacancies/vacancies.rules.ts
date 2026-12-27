/**
 * Home section 4 "Businesses, vacancies and matching" (owner, 28 Dec 2026). Everything here is "right now" and pure: the read
 * service hands in the records, these functions answer the states, clocks, tiles, chips, filter counts and footer.
 */
import { HomeFees } from './home-fees';
import { addDays, daysBetween, istDay } from './ist-days';

export interface PaymentIn {
  status: string;
  amount: number;
  method: string | null;
  confirmedBy: string | null;
  createdAt: Date;
  paidAt: Date | null;
  confirmedAt: Date | null;
}

export interface BusinessIn {
  id: string;
  code: string;
  name: string;
  city: string;
  locality: string | null;
  agentName: string | null;
  firstHirePlan: string | null;
  firstHirePaidAt: Date | null;
  firstHirePaidOutside: boolean;
  firstHireFeePaise: number | null;
  signed: boolean;
  /** `first_hire_fee` payments of this business, any status. */
  payments: PaymentIn[];
  /** A `first_hire_unfilled` refund that was not turned down. */
  refunded: boolean;
  /** Placements that took the ₹499 as a credit. */
  creditedHires: number;
  /** A candidate was selected (a placement that was not cancelled): the refund clock is over. */
  anySelection: boolean;
  /** Not selected results recorded after the ₹499 was paid. */
  turnDowns: number;
}

export type VacancyState = 'ready' | 'stuck';
export type StuckReason = 'agreement_not_signed' | 'owner_not_confirmed';

export interface Counts {
  interviews: number;
  selected: number;
  joined: number;
}

export interface VacancyIn {
  id: string;
  code: string;
  businessId: string;
  title: string;
  status: string;
  headcount: number;
  placed: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  createdAt: Date;
  addedBy: string | null;
  pool: { sameWork: number; paid: number };
  counts: Counts;
}

export interface Rules {
  refundDays: number;
  turnDownLimit: number;
  firstHirePaise: number;
  receivedStatuses: readonly string[];
}

/** Payments that will not bring money in any more. */
export const DEAD_PAYMENT_STATUSES: readonly string[] = ['failed', 'rejected', 'cancelled', 'reversed', 'expired'];

export function homeVacancyState(signed: boolean, status: string): { state: VacancyState; stuckReason: StuckReason | null } {
  if (!signed) return { state: 'stuck', stuckReason: 'agreement_not_signed' };
  if (status !== 'open') return { state: 'stuck', stuckReason: 'owner_not_confirmed' };
  return { state: 'ready', stuckReason: null };
}

export interface FirstHire {
  state: 'paid' | 'link_sent' | 'not_paid' | 'at_selection';
  paidAt: string | null;
  enteredByHand: boolean;
  /** The money was given back (no one selected in time). */
  refunded: boolean;
  linkSentAt: string | null;
  amountPaise: number;
  /** How many people the money received pays for (0 when refunded or not paid). */
  coversPeople: number;
  /** The 15-day clock; null when there is none (not paid, recorded outside, a candidate selected, refunded). */
  clock: { daysLeft: number; days: number; endsOn: string; goesBack: boolean } | null;
}

export function firstHireOf(b: BusinessIn, rules: Rules, now: Date): FirstHire {
  const received = b.payments.filter((p) => rules.receivedStatuses.includes(p.status));
  const receivedPaise = received.reduce((sum, p) => sum + p.amount, 0);
  const amountPaise = receivedPaise || (b.firstHireFeePaise ?? rules.firstHirePaise);
  const none = { paidAt: null, enteredByHand: false, refunded: b.refunded, linkSentAt: null, amountPaise, coversPeople: 0, clock: null };
  if (b.firstHirePaidAt || received.length) {
    const times = received.map((p) => (p.paidAt ?? p.confirmedAt ?? p.createdAt).getTime());
    const paidAt = b.firstHirePaidAt ?? new Date(Math.min(...times));
    const outside = b.firstHirePaidOutside || received.some((p) => p.confirmedBy === 'recorded_outside');
    const enteredByHand = outside || received.some((p) => p.confirmedBy === 'finance_manual' && p.method !== 'upi_direct');
    const coversPeople = b.refunded ? 0 : Math.max(0, Math.max(received.length, 1) - b.creditedHires);
    let clock: FirstHire['clock'] = null;
    if (!outside && !b.refunded && !b.anySelection) {
      const endsOn = addDays(istDay(paidAt), rules.refundDays);
      clock = { endsOn, days: rules.refundDays, daysLeft: Math.max(0, daysBetween(istDay(now), endsOn)), goesBack: b.turnDowns < rules.turnDownLimit };
    }
    return { ...none, state: 'paid', paidAt: paidAt.toISOString(), enteredByHand, coversPeople, clock };
  }
  const link = b.payments
    .filter((p) => !DEAD_PAYMENT_STATUSES.includes(p.status))
    .sort((a, z) => z.createdAt.getTime() - a.createdAt.getTime())[0];
  if (link) return { ...none, state: 'link_sent', linkSentAt: link.createdAt.toISOString() };
  return { ...none, state: b.firstHirePlan === 'full_at_selection' ? 'at_selection' : 'not_paid' };
}

export const peopleNeeded = (v: Pick<VacancyIn, 'headcount' | 'placed'>): number => Math.max(0, Math.max(1, v.headcount) - v.placed);

/** Each ₹499 pays for one person: the confirmed vacancies first, oldest first, never more than a vacancy needs. */
export function coverPeople(people: number, vacancies: ReadonlyArray<VacancyIn>): Map<string, number> {
  const order = [...vacancies].sort(
    (a, z) => Number(z.status === 'open') - Number(a.status === 'open') || a.createdAt.getTime() - z.createdAt.getTime() || a.code.localeCompare(z.code),
  );
  const covered = new Map<string, number>();
  let left = people;
  for (const v of order) {
    const take = Math.min(left, peopleNeeded(v));
    covered.set(v.id, take);
    left -= take;
  }
  return covered;
}

export type PaymentKey = 'all' | 'partly' | 'other_paid' | 'started' | 'none';
export type OpenForKey = 'd0_2' | 'd3_4' | 'd5_6' | 'd7_13' | 'd14p';
export type SeekersKey = 'paid' | 'nonePaid' | 'nobody';
export type NeedKey = '1' | '2_5' | '6p';
export type StageKey = 'none' | 'booked' | 'selected' | 'joined';

export interface VacancyKeys {
  status: 'ready' | 'not_signed' | 'not_confirmed';
  payment: PaymentKey;
  paidNoInterview: boolean;
  openFor: OpenForKey;
  seekers: SeekersKey;
  area: 'bengaluru' | 'outside';
  city: string | null;
  trade: string;
  need: NeedKey;
  stage: StageKey;
  agent: string | null;
  addedBy: string | null;
}

export type VacancyNext = 'sign' | 'confirm' | 'find_people' | 'book' | 'ask_to_pay';

export interface VacancyRow {
  id: string;
  code: string;
  title: string;
  state: VacancyState;
  stuckReason: StuckReason | null;
  paid: number;
  notPaid: number;
  people: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  openDays: number;
  pool: { sameWork: number; paid: number };
  counts: Counts;
  next: { kind: VacancyNext; count: number };
  keys: VacancyKeys;
}

export type BusinessNext =
  | 'no_vacancy_paid'
  | 'no_vacancy_signed'
  | 'no_vacancy_unsigned'
  | 'sign_paid'
  | 'sign'
  | 'confirm'
  | 'book'
  | 'book_partly'
  | 'get_paid_then_book'
  | 'send_link';

export type GroupKey = 'paid' | 'link' | 'signed' | 'unsigned_vacancy' | 'unsigned_none';

export interface BusinessRow {
  id: string;
  code: string;
  name: string;
  area: string;
  group: GroupKey;
  signed: boolean;
  canSend: 'ready' | 'stuck' | 'no_vacancy';
  stuckReason: StuckReason | null;
  plan: string | null;
  firstHire: Omit<FirstHire, 'coversPeople'> & { covers: Array<{ vacancyCode: string; title: string; paid: number; of: number }> };
  people: number;
  works: Array<{ title: string; people: number }>;
  counts: Counts;
  next: { kind: BusinessNext; date: string | null; title: string | null; paid: number; of: number };
  vacancies: VacancyRow[];
}

export const inBengaluru = (city: string): boolean => /^\s*(bengaluru|bangalore)\b/i.test(city);

const openForKey = (days: number): OpenForKey => (days <= 2 ? 'd0_2' : days <= 4 ? 'd3_4' : days <= 6 ? 'd5_6' : days <= 13 ? 'd7_13' : 'd14p');

function businessRow(b: BusinessIn, mine: VacancyIn[], rules: Rules, now: Date): BusinessRow {
  const { coversPeople, ...hire } = firstHireOf(b, rules, now);
  const covered = coverPeople(coversPeople, mine);
  const bengaluru = inBengaluru(b.city);
  const vacancies: VacancyRow[] = [...mine]
    .sort((a, z) => (covered.get(z.id) ?? 0) - (covered.get(a.id) ?? 0) || a.createdAt.getTime() - z.createdAt.getTime() || a.code.localeCompare(z.code))
    .map((v) => {
      const { state, stuckReason } = homeVacancyState(b.signed, v.status);
      const people = peopleNeeded(v);
      const paid = covered.get(v.id) ?? 0;
      const openDays = Math.max(0, daysBetween(istDay(v.createdAt), istDay(now)));
      const toAsk = v.pool.sameWork - v.pool.paid;
      const kind: VacancyNext =
        stuckReason === 'agreement_not_signed' ? 'sign'
        : stuckReason === 'owner_not_confirmed' ? 'confirm'
        : v.pool.sameWork === 0 ? 'find_people'
        : v.pool.paid > 0 ? 'book'
        : 'ask_to_pay';
      const payment: PaymentKey =
        paid >= people ? 'all' : paid > 0 ? 'partly' : coversPeople > 0 ? 'other_paid' : hire.state === 'link_sent' ? 'started' : 'none';
      const keys: VacancyKeys = {
        status: stuckReason === null ? 'ready' : stuckReason === 'agreement_not_signed' ? 'not_signed' : 'not_confirmed',
        payment,
        paidNoInterview: paid > 0 && v.counts.interviews === 0,
        openFor: openForKey(openDays),
        seekers: v.pool.paid > 0 ? 'paid' : v.pool.sameWork > 0 ? 'nonePaid' : 'nobody',
        area: bengaluru ? 'bengaluru' : 'outside',
        city: bengaluru ? null : b.city.trim(),
        trade: v.title,
        need: people === 1 ? '1' : people <= 5 ? '2_5' : '6p',
        stage: v.counts.joined ? 'joined' : v.counts.selected ? 'selected' : v.counts.interviews ? 'booked' : 'none',
        agent: b.agentName,
        addedBy: v.addedBy,
      };
      return {
        id: v.id, code: v.code, title: v.title, state, stuckReason, paid, notPaid: people - paid, people,
        salaryMinPaise: v.salaryMinPaise, salaryMaxPaise: v.salaryMaxPaise, salaryPeriod: v.salaryPeriod,
        openDays, pool: v.pool, counts: v.counts, next: { kind, count: toAsk }, keys,
      };
    });

  const paidMoney = hire.state === 'paid' && !b.refunded;
  const group: GroupKey = paidMoney ? 'paid' : hire.state === 'link_sent' ? 'link' : b.signed ? 'signed' : mine.length ? 'unsigned_vacancy' : 'unsigned_none';
  const canSend = !vacancies.length ? 'no_vacancy' : vacancies.some((v) => v.state === 'ready') ? 'ready' : 'stuck';
  const stuckReason: StuckReason | null = canSend !== 'stuck' ? null : b.signed ? 'owner_not_confirmed' : 'agreement_not_signed';
  const partly = vacancies.find((v) => v.keys.payment === 'partly');
  const next: BusinessRow['next'] = { kind: 'send_link', date: null, title: null, paid: 0, of: 0 };
  if (!vacancies.length) {
    next.kind = paidMoney ? 'no_vacancy_paid' : b.signed ? 'no_vacancy_signed' : 'no_vacancy_unsigned';
    next.date = paidMoney && hire.clock?.goesBack ? hire.clock.endsOn : null;
  } else if (!b.signed) next.kind = paidMoney ? 'sign_paid' : 'sign';
  else if (canSend === 'stuck') next.kind = 'confirm';
  else if (paidMoney && partly) Object.assign(next, { kind: 'book_partly', title: partly.title, paid: partly.paid, of: partly.people });
  else if (paidMoney || hire.state === 'at_selection') next.kind = 'book';
  else if (hire.state === 'link_sent') next.kind = 'get_paid_then_book';

  const works = new Map<string, number>();
  for (const v of vacancies) works.set(v.title, (works.get(v.title) ?? 0) + v.people);
  const sum = (key: keyof Counts) => vacancies.reduce((total, v) => total + v.counts[key], 0);
  return {
    id: b.id, code: b.code, name: b.name, area: b.locality?.trim() || b.city, group, signed: b.signed, canSend, stuckReason, plan: b.firstHirePlan,
    firstHire: {
      ...hire,
      covers: vacancies.filter((v) => v.paid > 0).map((v) => ({ vacancyCode: v.code, title: v.title, paid: v.paid, of: v.people })),
    },
    people: vacancies.reduce((total, v) => total + v.people, 0),
    works: [...works].map(([title, people]) => ({ title, people })).sort((a, z) => z.people - a.people || a.title.localeCompare(z.title)),
    counts: { interviews: sum('interviews'), selected: sum('selected'), joined: sum('joined') },
    next,
    vacancies,
  };
}

const GROUPS: readonly GroupKey[] = ['paid', 'link', 'signed', 'unsigned_vacancy', 'unsigned_none'];

/** Paid first (longest paid first), then link sent, signed, and the unsigned ones; inside a group the longest waiting first. */
export function businessRows(businesses: BusinessIn[], vacancies: VacancyIn[], rules: Rules, now: Date): BusinessRow[] {
  const byBusiness = new Map<string, VacancyIn[]>();
  for (const v of vacancies) if (peopleNeeded(v) > 0) byBusiness.set(v.businessId, [...(byBusiness.get(v.businessId) ?? []), v]);
  const waitingSince = (r: BusinessRow): string =>
    (r.group === 'paid' ? r.firstHire.paidAt : r.group === 'link' ? r.firstHire.linkSentAt : null) ??
    ((byBusiness.get(r.id) ?? []).map((v) => v.createdAt.toISOString()).sort()[0] || '9999');
  return businesses
    .map((b) => businessRow(b, byBusiness.get(b.id) ?? [], rules, now))
    .sort((a, z) => GROUPS.indexOf(a.group) - GROUPS.indexOf(z.group) || waitingSince(a).localeCompare(waitingSince(z)) || a.name.localeCompare(z.name));
}

export interface Size {
  count: number;
  people: number;
}

const size = (rows: VacancyRow[]): Size => ({ count: rows.length, people: rows.reduce((total, v) => total + v.people, 0) });

/** Which job seekers fit which vacancy (same work, pay, area and shift, nothing to ask), with whether they have paid. */
export interface Fit {
  seekerId: string;
  paid: boolean;
  vacancyId: string;
}

export function tilesOf(rows: BusinessRow[], fits: Fit[]) {
  const all = rows.flatMap((b) => b.vacancies.map((v) => ({ ...v, businessId: b.id, group: b.group })));
  const stuck = all.filter((v) => v.state === 'stuck');
  const notSigned = all.filter((v) => v.stuckReason === 'agreement_not_signed');
  const byNeed = new Map<number, number>();
  for (const v of all) byNeed.set(v.people, (byNeed.get(v.people) ?? 0) + 1);

  const ready = new Set(all.filter((v) => v.state === 'ready').map((v) => v.id));
  const known = new Set(all.map((v) => v.id));
  const seekers = new Map<string, { paid: boolean; ready: boolean }>();
  for (const f of fits) {
    if (!known.has(f.vacancyId)) continue;
    const s = seekers.get(f.seekerId) ?? { paid: f.paid, ready: false };
    s.ready ||= ready.has(f.vacancyId);
    seekers.set(f.seekerId, s);
  }
  const people = [...seekers.values()];
  const paid = people.filter((s) => s.paid);
  return {
    vacancies: { ...size(all), byNeed: [...byNeed].sort(([a], [z]) => a - z).map(([need, count]) => ({ need, count })) },
    ready: size(all.filter((v) => v.state === 'ready')),
    stuck: {
      ...size(stuck),
      notSigned: { ...size(notSigned), paidNotSigned: new Set(notSigned.filter((v) => v.group === 'paid').map((v) => v.businessId)).size },
      notConfirmed: size(all.filter((v) => v.stuckReason === 'owner_not_confirmed')),
    },
    fit: {
      people: people.length,
      paid: paid.length,
      notPaid: people.length - paid.length,
      canBookNow: paid.filter((s) => s.ready).length,
      paidOnStuck: paid.filter((s) => !s.ready).length,
    },
  };
}

export function chipsOf(rows: BusinessRow[]) {
  const n = (group: GroupKey) => rows.filter((b) => b.group === group).length;
  return {
    paid: n('paid'),
    linkSentNotPaid: n('link'),
    signedNotPaid: n('signed'),
    notSignedHasVacancy: n('unsigned_vacancy'),
    notSignedNoVacancy: n('unsigned_none'),
    businesses: rows.length,
    signed: rows.filter((b) => b.signed).length,
    paidNotSignedNames: rows.filter((b) => b.group === 'paid' && !b.signed).map((b) => b.name),
  };
}

/** How many vacancies carry each filter value, with no filter on. */
export function facetsOf(rows: BusinessRow[]) {
  const all = rows.flatMap((b) => b.vacancies);
  const count = (of: (k: VacancyKeys) => string | null) => {
    const out: Record<string, number> = {};
    for (const v of all) {
      const key = of(v.keys);
      if (key !== null) out[key] = (out[key] ?? 0) + 1;
    }
    return out;
  };
  return {
    status: count((k) => k.status),
    payment: { ...count((k) => k.payment), paidNoInterview: all.filter((v) => v.keys.paidNoInterview).length },
    openFor: count((k) => k.openFor),
    seekers: count((k) => k.seekers),
    area: count((k) => k.area),
    city: count((k) => k.city),
    trade: count((k) => k.trade),
    need: count((k) => k.need),
    stage: count((k) => k.stage),
    agent: count((k) => k.agent ?? ''),
    addedBy: count((k) => k.addedBy ?? ''),
  };
}

export function footerOf(rows: BusinessRow[]) {
  const all = rows.flatMap((b) => b.vacancies);
  const paid = rows.filter((b) => b.group === 'paid');
  const paidPeople = all.reduce((total, v) => total + v.paid, 0);
  const people = all.reduce((total, v) => total + v.people, 0);
  const dates = paid.flatMap((b) => (b.firstHire.clock?.goesBack ? [b.firstHire.clock.endsOn] : [])).sort();
  const sum = (key: keyof Counts) => rows.reduce((total, b) => total + b.counts[key], 0);
  return {
    businesses: rows.length,
    vacancies: all.length,
    signed: rows.filter((b) => b.signed).length,
    paidBusinesses: paid.length,
    paidPaise: paid.reduce((total, b) => total + b.firstHire.amountPaise, 0),
    paidPeople,
    notPaidPeople: people - paidPeople,
    people,
    refundFrom: dates[0] ?? null,
    refundTo: dates[dates.length - 1] ?? null,
    ready: rows.filter((b) => b.canSend === 'ready').length,
    stuck: rows.filter((b) => b.canSend === 'stuck').length,
    noVacancy: rows.filter((b) => b.canSend === 'no_vacancy').length,
    interviews: sum('interviews'),
    selected: sum('selected'),
    joined: sum('joined'),
  };
}

export interface HomeVacancies {
  at: string;
  fees: HomeFees;
  turnDownLimit: number;
  tiles: ReturnType<typeof tilesOf>;
  chips: ReturnType<typeof chipsOf>;
  facets: ReturnType<typeof facetsOf>;
  businesses: BusinessRow[];
  footer: ReturnType<typeof footerOf>;
}

export function homeVacancies(input: { businesses: BusinessIn[]; vacancies: VacancyIn[]; fits: Fit[]; rules: Rules; fees: HomeFees }, now: Date): HomeVacancies {
  const businesses = businessRows(input.businesses, input.vacancies, input.rules, now);
  return {
    at: now.toISOString(),
    fees: input.fees,
    turnDownLimit: input.rules.turnDownLimit,
    tiles: tilesOf(businesses, input.fits),
    chips: chipsOf(businesses),
    facets: facetsOf(businesses),
    businesses,
    footer: footerOf(businesses),
  };
}
