/** Copies of the server's list contracts (src/modules/job-seeker-list, src/modules/business-list). `…Paise` money is sent to the CEO only. */
export type Attention = 'needs_us' | 'waiting' | 'on_track' | 'ended';
export type Mark = 'done' | 'current' | 'problem' | 'todo';
export interface Touch {
  at: string;
  how: 'call' | 'whatsapp' | 'link';
  answered?: boolean;
  by?: string | null;
}
export interface SeekerRow {
  id: string;
  code: string;
  name: string;
  phone: string;
  status: string;
  statusLabel: string;
  step: string;
  attention: Attention;
  now: string;
  steps: { consent: Mark; pay: Mark; match: Mark; interview: Mark; joined: Mark };
  trade: string | null;
  salaryMinPaise: number;
  salaryMaxPaise: number;
  salaryPeriod: string | null;
  area: string | null;
  pincode: string | null;
  registeredAt: string;
  activeSince: string | null;
  daysLeft: number | null;
  hits: number;
  maxHits: number;
  vacancies: { count: number };
  lastWe: Touch | null;
  lastThem: Touch | null;
  handledBy: { id: string; name: string } | null;
}
export interface SeekerRows {
  rows: SeekerRow[];
  total: number;
  page: number;
  pageSize: number;
  tabs: Record<Attention, number>;
  registered: number;
}
export interface SeekerSummary {
  jobSeekers: {
    total: number;
    paid: { total: number; firstPart: number; fullAtOnce: number; balancePaid: number };
    consentNotDone: number;
    paymentNotPaid: { total: number; linkNotSent: number };
    banned: number;
  };
  paidNow: { total: number; withVacancy: number; withoutVacancy: number; interviewBooked: number; selected: number; joined: number; waitingForId: number };
  promise: {
    running: number;
    over: number;
    ends0to5: number;
    ends6to15: number;
    ends16to30: number;
    refundable: number;
    refundablePaise?: number;
    moneyBackFrom: string | null;
    moneyBackTo: string | null;
    refunds: { asked: number; paid: number; paidPaise?: number };
  };
  trades: { trade: string; jobSeekers: number; paid: number; vacancies: number; peopleWanted: number; hint: 'no_business' | 'ask_to_pay' | 'book_now' }[];
  tradeCount: number;
}
export interface SeekerFacet {
  key: string;
  name?: string;
  count: number;
}
export type SeekerFacets = Record<string, SeekerFacet[]> & { areas: { name: string; count: number }[] };

export interface VacancyMini {
  id: string;
  code: string;
  trade: string;
  headcount: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  jobSeekers?: { total: number; paid: number };
}
export interface NowLine {
  code: string;
  trade: string | null;
  count: number | null;
}
export type Plan = 'starter' | 'guarantee' | 'full_at_selection';
export interface BizRow {
  id: string;
  code: string;
  name: string;
  phone: string;
  area: string | null;
  type: string | null;
  typeOther?: string | null;
  registeredAt: string;
  tab: 'needs' | 'waiting' | 'on_track';
  signed: boolean;
  suspended: boolean;
  paused: boolean;
  steps: { key: string; state: 'done' | 'waiting' | 'blocked' | 'none' }[];
  now: NowLine;
  button: string | null;
  plan: Plan;
  first499: { state: string; at: string | null; recordedByHand: boolean };
  refund: { state: string; daysLeft: number; deadline: string } | null;
  vacancies: VacancyMini[];
  accountAgent: { name: string } | null;
  addedBy: { name: string } | null;
}
export interface BizRows {
  rows: BizRow[];
  total: number;
  matched: number;
  page: number;
  pageSize: number;
  tabs: Record<'needs' | 'waiting' | 'on_track', number>;
}
export interface BizSummary {
  chips: { suspended: number; refundSoon: number };
  steps: {
    total: number;
    reached: { vacancyAdded: number; signed: number; paid499: number; atSelection: number; ready: number; interviewBooked: number; selected: number; joined: number };
    stuck: Record<string, number>;
  };
  money: {
    firstHire499: { total: number; paid: number; linkSentNotPaid: number; notAsked: number };
    firstHirePercent: { total: number; paid: number; linkSentNotPaid: number; notAsked: number; nothingUntilSelection: number };
    nextHires: { peopleNeeded: number; selected: number; due: number; paid: number };
    refunds: { asked: number; paidBack: number };
    receivedPaise?: number;
    duePaise?: number;
    refundedPaise?: number;
  };
  vacancies: { total: number; people: number; byState: Record<string, number> };
  promise: {
    total: number;
    paidPaise?: number;
    rows: {
      id: string;
      code: string;
      name: string;
      paidAt: string;
      recordedByHand: boolean;
      deadline: string;
      daysLeft: number;
      state: string;
      turnDowns: number;
      turnDownLimit: number;
      covers: string;
      vacancies: number;
      people: number;
      blocker: string;
      jobSeekers: { trade: string; total: number; paid: number } | null;
      nextStep: string;
    }[];
  };
  whoPays: {
    totals: { businesses: number; people: number; laterPeople: number };
    rows: { id: string; code: string; name: string; area: string | null; signed: boolean; plan: Plan; vacancies: VacancyMini[]; people: number; first499: { state: string; at: string | null }; laterPeople: number }[];
  };
  vacancyRows: (VacancyMini & {
    business: { id: string; code: string; name: string; area: string | null };
    openDays: number;
    state: string;
    stuck: string[];
    paidFor: { state: string; covered: number; openings: number };
    jobSeekers: { total: number; paid: number };
  })[];
  work: { trade: string; names?: string[]; vacancies: number; people: number; jobSeekers: number; paid: number; hint: 'find_job_seekers' | 'ask_to_pay' | 'book_interviews' }[];
}
export type BizFacets = { total: number; facets: Record<string, { value: string; label: string | null; count: number }[]> };
