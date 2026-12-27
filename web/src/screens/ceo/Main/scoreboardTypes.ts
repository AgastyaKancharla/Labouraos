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
}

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
  answered: boolean;
  firstReach: FirstReach;
  kind: 'job_seeker' | 'business' | null;
  record: { type: 'job_seeker' | 'business'; id: string; code: string } | null;
  told: string;
  paid: boolean;
}
export interface ContactList {
  from: string;
  to: string;
  count: number;
  people: ContactRow[];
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
