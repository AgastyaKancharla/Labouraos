/**
 * How a business is counted on the Businesses list and its one-page profile (prototypes Businesses / Business, 28 Dec 2026).
 * Pure: no database. Every answer is codes and numbers, never a sentence: a Manager's money filter would blank a rupee
 * sign inside text, and the screens own the words. Every tile's parts add up to its total.
 */
import { istDayKey } from '../ceo-portal/ceo-common';

export type Link499State = 'paid' | 'link_sent' | 'not_asked' | 'at_selection';
export type VacancyBucket = 'ready' | 'agreement_not_signed' | 'owner_not_confirmed' | 'waiting_check' | 'on_hold';
export type VacancyStuck = 'suspended' | 'paused' | 'agreement_not_signed' | 'draft' | 'owner_not_confirmed' | 'waiting_check';
export type BusinessStuck = 'paid' | 'unsigned_no_vacancy' | 'unsigned_has_vacancy' | 'signed_pays_at_selection' | 'signed_link_not_sent' | 'signed_link_not_paid';
export type ListTab = 'needs' | 'waiting' | 'on_track';
export type StepState = 'done' | 'waiting' | 'blocked' | 'none';
export type PromiseState = 'running' | 'selected' | 'kept_turned_down' | 'refund_due' | 'refunded';

export interface PoolCount {
  total: number;
  /** Of them, the first payment is received. */
  paid: number;
}

export interface VacancyFact {
  id: string;
  code: string;
  trade: string;
  roleTitle: string | null;
  headcount: number;
  status: string;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  createdAt: Date;
  confirmedAt: Date | null;
  confirmationMethod: string | null;
  pool: PoolCount;
  /** The booking rule itself (businessCandidateAccess): may candidates be shown and interviews booked today, and if not why. */
  accessBlocker: 'paused' | 'not_verified' | 'suspended' | 'first_hire_unpaid' | null;
}

export interface Promise499 {
  state: PromiseState;
  paidAt: Date;
  /** Recorded by Finance or the CEO as paid outside the app: the daily job queues no refund for it. */
  recordedByHand: boolean;
  day: number;
  of: number;
  daysLeft: number;
  /** The IST day the money goes back if nobody is selected. */
  deadline: string;
  turnDowns: number;
  turnDownLimit: number;
}

export interface BusinessShape {
  signed: boolean;
  plan: 'starter' | 'guarantee' | 'full_at_selection';
  link499: Link499State;
  paid499: boolean;
  suspended: boolean;
  paused: boolean;
  vacancies: VacancyFact[];
  interviewsBooked: number;
  selected: number;
  joined: number;
  /** A selection fee (the percentage) has been received. */
  percentFeeReceived: boolean;
}

/** Vacancies that still need people: everything saved that is not filled or closed. */
export const isLiveVacancy = (v: { status: string }) => ['open', 'draft', 'awaiting_confirmation', 'pending_tl_check'].includes(v.status);
export const liveVacancies = (b: Pick<BusinessShape, 'vacancies'>) => b.vacancies.filter(isLiveVacancy);
export const peopleWanted = (b: Pick<BusinessShape, 'vacancies'>) => liveVacancies(b).reduce((sum, v) => sum + v.headcount, 0);

export function vacancyStuck(b: Pick<BusinessShape, 'signed' | 'suspended' | 'paused'>, v: { status: string }): VacancyStuck[] {
  const out: VacancyStuck[] = [];
  if (b.suspended) out.push('suspended');
  if (b.paused) out.push('paused');
  if (!b.signed) out.push('agreement_not_signed');
  if (v.status === 'draft') out.push('draft');
  if (v.status === 'awaiting_confirmation') out.push('owner_not_confirmed');
  if (v.status === 'pending_tl_check') out.push('waiting_check');
  return out;
}

