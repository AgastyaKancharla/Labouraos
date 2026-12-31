/**
 * The desk answers of PR A (src/modules/matchmaking/desk.service.ts and desk-board.service.ts), as the web reads them.
 * Money is integer paise; times are UTC strings.
 */
export type Answer = 'yes' | 'maybe' | 'no';
export type FitLabel = 'full' | 'close' | 'weak';
export type CallStateKey = 'call_back_due' | 'tried' | 'never_called' | 'called';

export interface DeskSummary {
  seekers: {
    called: number; pickedUp: number; saidYes: number; saidYesJobs: number; saidNo: number; callBack: number;
    ownerSaidYes: number; booked: number; went: number; didNotGo: number; selected: number; joined: number;
  };
  owners: {
    toCall: number; called: number; pickedUp: number; saidYes: number; saidNo: number; topNoReason: string | null;
    booked: number; selected: number; paid: number;
  };
  closeToRefund: {
    businesses: { count: number; withoutOpenVacancy: number; soonest: RefundBusiness[] };
    jobSeekers: { count: number; fewestDaysLeft: number | null; withVacancy: number; withoutVacancy: number };
  };
  openWork: {
    vacancies: number; businesses: number; peopleNeeded: number; filled: number; peopleWhoFit: number; toCall: number;
    vacanciesWithNobody: number; businessesNotSigned: number; businessesNotPaid499: number; vacanciesNotConfirmed: number;
    peopleNotPaid99: number; peopleWithHit: number;
  };
}

export interface WorkRow {
  tradeKey: string;
  trade: string;
  businesses: number;
  vacancies: number;
  peopleNeeded: number;
  filled: number;
  peopleWhoFit: number;
  paid99: number;
  saidYes: number;
  toCall: number;
  withHit: number;
}

/** How the work is: hours, weekly off and what is given. */
export interface VacancyWork {
  workingHours?: string | null;
  shiftStartTime?: string | null;
  shiftEndTime?: string | null;
  weeklyOff?: string | null;
  extras?: string[];
}

/** The main facts of one job seeker on a desk card. */
export interface PersonFacts {
  /** Only in the CEO's answers. */
  phone?: string | null;
  area: string | null;
  travelKm?: number | null;
  minSalaryPaise: number;
  maxSalaryPaise: number;
  experienceYears?: number | null;
  languages?: string[];
  gender?: string | null;
  consent?: 'done' | 'not_done' | 'withdrawn';
  lastCallAt?: string | null;
  lastCallBy?: string | null;
}

export interface WorkVacancyInfo extends VacancyWork {
  id: string;
  code: string;
  trade?: string;
  roleTitle?: string | null;
  business: { id: string; code: string; name: string };
  area: string | null;
  openings: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  signed: boolean;
  paid499: boolean;
  planKey: string | null;
  confirmed: boolean;
  fit: number;
  fullMatches: number;
}

export interface PersonFit {
  vacancyId: string;
  vacancyCode: string;
  tradeKey: string;
  trade: string;
  roleTitle?: string | null;
  business: { id: string; code: string; name: string };
  area: string | null;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  confirmed: boolean;
  label: FitLabel;
  related: boolean;
  distanceKm: number | null;
  /** The work place the distance is measured from; absent or null = home. */
  fromArea?: string | null;
  withinTravel: boolean | null;
  kmOverLimit: number;
  payGapPaise: number;
}

export interface HitMark {
  count: number;
  of: number;
  latest: { reason: string; at: string; business: string | null; noticeStatus: string | null };
}

export interface CallInfo {
  state: CallStateKey;
  tries: number;
  lastAt: string | null;
  by: string | null;
  calledToday: boolean;
  callBackAt: string | null;
}

export interface PersonAnswer {
  matchInterestId: string;
  vacancyId: string;
  answer: Answer | null;
  at: string;
  by: string | null;
  ownerSaidYes: boolean;
  ownerAnswer: Answer | null;
  closedReason: string | null;
}

export interface DeskPerson {
  /** Only in the CEO's answers. */
  phone?: string | null;
  id: string;
  code: string;
  name: string;
  /** The kinds of work he does, as recorded. */
  trades?: string[];
  experienceYears?: number | null;
  languages?: string[];
  gender?: string | null;
  area: string | null;
  travelKm: number | null;
  minSalaryPaise: number;
  maxSalaryPaise: number;
  salaryPeriod: string | null;
  registeredBy: string | null;
  registeredAt: string;
  status: string;
  paid99: boolean;
  /** Absent = done. 'not_done': a general call only (it becomes the consent call). 'withdrawn': no calls. */
  consent?: 'done' | 'not_done' | 'withdrawn';
  hits: HitMark | null;
  call: CallInfo;
  interview: { id: string; vacancyId: string; status: string; startsAt: string; business: string } | null;
  best: FitLabel | null;
  bestKm: number | null;
  fits: PersonFit[];
  answers: PersonAnswer[];
}

