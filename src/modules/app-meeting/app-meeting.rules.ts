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

// ─── The new app (switches app_pay_to_apply and app_requests, docs §30) ──

/** Why a job seeker said no to an interview (the four reasons of the app). Kept for us; never a hit and not told to the business. */
export const DECLINE_REASONS = ['better_pay', 'too_far', 'by_mistake', 'other'] as const;
export const isDeclineReason = (value: unknown): value is (typeof DECLINE_REASONS)[number] => typeof value === 'string' && (DECLINE_REASONS as readonly string[]).includes(value);

/** "It did not happen": kept as the answer, and staff look at the interview. */
export const DID_NOT_HAPPEN = 'did_not_happen';

export const DAY_PARTS = ['morning', 'afternoon', 'evening'] as const;
export type DayPart = (typeof DAY_PARTS)[number];
export interface FreeTime { date: string; part: DayPart }
/** Days ahead a free time may be, and how many he may tick. */
export const FREE_TIME_DAYS = 14;
export const MAX_FREE_TIMES = 12;

/** The clock hours of each part, inside the hours interviews may start. A part with no such hour is left out. */
export function dayPartHours(window: { from: string; to: string }): Partial<Record<DayPart, { from: string; to: string }>> {
  const hours: Record<DayPart, [string, string]> = { morning: ['00:00', '11:59'], afternoon: ['12:00', '15:59'], evening: ['16:00', '23:59'] };
  const out: Partial<Record<DayPart, { from: string; to: string }>> = {};
  for (const part of DAY_PARTS) {
    const from = hours[part][0] > window.from ? hours[part][0] : window.from;
    const to = hours[part][1] < window.to ? hours[part][1] : window.to;
    if (from <= to) out[part] = { from, to };
  }
  return out;
}

/** An Indian day (YYYY-MM-DD) and clock time (HH:MM) of a moment. */
export function istClock(at: Date): { date: string; time: string } {
  const ist = new Date(at.getTime() + 5.5 * HOUR_MS).toISOString();
  return { date: ist.slice(0, 10), time: ist.slice(11, 16) };
}

/** The ticked free times, each once and in order, or null when they cannot be used. */
export function readFreeTimes(value: unknown, hours: Partial<Record<DayPart, { from: string; to: string }>>, earliest: Date): FreeTime[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_FREE_TIMES) return null;
  const last = istClock(new Date(earliest.getTime() + FREE_TIME_DAYS * 24 * HOUR_MS)).date;
  const first = istClock(earliest);
  const out = new Map<string, FreeTime>();
  for (const row of value) {
    const { date, part } = (row ?? {}) as { date?: unknown; part?: unknown };
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return null;
    const window = typeof part === 'string' ? hours[part as DayPart] : undefined;
    // The part must still hold an hour he can be asked for.
    if (!window || date < first.date || date > last || (date === first.date && window.to < first.time)) return null;
    out.set(`${date}:${String(part)}`, { date, part: part as DayPart });
  }
  const order = (row: FreeTime) => `${row.date}:${DAY_PARTS.indexOf(row.part)}`;
  return [...out.values()].sort((a, b) => order(a).localeCompare(order(b)));
}

export function insideFreeTimes(at: Date, free: readonly FreeTime[], hours: Partial<Record<DayPart, { from: string; to: string }>>): boolean {
  const { date, time } = istClock(at);
  return free.some((row) => row.date === date && hours[row.part] !== undefined && time >= hours[row.part]!.from && time <= hours[row.part]!.to);
}

export function freeTimesOf(value: unknown): FreeTime[] {
  return Array.isArray(value) ? (value as FreeTime[]).filter((row) => typeof row?.date === 'string' && (DAY_PARTS as readonly string[]).includes(row.part)) : [];
}