/** Each vacancy is counted in exactly one bucket. */
export function vacancyBucket(b: Pick<BusinessShape, 'signed' | 'suspended' | 'paused'>, v: { status: string }): VacancyBucket {
  if (b.suspended || b.paused) return 'on_hold';
  if (!b.signed) return 'agreement_not_signed';
  if (v.status === 'draft' || v.status === 'awaiting_confirmation') return 'owner_not_confirmed';
  if (v.status === 'pending_tl_check') return 'waiting_check';
  return 'ready';
}

export const readyVacancies = (b: BusinessShape) => liveVacancies(b).filter((v) => vacancyBucket(b, v) === 'ready');

/** "Where each business is stuck now", each business once. */
export function businessStuck(b: BusinessShape): BusinessStuck {
  if (b.paid499) return 'paid';
  if (!b.signed) return liveVacancies(b).length ? 'unsigned_has_vacancy' : 'unsigned_no_vacancy';
  if (b.link499 === 'at_selection') return 'signed_pays_at_selection';
  return b.link499 === 'link_sent' ? 'signed_link_not_paid' : 'signed_link_not_sent';
}

export function tabOf(b: BusinessShape): ListTab {
  if (b.suspended || b.paused || !b.signed) return 'needs';
  const ready = readyVacancies(b).length > 0;
  if (b.paid499 && !ready) return 'needs';
  if (ready && (b.plan === 'full_at_selection' || b.interviewsBooked > 0 || b.selected > 0)) return 'on_track';
  return 'waiting';
}

export interface NowLine {
  code:
    | 'on_hold' | 'paid_no_vacancy' | 'paid_not_signed' | 'agreement_not_signed' | 'vacancy_not_confirmed' | 'no_vacancy'
    | 'link499_not_paid' | 'link499_not_sent' | 'find_people' | 'ask_to_pay' | 'book_interviews' | 'interviews_running' | 'all_filled';
  vacancyId: string | null;
  trade: string | null;
  count: number | null;
}

const now = (code: NowLine['code'], v?: VacancyFact | null, count: number | null = null): NowLine => ({ code, vacancyId: v?.id ?? null, trade: v?.trade ?? null, count });

/** The one line "what is happening now" on a card. */
export function nowLine(b: BusinessShape): NowLine {
  const live = liveVacancies(b);
  if (b.suspended || b.paused) return now('on_hold');
  if (!b.signed) return now(b.paid499 ? 'paid_not_signed' : 'agreement_not_signed', live[0]);
  if (!live.length) return b.selected ? now('all_filled') : now(b.paid499 ? 'paid_no_vacancy' : 'no_vacancy');
  const ready = readyVacancies(b);
  if (!ready.length) return now('vacancy_not_confirmed', live[0]);
  if (!b.paid499 && b.plan !== 'full_at_selection') return now(b.link499 === 'link_sent' ? 'link499_not_paid' : 'link499_not_sent', ready[0]);
  if (b.interviewsBooked > 0) return now('interviews_running', ready[0], b.interviewsBooked);
  const paid = ready.find((v) => v.pool.paid > 0);
  if (paid) return now('book_interviews', paid, paid.pool.paid);
  const some = ready.find((v) => v.pool.total > 0);
  return some ? now('ask_to_pay', some, some.pool.total) : now('find_people', ready[0]);
}

export type CardButton = 'resend_agreement' | 'add_vacancy' | 'confirm_vacancy' | 'send_499' | 'resend_499' | 'find_people' | null;

export function cardButton(b: BusinessShape): CardButton {
  switch (nowLine(b).code) {
    case 'agreement_not_signed':
    case 'paid_not_signed': return 'resend_agreement';
    case 'no_vacancy':
    case 'paid_no_vacancy': return 'add_vacancy';
    case 'vacancy_not_confirmed': return 'confirm_vacancy';
    case 'link499_not_sent': return 'send_499';
    case 'link499_not_paid': return 'resend_499';
    case 'find_people':
    case 'ask_to_pay':
    case 'book_interviews': return 'find_people';
    default: return null;
  }
}

