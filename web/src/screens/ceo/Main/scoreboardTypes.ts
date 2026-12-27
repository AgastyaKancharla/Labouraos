/*
 * The shapes of GET /ceo/scoreboard (CEO only), read by the eight numbers on Home and the box under them.
 * They used to sit in Scoreboard.tsx, whose card is no longer drawn anywhere (removed 27 Dec 2026, plain words part 2).
 */

/** GET /ceo/scoreboard (CEO only). Rupee totals are only ever here; no other role's screen reads this. */
export interface ScoreboardData {
  date: string;
  leads: number;
  newLeads: number;
  closed: number;
  closedDefinition: 'job_seeker_paid_499';
  couldNotClose: number;
  couldNotCloseReasons: { code: string; label: string; count: number }[];
  couldNotCloseNoReason: number;
  businessesOnboarded: number;
  businessesStaffed: number;
  revenueTodayPaise: number;
  /** Added 23 Dec 2026: the range asked for, and the lead breakdowns (counts of people only). Absent from an older server. */
  from?: string;
  to?: string;
  leadsDetail?: LeadBreakdown;
  couldNotCloseDetail?: LeadBreakdown;
  /** Added 27 Dec 2026 (B09): the same people split by how they reached us, new or came before, answered or waiting, and how they FIRST reached us. Absent from an older server. */
  contactSplit?: ContactSplit;
  /** Added 27 Dec 2026: the Leads tile (WhatsApp, calls, both, answered or not, the funnel). Counts of people only. Absent from an older server. */
  leadsBox?: LeadsBox;
  /** Added 27 Dec 2026: the people waiting on us right now, ALL days (not the chosen days). Counts of people only. Absent from an older server. */
  needsUsNow?: NeedsUsNow;
  /** Added 27 Dec 2026 (section 1): the Job seekers and Businesses tiles. Absent from an older server. */
  section1?: Section1;
}

/** GET /ceo/scoreboard → section1. Each number is the length of the list it opens (GET /ceo/scoreboard/contacts?box=…&line=…). */
export interface Section1 {
  jobSeekers: { registered: number; paid: number; paid99: number; paid400: number; paid499: number; consentNotDone: number; paymentNotPaid: number; banned: number };
  businesses: {
    registered: number;
    paid: number;
    notPaid: number;
    confirmed: number;
    notConfirmed: number;
    noVacancy: number;
    workerJoined: number;
    agreementSigned: number;
    openVacancies: number;
    peopleNeeded: number;
  };
}

export type Section1Box = 'job_seekers' | 'businesses' | 'open_vacancies' | 'calls_made' | 'rings';

/** One row of a section 1 list. No rupees. */
export interface Section1Row {
  id: string;
  name: string | null;
  phone: string | null;
  at: string;
  what: string;
  record: { type: 'job_seeker' | 'business'; id: string; code: string } | null;
}
export interface Section1List {
  scope: 'records';
  box: Section1Box;
  from: string;
  to: string;
  count: number;
  people: Section1Row[];
}

/** GET /ceo/scoreboard → leadsBox. WhatsApp + calls.total - both = leads. Every number is the length of the list it opens (GET /ceo/scoreboard/contacts?line=…). */
export interface LeadsBox {
  leads: number;
  answered: number;
  notAnswered: number;
  whatsapp: { total: number; answered: number; notAnswered: number };
  calls: { total: number; answered: number; missed: number; calledBack: number; notCalledBack: number; pickedUp: number };
  both: number;
  contactedBefore: number;
  funnel: { leads: number; registered: number; paid: number; meeting: number; selected: number; joined: number };
}

/** GET /ceo/scoreboard → needsUsNow. chats + missedCalls - both = total. Each opens its list (GET /ceo/scoreboard/contacts?needs=all|chat|missed|both). */
export interface NeedsUsNow {
  total: number;
  chats: number;
  missedCalls: number;
  both: number;
  oldestSince: string | null;
}

/** What a person waits for right now. */
export type WaitingFor = 'reply' | 'call_back' | 'both';
export type LeadLine = 'whatsapp' | 'calls' | 'both' | 'wa_answered' | 'wa_waiting' | 'missed' | 'called_back' | 'not_called_back' | 'picked_up' | 'calls_answered';
export type LeadStep = 'registered' | 'paid' | 'meeting' | 'selected' | 'joined';

/** How they first reached us, measured from what the software saved. */
export type FirstReach = 'meta_ad' | 'whatsapp' | 'missed_call' | 'picked_up_call' | 'customer_app' | 'field_visit' | 'referral_link';
export type ContactChannel = 'whatsapp' | 'call' | 'both' | 'picked_up_only';

/** GET /ceo/scoreboard → contactSplit. Every number is the length of the list it opens (GET /ceo/scoreboard/contacts). */
export interface ContactSplit {
  contacted: number;
  byChannel: { whatsapp: number; call: number; both: number; pickedUpOnly: number };
  novelty: { new: number; cameBefore: number };
  state: { answered: number; waiting: number };
  firstReached: { reach: FirstReach; contacted: number; registered: number; paid: number }[];
}

/** One person in the list a number opens. */
export interface ContactRow {
  id: string;
  phone: string | null;
  name: string | null;
  firstAt: string;
  channel: ContactChannel;
  isNew: boolean;
  /** Strict: nobody of ours owes this person a reply or a call back. */
  answered: boolean;
  waitingFor: WaitingFor | null;
  firstReach: FirstReach;
  kind: 'job_seeker' | 'business' | null;
  record: { type: 'job_seeker' | 'business'; id: string; code: string } | null;
  told: string;
  paid: boolean;
}
export interface ContactList {
  scope?: 'range';
  from: string;
  to: string;
  count: number;
  people: ContactRow[];
}

/** One person in the "Needs us now" list: everyone waiting on us, all days, oldest first. */
export interface NeedRow {
  id: string;
  phone: string | null;
  name: string | null;
  since: string;
  waitingFor: WaitingFor;
  kind: 'job_seeker' | 'business' | null;
  record: { type: 'job_seeker' | 'business'; id: string; code: string } | null;
}
export interface NeedsList {
  scope: 'needs';
  from: string;
  to: string;
  count: number;
  people: NeedRow[];
}

export type LeadAgeGroup = 'today' | 'yesterday' | 'days_2_7' | 'older';
export type LeadSource = 'chat' | 'missed_call' | 'answered_call';

/** One breakdown of people: every split adds up to `total`. */
export interface LeadBreakdown {
  total: number;
  touched: number;
  notTouched: number;
  needsUsNow: { count: number; oldestWaitingSince: string | null };
  byAge: { group: LeadAgeGroup; total: number; touched: number; notTouched: number }[];
  bySource: { source: LeadSource; count: number }[];
  byType: { jobSeeker: number; business: number; notKnown: number };
  byTrade: { trades: { trade: string; count: number }[]; notKnown: number };
}