export interface WorkPeople {
  tradeKey: string;
  trade: string;
  vacancies: WorkVacancyInfo[];
  people: DeskPerson[];
}

/** GET /matches/desk/side-by-side: every open job and everyone who fits at least one. */
export interface SideJob extends WorkVacancyInfo {
  trade: string;
  tradeKey: string;
}
export interface SideBySide {
  jobs: SideJob[];
  people: DeskPerson[];
}

export interface BusinessRow {
  id: string;
  code: string;
  name: string;
  area: string | null;
  vacancies: Array<{ id: string; trade: string; tradeKey: string; openings: number }>;
  peopleNeeded: number;
  waitingForOwner: number;
  signed: boolean;
  paid499: boolean;
  planKey: string | null;
  notConfirmed: number;
}

export interface WaitingPerson {
  matchInterestId: string;
  jobSeeker: { id: string; code: string; name: string; area: string | null; minSalaryPaise: number; maxSalaryPaise: number; salaryPeriod: string | null; paid99: boolean; trades?: string[]; travelKm?: number | null; experienceYears?: number | null; languages?: string[]; gender?: string | null };
  hits?: HitMark | null;
  lastCallAt?: string | null;
  lastCallBy?: string | null;
  saidYesAt: string | null;
  ownerSaidYesAt: string | null;
  acceptsSalaryPaise: number | null;
  canStartOn: string | null;
  booked: boolean;
  /** Both said yes only: what does not fit. A warning, never a block. */
  gap?: { kmOverLimit: number; limitKm: number | null; payGapPaise: number; distanceUnknown?: 'place' | 'limit' | null; payNotSet?: boolean } | null;
}

export const VACANCY_COUNT_KEYS = ['saidYes', 'ownerYes', 'booked', 'went', 'result', 'paid', 'joined'] as const;

export interface BusinessVacancy extends VacancyWork {
  id: string;
  code: string;
  trade: string;
  tradeKey: string;
  roleTitle: string | null;
  openings: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  confirmed: boolean;
  counts: { fit: number; toCall: number } & Record<(typeof VACANCY_COUNT_KEYS)[number], number>;
  waitingForOwner: WaitingPerson[];
  bothSaidYes: WaitingPerson[];
}

export interface BusinessDesk {
  business: { id: string; code: string; name: string; area: string | null; ownerName: string | null; address?: string | null; businessType?: string | null; businessTypeOther?: string | null; signed: boolean; paid499: boolean; planKey: string | null };
  vacancies: BusinessVacancy[];
}

export interface RefundBusiness {
  id: string;
  code: string;
  name: string;
  paidAt: string;
  daysLeft: number;
  openVacancies: number;
  work: Array<{ trade: string; headcount: number; confirmed: boolean }>;
}
export interface RefundSeeker {
  id: string;
  code: string;
  name: string;
  area: string | null;
  trades: string[];
  daysLeft: number;
  hasVacancy: boolean;
}
export interface CloseToRefund {
  businesses: RefundBusiness[];
  jobSeekers: RefundSeeker[];
}

export const INTERVIEW_TABS = ['today', 'upcoming', 'waiting', 'selected', 'noshows'] as const;
export type InterviewTab = (typeof INTERVIEW_TABS)[number];

export interface InterviewRow {
  id: string;
  code: string;
  jobSeeker: { id: string; code: string; name: string; paid99: boolean; hits: HitMark | null };
  business: { id: string; code: string; name: string };
  vacancy: { id: string; trade: string };
  startsAt: string;
  status: string;
  interviewType: string | null;
  confirmedVia: string | null;
  unpaidBookingReason: string | null;
  reminderEveSentAt: string | null;
  reminder2hSentAt: string | null;
  arrivedAt: string | null;
  result: string | null;
  placement: { id: string; paidAt: string | null; joinedDate: string | null; joiningDate: string | null } | null;
  nextStep: 'mark_joined' | 'ask_payment' | 'call_owner_for_result' | 'reached_or_not' | 'call_both' | 'change_time';
}

export interface NoShowRow {
  hitId: string | null;
  jobSeeker: { id: string; code: string; name: string };
  hits: HitMark | null;
  interviewId: string | null;
  business: string | null;
  trade: string | null;
  interviewAt: string | null;
  noticeStatus: string | null;
  noticeAt: string | null;
  days: Array<{ day: number; date: string; tries: number; answered: boolean; messageSent: boolean }>;
  nextStep: 'add_hit' | 'done' | 'call' | 'send_whatsapp';
}

/** GET /matchmaking/call-questions/:callRecordId: what the job questions of one call are about. */
export interface CallQuestions {
  matchCall: boolean;
  subjectId: string | null;
  fits: PersonFit[];
  waiting: Array<{ vacancyId: string; vacancyCode: string; trade: string; people: Array<{ jobSeekerId: string; code: string; name: string }> }>;
}
