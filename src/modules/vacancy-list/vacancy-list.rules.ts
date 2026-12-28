import type { CanBook, VacancyStep } from './vacancy-list.types';

/** Pure rules of the Vacancies pages (owner, locked 28 Dec 2026). Nothing here reads the database. */

export interface JobState {
  status: string;
  /** The business has signed our agreement (the only gate before candidates are shown, owner 27 Dec 2026). */
  signed: boolean;
  /** Paused, suspended or rejected: the software refuses a booking today. */
  stopped: boolean;
  /** `upfrontFirstHireDue`: the first-hire fee is needed before an interview (starter and guarantee plans, owner 22 Dec 2026). */
  feeDue: boolean;
}

/** A job waiting for the Team Lead's check is still waiting to be confirmed, so it counts with "owner confirms". */
const WAITING = ['awaiting_confirmation', 'pending_tl_check'];

export function canBookOf(job: JobState): CanBook {
  if (job.status === 'draft') return 'draft';
  if (WAITING.includes(job.status)) return 'after_owner_confirms';
  if (!job.signed) return 'after_signing';
  if (job.stopped) return 'business_stopped';
  return job.feeDue ? 'after_499' : 'can_book_now';
}

/** The first thing missing; each job is in exactly one. */
export function stepOf(job: JobState & { ourPeople: number }): VacancyStep {
  const can = canBookOf(job);
  if (can === 'draft') return 'draft';
  if (can === 'after_owner_confirms') return 'owner_not_confirmed';
  if (can === 'after_signing') return 'not_signed';
  if (can === 'business_stopped') return 'business_stopped';
  if (can === 'after_499') return 'fee_needed';
  return job.ourPeople === 0 ? 'nobody_of_ours' : 'call_people';
}

/** As on the locked prototype: can book, then waits for the fee, then everything not signed or not confirmed, then stopped. */
const BOOK_RANK: Record<CanBook, number> = { can_book_now: 0, after_499: 1, after_signing: 2, after_owner_confirms: 2, draft: 2, business_stopped: 3 };

export const distanceBand = (km: number | null): number => (km === null ? 3 : km <= 10 ? 0 : km <= 25 ? 1 : 2);

export interface Sortable {
  canBook: CanBook;
  distanceKm: number | null;
  addedAt: string;
  code: string;
}

/**
 * With a place to measure from: within 10 km, then 25 km, then far (no location last); inside each band can-book-now first,
 * then nearest. Without one: can-book-now first, then oldest.
 */
export function sortJobs<T extends Sortable>(jobs: T[], near: boolean): T[] {
  return [...jobs].sort((a, b) => {
    const first = near
      ? distanceBand(a.distanceKm) - distanceBand(b.distanceKm) || BOOK_RANK[a.canBook] - BOOK_RANK[b.canBook] || (a.distanceKm ?? 0) - (b.distanceKm ?? 0)
      : BOOK_RANK[a.canBook] - BOOK_RANK[b.canBook];
    return first || a.addedAt.localeCompare(b.addedAt) || a.code.localeCompare(b.code);
  });
}

export function monthlyPaise(paise: number, period: string | null, daysPerMonth: number): number {
  return period === 'daily' ? paise * daysPerMonth : paise;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}