/** The six dots of a card: agreement, first fee, vacancy, interview, selected, joined. */
export function cardSteps(b: BusinessShape): Array<{ key: string; state: StepState }> {
  const live = liveVacancies(b);
  const agreement: StepState = b.signed ? 'done' : 'blocked';
  const fee: StepState = b.paid499 || b.link499 === 'at_selection' && b.signed ? 'done' : b.link499 === 'link_sent' ? 'waiting' : b.signed ? 'waiting' : 'none';
  const vacancy: StepState = live.length
    ? readyVacancies(b).length ? 'done' : b.signed ? 'blocked' : 'waiting'
    : b.selected ? 'done' : b.signed ? 'blocked' : 'none';
  return [
    { key: 'agreement', state: agreement },
    { key: 'first_fee', state: fee },
    { key: 'vacancy', state: vacancy },
    { key: 'interview', state: b.selected ? 'done' : b.interviewsBooked ? 'waiting' : 'none' },
    { key: 'selected', state: b.selected ? 'done' : 'none' },
    { key: 'joined', state: b.joined ? 'done' : b.selected ? 'waiting' : 'none' },
  ];
}

const dayNumber = (key: string) => Math.round(new Date(`${key}T00:00:00.000Z`).getTime() / 86_400_000);

/**
 * The 15-day promise on a paid first-hire fee, in IST calendar days, with the same conditions as the daily refund queue
 * (queueFirstHireRefunds): kept once anyone is selected, or once the business said "not selected" to the limit.
 */
export function promise499(input: {
  paidAt: Date;
  now: Date;
  days: number;
  turnDowns: number;
  turnDownLimit: number;
  anySelection: boolean;
  recordedByHand: boolean;
  refund: 'none' | 'asked' | 'paid';
}): Promise499 {
  const paidDay = dayNumber(istDayKey(input.paidAt));
  const passed = Math.max(0, dayNumber(istDayKey(input.now)) - paidDay);
  const daysLeft = Math.max(0, input.days - passed);
  const state: PromiseState =
    input.refund === 'paid' ? 'refunded'
      : input.refund === 'asked' ? 'refund_due'
        : input.anySelection ? 'selected'
          : input.turnDowns >= input.turnDownLimit ? 'kept_turned_down'
            : daysLeft === 0 ? 'refund_due' : 'running';
  return {
    state,
    paidAt: input.paidAt,
    recordedByHand: input.recordedByHand,
    day: Math.min(input.days, passed),
    of: input.days,
    daysLeft,
    deadline: new Date((paidDay + input.days) * 86_400_000).toISOString().slice(0, 10),
    turnDowns: input.turnDowns,
    turnDownLimit: input.turnDownLimit,
  };
}

export type Blocker = 'on_hold' | 'no_vacancy' | 'agreement_not_signed' | 'vacancy_not_confirmed' | 'no_job_seekers' | 'nothing';

export function blockerOf(b: BusinessShape): Blocker {
  const live = liveVacancies(b);
  if (b.suspended || b.paused) return 'on_hold';
  if (!live.length) return 'no_vacancy';
  if (!b.signed) return 'agreement_not_signed';
  const ready = readyVacancies(b);
  if (!ready.length) return 'vacancy_not_confirmed';
  return ready.some((v) => v.pool.total > 0) ? 'nothing' : 'no_job_seekers';
}

// ------------------------------------------------------------------ the tiles

const count = <T>(rows: T[], test: (row: T) => boolean) => rows.filter(test).length;
const tally = <K extends string>(keys: readonly K[], values: K[]): Record<K, number> =>
  Object.fromEntries(keys.map((k) => [k, values.filter((v) => v === k).length])) as Record<K, number>;

