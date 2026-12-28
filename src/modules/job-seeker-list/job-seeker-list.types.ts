/**
 * The contract of `/lists/job-seekers` (one-page rollout, 28 Dec 2026). The web screen copies these types.
 * Money: every `…Paise` key exists only in the CEO's answers (salary wanted is job salary, not company money).
 */

export type ListRole = 'ceo' | 'manager' | 'team_lead' | 'call_agent';

/** Where a person is. Exactly one per person, so the counts of the "Where he is" filter add up to everyone. */
export const STEPS = [
  'consent_not_sent',
  'consent_not_opened',
  'consent_opened',
  'pay_link_not_sent',
  'pay_link_not_paid',
  'paid_waiting_id',
  'pool_no_vacancy',
  'pool_with_vacancy',
  'interview_booked',
  'selected',
  'joined',
  'paused',
  'closed',
  'forfeited',
  'refunded',
  'banned',
] as const;
export type Step = (typeof STEPS)[number];

export type Attention = 'needs_us' | 'waiting' | 'on_track' | 'ended';
export type Mark = 'done' | 'current' | 'problem' | 'todo';
export type PaidKind = 'first_part' | 'full';

export interface Touch {
  at: string;
  how: 'call' | 'whatsapp' | 'link';
  /** Calls only. */
  answered?: boolean;
  /** Our side only: who, when a staff member did it. */
  by?: string | null;
}

export interface ListRow {
  id: string;
  code: string;
  name: string;
  phone: string;
  status: string;
  /** "Forfeited (3 hits)" for a deactivated profile. */
  statusLabel: string;
  step: Step;
  attention: Attention;
  now: string;
  steps: { consent: Mark; pay: Mark; match: Mark; interview: Mark; joined: Mark };
  trade: string | null;
  trades: string[];
  salaryMinPaise: number;
  salaryMaxPaise: number;
  salaryPeriod: string | null;
  area: string | null;
  pincode: string | null;
  registeredAt: string;
  /** When the 30 days started; null = not active yet. */
  activeSince: string | null;
  /** Only while the 30 days are counting. 0 or less = the window is over. */
  daysLeft: number | null;
  hits: number;
  maxHits: number;
  vacancies: { count: number; first: { trade: string; business: string; needs: number } | null };
  lastWe: Touch | null;
  lastThem: Touch | null;
  handledBy: { id: string; name: string } | null;
  consentLinkSentAt: string | null;
  paymentLinkSentAt: string | null;
  lastContact?: unknown;
}

export interface Tiles {
  jobSeekers: {
    total: number;
    /** total = paid.total + consentNotDone + paymentNotPaid.total + banned */
    paid: { total: number; firstPart: number; fullAtOnce: number; /** of firstPart, not added again */ balancePaid: number };
    consentNotDone: number;
    paymentNotPaid: { total: number; linkNotSent: number };
    banned: number;
  };
  paidNow: {
    /** total = withVacancy + withoutVacancy */
    total: number;
    withVacancy: number;
    withoutVacancy: number;
    /** Of `total`. */
    interviewBooked: number;
    /** Paid people outside the pool. */
    selected: number;
    joined: number;
    waitingForId: number;
  };
  promise: {
    /** running = over + ends0to5 + ends6to15 + ends16to30 */
    running: number;
    over: number;
    ends0to5: number;
    ends6to15: number;
    ends16to30: number;
    refundable: number;
    refundablePaise?: number;
    moneyBackFrom: string | null;
    moneyBackTo: string | null;
    refunds: { asked: number; paid: number; askedPaise?: number; paidPaise?: number };
  };
}

export type TradeHint = 'no_business' | 'ask_to_pay' | 'book_now';

export interface TradeLine {
  trade: string;
  jobSeekers: number;
  /** Paid and in the pool. */
  paid: number;
  vacancies: number;
  peopleWanted: number;
  hint: TradeHint;
}

export interface FacetOption {
  key: string;
  name?: string;
  count: number;
}
