/**
 * Section 1 of the CEO Home (owner, locked 27 Dec 2026): the Job seekers and Businesses tiles. One row per record, ONE counting
 * function per tile, so every number on the tile equals the length of the list it opens (GET /ceo/scoreboard/contacts?box=…).
 * The lines of each tile add up to "registered" by construction: each record has exactly one state. Counts of people only:
 * no rupees. Nothing here reads a database (section1-read.ts does).
 */

/** Where a job seeker stands: the banned come first, then paid, then the two links (registration-journey.ts). */
export type SeekerState = 'banned' | 'paid' | 'consent' | 'payment';
/** How far a business's vacancy has got. */
export type BusinessVacancy = 'confirmed' | 'not_confirmed' | 'none';

export interface SeekerRow {
  id: string;
  code: string;
  name: string | null;
  phone: string | null;
  at: Date;
  state: SeekerState;
  /** The fee parts with bank-confirmed money (the payment succeeded): Rs 99 first, Rs 400 after the job, or Rs 499 at once. */
  paidFirst: boolean;
  paidRest: boolean;
  paidFull: boolean;
}

export interface BusinessRow {
  id: string;
  code: string;
  name: string | null;
  phone: string | null;
  at: Date;
  /** A bank-confirmed first-hire fee above 0. */
  paid: boolean;
  vacancy: BusinessVacancy;
  signed: boolean;
  /** A worker came to work for them (a joining date, not cancelled). */
  joined: boolean;
}

/** `paid_99`, `paid_400` and `paid_499` are parts of `paid`; the other four lines add up to registered. */
export const SEEKER_LINES = ['paid', 'paid_99', 'paid_400', 'paid_499', 'consent', 'payment', 'banned'] as const;
export type SeekerLine = (typeof SEEKER_LINES)[number];
/** Two separate splits of registered: the fee (paid / not_paid) and the vacancy (confirmed / not_confirmed / no_vacancy). */
export const BUSINESS_LINES = ['paid', 'not_paid', 'confirmed', 'not_confirmed', 'no_vacancy', 'worker_joined', 'signed'] as const;
export type BusinessLine = (typeof BUSINESS_LINES)[number];
export const CALLS_MADE_LINES = ['picked_up', 'not_picked_up'] as const;

/** The lists section 1 opens beside the lead lists, and the lines each one has. */
export const SECTION1_BOXES = {
  job_seekers: SEEKER_LINES,
  businesses: BUSINESS_LINES,
  open_vacancies: [],
  calls_made: CALLS_MADE_LINES,
  rings: [],
} as const satisfies Record<string, readonly string[]>;
export type Section1Box = keyof typeof SECTION1_BOXES;

const SEEKER_PICK: Record<SeekerLine, (r: SeekerRow) => boolean> = {
  paid: (r) => r.state === 'paid',
  paid_99: (r) => r.state === 'paid' && r.paidFirst,
  paid_400: (r) => r.state === 'paid' && r.paidRest,
  paid_499: (r) => r.state === 'paid' && r.paidFull,
  consent: (r) => r.state === 'consent',
  payment: (r) => r.state === 'payment',
  banned: (r) => r.state === 'banned',
};
const BUSINESS_PICK: Record<BusinessLine, (r: BusinessRow) => boolean> = {
  paid: (r) => r.paid,
  not_paid: (r) => !r.paid,
  confirmed: (r) => r.vacancy === 'confirmed',
  not_confirmed: (r) => r.vacancy === 'not_confirmed',
  no_vacancy: (r) => r.vacancy === 'none',
  worker_joined: (r) => r.joined,
  signed: (r) => r.signed,
};

export const filterSeekers = (rows: readonly SeekerRow[], line?: SeekerLine): SeekerRow[] => rows.filter((r) => line === undefined || SEEKER_PICK[line](r));
export const filterBusinesses = (rows: readonly BusinessRow[], line?: BusinessLine): BusinessRow[] => rows.filter((r) => line === undefined || BUSINESS_PICK[line](r));

export interface Section1 {
  /** paid + consentNotDone + paymentNotPaid + banned = registered. The three fee parts are inside paid. */
  jobSeekers: { registered: number; paid: number; paid99: number; paid400: number; paid499: number; consentNotDone: number; paymentNotPaid: number; banned: number };
  /** paid + notPaid = registered; confirmed + notConfirmed + noVacancy = registered. */
  businesses: {
    registered: number;
    paid: number;
    notPaid: number;
    confirmed: number;
    notConfirmed: number;
    noVacancy: number;
    workerJoined: number;
    agreementSigned: number;
    /** Open vacancies right now, ALL businesses and all days, and the people they need. */
    openVacancies: number;
    peopleNeeded: number;
  };
}

export function section1(seekers: readonly SeekerRow[], businesses: readonly BusinessRow[], open: readonly { headcount: number }[]): Section1 {
  const js = (line?: SeekerLine) => filterSeekers(seekers, line).length;
  const bz = (line?: BusinessLine) => filterBusinesses(businesses, line).length;
  return {
    jobSeekers: { registered: js(), paid: js('paid'), paid99: js('paid_99'), paid400: js('paid_400'), paid499: js('paid_499'), consentNotDone: js('consent'), paymentNotPaid: js('payment'), banned: js('banned') },
    businesses: {
      registered: bz(),
      paid: bz('paid'),
      notPaid: bz('not_paid'),
      confirmed: bz('confirmed'),
      notConfirmed: bz('not_confirmed'),
      noVacancy: bz('no_vacancy'),
      workerJoined: bz('worker_joined'),
      agreementSigned: bz('signed'),
      openVacancies: open.length,
      peopleNeeded: open.reduce((s, v) => s + v.headcount, 0),
    },
  };
}

/** One row of a section 1 list. No rupees. */
export interface Section1Row {
  id: string;
  name: string | null;
  phone: string | null;
  at: string;
  /** What the row is, as a short code the screen puts into words (a state, a trade, a call result). */
  what: string;
  record: { type: 'job_seeker' | 'business'; id: string; code: string } | null;
}
