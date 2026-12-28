/**
 * The matchmaker desk (owner, 28 Dec 2026, design locked 4:42 AM): the shapes the desk, the profile trackers (PR C) and the
 * hit notices (PR C) share.
 */
export const DESK_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'] as const;

export const ANSWERS = ['yes', 'maybe', 'no'] as const;
export type Answer = (typeof ANSWERS)[number];

/** The owner's reasons for "no". The job seeker's are NOT_FOR_JOB_REASONS (vacancy marks). */
export const OWNER_NO_REASONS = ['salary', 'experience', 'distance', 'already_filled', 'other'] as const;

/** full: inside his travel distance and the pay fits. close: a small gap. weak: far, or the pay is well short. */
export type FitLabel = 'full' | 'close' | 'weak';

export type CallState = 'call_back_due' | 'tried' | 'never_called' | 'called';

/** `JobSeekerHit.noticeStatus`. delivered = an answered, recorded call told him. */
export type HitNoticeStatus = 'sent' | 'delivered' | 'call_task' | 'failed';

export const BOOKING_MODES = ['in_person', 'phone'] as const;
export type BookingMode = (typeof BOOKING_MODES)[number];

/** The seven dots of one job seeker and one vacancy, the same on the desk and on both profiles. */
export const PROGRESS_STEPS = ['said_yes', 'owner_yes', 'booked', 'went', 'result', 'paid', 'joined'] as const;
export type ProgressStepKey = (typeof PROGRESS_STEPS)[number];
export interface ProgressStep {
  key: ProgressStepKey;
  at: Date | null;
  /** A staff id, "app", or null. */
  by: string | null;
}

export const OPINIONS = ['good', 'ok', 'not_good'] as const;
export type Opinion = (typeof OPINIONS)[number];
