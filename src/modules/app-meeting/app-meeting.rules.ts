import { calculateGst, calculatePlacementFee } from '../../common/money/money';

/**
 * Paid interviews in the Laboura app (switch app_interviews, off by default; the owner's flow of 26 Dec 2026, 12:07 AM):
 * - looking, Interested and matching are free on both sides;
 * - the business pays first, for each position: "single" (the fixed fee: one person, one interview) or "full" (the percent
 *   of the pay, in full before the first interview: up to three people one after the other, plus the replacement promise);
 * - then the job seeker pays the registration fee once and passes the ID check; without that in 24 hours the business
 *   picks someone else on the same payment;
 * - afterwards both answer Selected or Not selected. Selected closes the position; no answer from the business, or answers
 *   that differ, keep the next person locked; a no-show gives one free rebooking for the position.
 * The numbers are settings (PricingPolicy.app*), frozen on the position when it is bought. No database here.
 */
export const POSITION_PAYMENT_TYPE = 'position_fee';
/** Payment.refundKind of a position fee staff gave back by hand. */
export const POSITION_REFUND_KIND = 'position_fee';

export const POSITION_PLANS = ['single', 'full'] as const;
export type PositionPlan = (typeof POSITION_PLANS)[number];
export function isPositionPlan(value: unknown): value is PositionPlan {
  return typeof value === 'string' && (POSITION_PLANS as readonly string[]).includes(value);
}

/** Still going on: this person holds the position's place. */
export const LIVE_MEETING = ['waiting_payment', 'needs_times', 'waiting_seeker', 'booked', 'check'];
/** Counts toward the interviews one job seeker fee covers. */
export const COUNTED_FOR_SEEKER = ['needs_times', 'waiting_seeker', 'booked', 'check', 'selected', 'not_selected', 'no_show'];

export const MAX_TIMES = 3;
/** After "Not selected" the job seeker has this long to say something different before the next person opens. */
export const OTHER_ANSWER_HOURS = 24;
const HOUR_MS = 60 * 60 * 1000;

export interface PositionPrice { feePaise: number; gstPaise: number; totalPaise: number; feePercent: number | null; salaryBasisPaise: number | null }

/** What one position costs, in paise. GST goes on top for a business. */
export function positionPrice(plan: PositionPlan, input: { fixedFeePaise: number; feePercent: number; gstPercent: number; monthlyPayPaise: number }): PositionPrice {
  const feePaise = plan === 'single' ? input.fixedFeePaise : calculatePlacementFee(input.monthlyPayPaise, input.feePercent);
  const gstPaise = calculateGst(feePaise, input.gstPercent);
  return {
    feePaise, gstPaise, totalPaise: feePaise + gstPaise,
    feePercent: plan === 'full' ? input.feePercent : null,
    salaryBasisPaise: plan === 'full' ? input.monthlyPayPaise : null,
  };
}

/** The last "Not selected" can still be contradicted by the job seeker. */
export function waitingForSeekerAnswer(meeting: { status: string; seekerAnswer: string | null; businessAnsweredAt: Date | null }, now: Date): boolean {
  return meeting.status === 'not_selected' && meeting.seekerAnswer === null && meeting.businessAnsweredAt !== null
    && now.getTime() < meeting.businessAnsweredAt.getTime() + OTHER_ANSWER_HOURS * HOUR_MS;
}

/** Clause 7.0 of the business agreement in the app (owner, 27 Dec 2026): paid, and no interview took place in this many days. */
export const MONEY_BACK_DAYS = 30;
/** The interview took place, or may have: the money-back promise for its position is over. */
const TOOK_PLACE = ['check', 'selected', 'not_selected'];

/**
 * The clock of that promise, for the owner's screen. Null when nothing is paid, the position is closed, or an interview took
 * place (also one whose time has passed and waits for an answer). `daysLeft` 0: he can ask for the money now.
 */
export function moneyBack(
  position: { status: string; paidAt: Date | null },
  meetings: ReadonlyArray<{ status: string; slotStartsAt: Date | null }>,
  now: Date,
): { paidAt: Date; until: Date; days: number; daysLeft: number } | null {
  if (position.paidAt === null || ['cancelled', 'filled'].includes(position.status)) return null;
  if (meetings.some((m) => TOOK_PLACE.includes(m.status) || (m.status === 'booked' && m.slotStartsAt !== null && m.slotStartsAt.getTime() <= now.getTime()))) return null;
  const until = new Date(position.paidAt.getTime() + MONEY_BACK_DAYS * 24 * HOUR_MS);
  return { paidAt: position.paidAt, until, days: MONEY_BACK_DAYS, daysLeft: Math.max(0, Math.ceil((until.getTime() - now.getTime()) / (24 * HOUR_MS))) };
}

/** May the business pick the next person on this position now? */
export function positionOpenForNext(
  position: { status: string; peopleAllowed: number; peopleUsed: number },
  meetings: ReadonlyArray<{ status: string; seekerAnswer: string | null; businessAnsweredAt: Date | null }>,
  now: Date,
): boolean {
  return position.status === 'open' && position.peopleUsed < position.peopleAllowed
    && !meetings.some((m) => LIVE_MEETING.includes(m.status) || waitingForSeekerAnswer(m, now));
}

/** What the end of one interview does to its position. Selected fills it; a no-show uses a free rebooking while one is left. */
export function afterMeeting(
  position: { peopleAllowed: number; peopleUsed: number; rebookingsAllowed: number; rebookingsUsed: number },
  outcome: 'selected' | 'not_selected' | 'no_show' | 'cancelled',
): { status: 'open' | 'filled' | 'used'; peopleUsed: number; rebookingsUsed: number } {
  let { peopleUsed, rebookingsUsed } = position;
  if (outcome === 'selected') return { status: 'filled', peopleUsed, rebookingsUsed };
  if (outcome === 'cancelled') peopleUsed -= 1;
  if (outcome === 'no_show' && rebookingsUsed < position.rebookingsAllowed) {
    peopleUsed -= 1;
    rebookingsUsed += 1;
  }
  peopleUsed = Math.max(0, peopleUsed);
  return { status: peopleUsed >= position.peopleAllowed ? 'used' : 'open', peopleUsed, rebookingsUsed };
}
