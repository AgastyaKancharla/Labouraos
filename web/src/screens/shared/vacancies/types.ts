/* Copied from src/modules/vacancy-list/vacancy-list.types.ts (server): keep the two the same. */
/**
 * Response shapes of the Vacancies pages (owner, locked 28 Dec 2026, 5:30 AM). The web codes against this file.
 * Money is in paise. No phone numbers anywhere. Dates: `addedAt` is an ISO instant, `refundDate` an IST "YYYY-MM-DD".
 *
 * Routes (CEO and call agent only):
 * - GET  /lists/vacancies/summary            -> VacancySummary      (CEO only: the call agent page has no tiles)
 * - GET  /lists/vacancies?...                -> VacancyListResponse (query: VacancyListQuery)
 * - POST /lists/vacancies/:id/interest       -> VacancyInterestResponse (body: { jobSeekerId, callRecordId? })
 */

/** Only `can_book_now` may be booked today. `business_stopped` = the business is paused, suspended or rejected. */
export type CanBook = 'can_book_now' | 'after_499' | 'after_signing' | 'after_owner_confirms' | 'draft' | 'business_stopped';

/** The FIRST thing missing on a job, in this order. Also the values of the `stuck` filter. */
export const VACANCY_STEPS = ['draft', 'owner_not_confirmed', 'not_signed', 'business_stopped', 'fee_needed', 'nobody_of_ours', 'call_people'] as const;
export type VacancyStep = (typeof VACANCY_STEPS)[number];

export type MoneyKind = 'covered' | 'paid' | 'partly_paid' | 'paid_on_other' | 'business_paid' | 'at_selection' | 'not_paid';

/** `?a=1&b=2`. Lists are comma separated. `payAtLeast` is rupees a month. */
export interface VacancyListQuery {
  trade?: string;
  payAtLeast?: string;
  canBookOnly?: string;
  q?: string;
  /** draft, awaiting_confirmation, pending_tl_check, open (the default is all four). Jobs with every place taken are left out. */
  status?: string;
  stuck?: string;
  /** Jobs located in these areas. */
  areas?: string;
  /** Area name to measure distance from. */
  near?: string;
  lat?: string;
  lng?: string;
  /** Fills `near` and `payAtLeast` from this job seeker's saved details; anything sent explicitly wins. */
  forJobSeeker?: string;
}

export interface VacancyRow {
  id: string;
  code: string;
  trade: string;
  status: string;
  business: { id: string; code: string; name: string };
  area: string | null;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  headcount: number;
  filled: number;
  /** starter | guarantee | full_at_selection */
  plan: string;
  signed: boolean;
  canBook: CanBook;
  step: VacancyStep;
  money: { kind: MoneyKind; words: string; refundDate: string | null; /** CEO only */ amountPaise?: number };
  ourPeople: number;
  ourPeoplePaid: number;
  addedAt: string;
  addedBy: string | null;
  daysOpen: number;
  /** Straight line km to 0.1; null when nothing to measure from or the job has no location. */
  distanceKm: number | null;
  /** true: one end is the centre of an area, so show "about N km". */
  distanceApprox: boolean;
}

export interface VacancyListResponse {
  items: VacancyRow[];
  /** Jobs shown after all filters. */
  count: number;
  /** Jobs before any filter. */
  total: number;
  /** People wanted less filled, over `items`. */
  peopleWanted: number;
  facets: {
    /** Counted with every filter except `trade`, most jobs first. `ourPeopleAskPaise` = middle of the least monthly pay our people ask. */
    trades: Array<{ trade: string; jobs: number; people: number; ourPeople: number; ourPeopleAskPaise: number | null }>;
    areas: Array<{ name: string; count: number }>;
  };
  applied: {
    /** Where distances are measured from: an area name, or null. */
    near: string | null;
    /** false: the area asked for has no known centre, so no distances. */
    nearKnown: boolean;
    payAtLeast: number | null;
    /** Set when forJobSeeker was used. */
    forJobSeeker: { id: string; code: string; name: string } | null;
  };
}

export interface VacancySummary {
  asOf: string;
  now: {
    jobs: number;
    businesses: number;
    peopleWanted: number;
    filled: number;
    stillToFill: number;
    ourSeekers: number;
    ourSeekersPaid: number;
  };
  /** Every job in `now` is in exactly one line; `sum` equals `now.jobs`. All lines are present, in order, even at 0. */
  toDo: { steps: Array<{ step: VacancyStep; count: number; people: number; codes: string[] }>; sum: number };
  /** Businesses that paid the first-hire fee with nobody selected, fewest days first. */
  refundSoon: {
    refundDays: number;
    items: Array<{
      businessId: string;
      businessCode: string;
      businessName: string;
      vacancies: Array<{ code: string; trade: string; status: string }>;
      paidAt: string;
      daysLeft: number;
      refundDate: string;
      /** The refund is already waiting for Finance or the CEO to release. */
      refundRaised: boolean;
      amountPaise: number;
    }>;
  };
}

export interface VacancyInterestResponse {
  recorded: true;
  /** He had already said yes to this job: nothing new was written. */
  alreadyRecorded: boolean;
  vacancyId: string;
  vacancyCode: string;
  jobSeekerId: string;
  markId: string;
}
