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
