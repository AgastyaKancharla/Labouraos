/** What GET /ceo/home/vacancies and /ceo/home/interviews answer (sections 4 and 5). Money is integer paise. */
import { formatDayMonthIST, istStartOfDay } from '../../../../lib/format/date';
import { formatINR } from '../../../../lib/format/money';

export interface HomeFees {
  firstPaymentPaise: number;
  fullPaise: number;
  balancePaise: number;
  firstHirePaise: number;
  placementPercent: number;
}

export interface Counts {
  interviews: number;
  selected: number;
  joined: number;
}

export interface VacancyKeys {
  status: 'ready' | 'not_signed' | 'not_confirmed';
  payment: 'all' | 'partly' | 'other_paid' | 'started' | 'none';
  paidNoInterview: boolean;
  openFor: 'd0_2' | 'd3_4' | 'd5_6' | 'd7_13' | 'd14p';
  seekers: 'paid' | 'nonePaid' | 'nobody';
  area: 'bengaluru' | 'outside';
  city: string | null;
  trade: string;
  need: '1' | '2_5' | '6p';
  stage: 'none' | 'booked' | 'selected' | 'joined';
  agent: string | null;
  addedBy: string | null;
}

export interface VacancyRow {
  id: string;
  code: string;
  title: string;
  state: 'ready' | 'stuck';
  stuckReason: 'agreement_not_signed' | 'owner_not_confirmed' | null;
  paid: number;
  notPaid: number;
  people: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  openDays: number;
  pool: { sameWork: number; paid: number };
  counts: Counts;
  next: { kind: 'sign' | 'confirm' | 'find_people' | 'book' | 'ask_to_pay'; count: number };
  keys: VacancyKeys;
}

export type GroupKey = 'paid' | 'link' | 'signed' | 'unsigned_vacancy' | 'unsigned_none';

export interface BusinessRow {
  id: string;
  code: string;
  name: string;
  area: string;
  group: GroupKey;
  signed: boolean;
  canSend: 'ready' | 'stuck' | 'no_vacancy';
  stuckReason: VacancyRow['stuckReason'];
  plan: string | null;
  firstHire: {
    state: 'paid' | 'link_sent' | 'not_paid' | 'at_selection';
    paidAt: string | null;
    enteredByHand: boolean;
    refunded: boolean;
    linkSentAt: string | null;
    amountPaise: number;
    clock: { daysLeft: number; days: number; endsOn: string; goesBack: boolean } | null;
    covers: Array<{ vacancyCode: string; title: string; paid: number; of: number }>;
  };
  people: number;
  works: Array<{ title: string; people: number }>;
  counts: Counts;
  next: {
    kind: 'no_vacancy_paid' | 'no_vacancy_signed' | 'no_vacancy_unsigned' | 'sign_paid' | 'sign' | 'confirm' | 'book' | 'book_partly' | 'get_paid_then_book' | 'send_link';
    date: string | null;
    title: string | null;
    paid: number;
    of: number;
  };
  vacancies: VacancyRow[];
}

export interface Footer {
  businesses: number;
  vacancies: number;
  signed: number;
  paidBusinesses: number;
  paidPaise: number;
  paidPeople: number;
  notPaidPeople: number;
  people: number;
  refundFrom: string | null;
  refundTo: string | null;
  ready: number;
  stuck: number;
  noVacancy: number;
  interviews: number;
  selected: number;
  joined: number;
}

interface Size {
  count: number;
  people: number;
}

export interface HomeVacancies {
  at: string;
  fees: HomeFees | null;
  turnDownLimit: number;
  tiles: {
    vacancies: Size & { byNeed: Array<{ need: number; count: number }> };
    ready: Size;
    stuck: Size & { notSigned: Size & { paidNotSigned: number }; notConfirmed: Size };
    fit: { people: number; paid: number; notPaid: number; canBookNow: number; paidOnStuck: number };
  };
  chips: {
    paid: number;
    linkSentNotPaid: number;
    signedNotPaid: number;
    notSignedHasVacancy: number;
    notSignedNoVacancy: number;
    businesses: number;
    signed: number;
    paidNotSignedNames: string[];
  };
  facets: Record<'status' | 'payment' | 'openFor' | 'seekers' | 'area' | 'city' | 'trade' | 'need' | 'stage' | 'agent' | 'addedBy', Record<string, number>>;
  businesses: BusinessRow[];
  footer: Footer;
}

export interface HomeInterviews {
  from: string;
  to: string;
  at: string;
  fees: HomeFees | null;
  interviews: { count: number; went: number; noShow: number; noResult: number; movedOrCancelled: number; next7Days: number; offeredWaiting: number };
  selected: { count: number; feePaid: number; feeNotPaid: number; balanceDue: number; notSelected: number };
  joined: { count: number; notJoined: number; leftEarly: number; replacing: number; workingInside60: number };
  replacementWindowDays: number;
  waiting: {
    count: number;
    seekers: { count: number; days: number; firstEndsOn: string | null };
    businesses: { count: number; days: number; firstEndsOn: string | null; firstName: string | null };
    refundsDueToday: number;
  };
  steps: Record<'paid' | 'offered' | 'saidYes' | 'went' | 'selected' | 'joined', number>;
  stop: { kind: 'offered' | 'saidYes' | 'went' | 'selected' | 'joined'; noVacancyWork: number; refundPaise: number; refundFrom: string | null; refundTo: string | null } | null;
  openVacancies: number;
  seekers: Array<{
    id: string;
    code: string;
    name: string;
    trade: string | null;
    area: string;
    paidAt: string;
    clockStartedAt: string;
    day: number;
    daysLeft: number;
    days: number;
    endsOn: string;
    vacancies: { count: number; first: { code: string; title: string; businessName: string; city: string; outside: boolean; state: 'ready' | 'not_signed' | 'not_confirmed' } | null };
    interviews: number;
    next: 'find_business' | 'book' | 'confirm' | 'sign' | 'booked';
  }>;
  footer: { count: number; paidPaise: number; endsFrom: string | null; endsTo: string | null; withVacancy: number; withNone: number; interviews: number };
}

/** A day key ("2027-01-02") or a moment, as "2 Jan". */
export const day = (value: string): string => formatDayMonthIST(value.length === 10 ? istStartOfDay(value) : value);

/** "₹99"; a word when the answer carries no amounts. */
export const fee = (paise: number | undefined): string => (paise === undefined ? 'fee' : formatINR(paise));