export const BUSINESS_STUCK: readonly BusinessStuck[] = ['unsigned_no_vacancy', 'unsigned_has_vacancy', 'signed_link_not_sent', 'signed_link_not_paid', 'signed_pays_at_selection', 'paid'];
export const VACANCY_BUCKETS: readonly VacancyBucket[] = ['ready', 'agreement_not_signed', 'owner_not_confirmed', 'waiting_check', 'on_hold'];

export function stepTile(rows: BusinessShape[]) {
  return {
    total: rows.length,
    reached: {
      vacancyAdded: count(rows, (b) => b.vacancies.length > 0),
      signed: count(rows, (b) => b.signed),
      paid499: count(rows, (b) => b.paid499),
      atSelection: count(rows, (b) => b.plan === 'full_at_selection'),
      ready: count(rows, (b) => readyVacancies(b).length > 0),
      interviewBooked: count(rows, (b) => b.interviewsBooked > 0),
      selected: count(rows, (b) => b.selected > 0),
      joined: count(rows, (b) => b.joined > 0),
    },
    stuck: tally(BUSINESS_STUCK, rows.map(businessStuck)),
  };
}

export function moneyCounts(rows: BusinessShape[]) {
  const starter = rows.filter((b) => b.plan === 'starter');
  const percent = rows.filter((b) => b.plan !== 'starter');
  const percentState = (b: BusinessShape) =>
    b.paid499 || b.percentFeeReceived ? 'paid' : b.plan === 'full_at_selection' ? 'nothingUntilSelection' : b.link499 === 'link_sent' ? 'linkSentNotPaid' : 'notAsked';
  return {
    firstHire499: {
      total: starter.length,
      paid: count(starter, (b) => b.paid499),
      linkSentNotPaid: count(starter, (b) => !b.paid499 && b.link499 === 'link_sent'),
      notAsked: count(starter, (b) => !b.paid499 && b.link499 !== 'link_sent'),
    },
    firstHirePercent: {
      total: percent.length,
      ...tally(['paid', 'linkSentNotPaid', 'notAsked', 'nothingUntilSelection'] as const, percent.map(percentState)),
    },
  };
}

export function vacancyTile(rows: BusinessShape[]) {
  const all = rows.flatMap((b) => liveVacancies(b).map((v) => ({ bucket: vacancyBucket(b, v), people: v.headcount })));
  return {
    total: all.length,
    people: all.reduce((sum, v) => sum + v.people, 0),
    byState: tally(VACANCY_BUCKETS, all.map((v) => v.bucket)),
    peopleByState: Object.fromEntries(VACANCY_BUCKETS.map((k) => [k, all.filter((v) => v.bucket === k).reduce((s, v) => s + v.people, 0)])) as Record<VacancyBucket, number>,
  };
}

/** "Kinds of work businesses want": most people needed first. `key` groups two spellings of one trade. */
export function workTable(rows: BusinessShape[], key: (trade: string) => string) {
  const by = new Map<string, { trade: string; names: Set<string>; vacancies: number; people: number; pool: PoolCount }>();
  for (const b of rows) {
    for (const v of liveVacancies(b)) {
      const k = key(v.trade);
      const row = by.get(k) ?? { trade: v.trade, names: new Set<string>(), vacancies: 0, people: 0, pool: v.pool };
      row.names.add(v.trade);
      row.vacancies += 1;
      row.people += v.headcount;
      by.set(k, row);
    }
  }
  return [...by.values()]
    .sort((a, b) => b.people - a.people || b.vacancies - a.vacancies || a.trade.localeCompare(b.trade))
    .map((r) => ({
      trade: r.trade,
      /** Every spelling on this line, for the `work` filter when the line is tapped. */
      names: [...r.names],
      vacancies: r.vacancies,
      people: r.people,
      jobSeekers: r.pool.total,
      paid: r.pool.paid,
      hint: r.pool.total === 0 ? 'find_job_seekers' : r.pool.paid === 0 ? 'ask_to_pay' : 'book_interviews',
    }));
}
