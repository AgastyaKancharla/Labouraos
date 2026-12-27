import { OFFICE_CLOSED_DAYS, OFFICE_CLOSE_MINUTE, OFFICE_OPEN_MINUTE } from '../../common/office-hours';
import { OFFICE_CLOCK, WorkClock } from './work-clock';

/**
 * The missed-call backlog score, bucket and priority (owner-approved rule, 22-23 Dec 2026). Pure: no database, no clock
 * (callers pass `now`). Everything is read in IST, a fixed UTC+05:30.
 */
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;

export type Bucket = 'top' | 'normal' | 'low';
/** 1 = handle now, 2 = same day, 3 = everyone else. */
export type Priority = 1 | 2 | 3;

export const TOP_MIN_SCORE = 6;
export const NORMAL_MIN_SCORE = 3;
/** A lead untouched for this many OFFICE hours moves up one priority level. */
export const AGING_OFFICE_HOURS = 4;

export interface ScoreFacts {
  /** Every ring of this person in the current cycle. */
  rings: Date[];
  wroteOnWhatsApp: boolean;
  /** Registered and gave consent. */
  registeredWithConsent: boolean;
  /** Registered with consent AND past the first step (paid, active, placed ... anything beyond 'consented'). */
  furtherAlong: boolean;
  /** Paid, a business, or a referral partner. */
  paidBusinessOrPartner: boolean;
}

const istDayKey = (at: Date) => Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS);

/**
 * The score of one person. Every term is a fixed number from the approved rule. `clock` says what "in working hours" means:
 * the old office hours by default, the company shift with the switch reach_rule on (27 Dec 2026).
 */
export function backlogScore(f: ScoreFacts, now: Date, clock: WorkClock = OFFICE_CLOCK): number {
  let score = 0;
  const n = f.rings.length;
  if (n >= 3) score += 3;
  else if (n === 2) score += 1;
  if (new Set(f.rings.map(istDayKey)).size >= 2) score += 2;
  if (f.rings.some((r) => clock.isOpen(r))) score += 1;
  if (n > 0) {
    const last = Math.max(...f.rings.map((r) => r.getTime()));
    const age = now.getTime() - last;
    if (age <= DAY_MS) score += 2;
    else if (age <= 3 * DAY_MS) score += 1;
  }
  if (f.wroteOnWhatsApp) score += 2;
  if (f.registeredWithConsent) score += f.furtherAlong ? 3 : 2;
  if (f.paidBusinessOrPartner) score += 5;
  return score;
}

export function bucketOf(score: number): Bucket {
  if (score >= TOP_MIN_SCORE) return 'top';
  if (score >= NORMAL_MIN_SCORE) return 'normal';
  return 'low';
}

/**
 * What counts as "tried enough" for a bucket, over the unanswered tries of the cycle:
 * top: 3 tries over 2 different days; normal: 2 tries in different half-days (before / after 1 PM IST, any days);
 * low: 1 try.
 */
export function triesExhausted(bucket: Bucket, tryTimes: Date[]): boolean {
  if (bucket === 'low') return tryTimes.length >= 1;
  if (bucket === 'normal') return tryTimes.length >= 2 && new Set(tryTimes.map(halfDayKey)).size >= 2;
  return tryTimes.length >= 3 && new Set(tryTimes.map(istDayKey)).size >= 2;
}

/** The IST half-day of an instant: the day number x 2, plus 1 from 13:00. */
function halfDayKey(at: Date): number {
  const shifted = at.getTime() + IST_OFFSET_MS;
  const day = Math.floor(shifted / DAY_MS);
  const minute = Math.floor((shifted - day * DAY_MS) / 60_000);
  return day * 2 + (minute >= 13 * 60 ? 1 : 0);
}

export interface PriorityFacts {
  paid: boolean;
  /** Registered with consent. */
  registered: boolean;
  /** Registered and past the first step (assumption, see the report: "registered" in P1 means further along). */
  furtherAlong: boolean;
  isBusiness: boolean;
  isReferralPartner: boolean;
  /** Most rings on any single IST day. */
  maxRingsInOneDay: number;
  totalRings: number;
  askedForCall: boolean;
  /** Their trade or area matches an open vacancy. */
  matchesOpenVacancy: boolean;
}

/** Priority on arrival. P1 handle now; P2 same day; P3 everyone else. */
export function arrivalPriority(f: PriorityFacts): Priority {
  if (f.paid || (f.registered && f.furtherAlong) || f.isBusiness || f.isReferralPartner || f.maxRingsInOneDay >= 3 || f.askedForCall) return 1;
  if (f.registered || f.matchesOpenVacancy || f.totalRings >= 2) return 2;
  return 3;
}

/** Whole office minutes (Mon-Sat 9:00-19:00 IST) between two instants. */
export function officeMinutesBetween(from: Date, to: Date): number {
  if (to.getTime() <= from.getTime()) return 0;
  let total = 0;
  let dayStart = Math.floor((from.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
  while (dayStart < to.getTime()) {
    const dow = new Date(dayStart + IST_OFFSET_MS).getUTCDay();
    if (!OFFICE_CLOSED_DAYS.includes(dow)) {
      const open = dayStart + OFFICE_OPEN_MINUTE * 60_000;
      const close = dayStart + OFFICE_CLOSE_MINUTE * 60_000;
      const a = Math.max(open, from.getTime());
      const b = Math.min(close, to.getTime());
      if (b > a) total += Math.floor((b - a) / 60_000);
    }
    dayStart += DAY_MS;
  }
  return total;
}

/**
 * The priority now: a lead untouched for 4 OFFICE hours moves up one level (P3 to P2, P2 to P1). `untouchedSince` is the
 * first ring of the open cycle when nobody has tried or messaged them yet, else null (nothing ages).
 */
export function effectivePriority(base: Priority, untouchedSince: Date | null, now: Date, clock?: WorkClock): Priority {
  if (!untouchedSince) return base;
  const minutes = clock ? clock.minutesBetween(untouchedSince, now) : officeMinutesBetween(untouchedSince, now);
  if (minutes < AGING_OFFICE_HOURS * 60) return base;
  return base === 3 ? 2 : base === 2 ? 1 : 1;
}

export { HOUR_MS };
