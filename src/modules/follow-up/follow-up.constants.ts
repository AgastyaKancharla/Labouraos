export const FOLLOW_UP_KINDS = [
  'not_selected_day_7',
  'not_selected_day_30',
  'not_selected_day_90',
  'placement_check_in_day_7',
  'placement_check_in_day_30',
  'refund_check',
  'exit_call',
  'repeat_business_day_30',
  'repeat_business_day_61',
  // CEO "Remind the agent" on the close-to-a-refund list (priority call).
  'refund_priority_call',
  // 4 Dec 2026: the job seeker or the business asked to change an interview's time (or he said yes
  // after the time had passed). Closed by "Change time" / "Cancel interview" on the interview.
  'interview_time_change',
  // 5 Dec 2026: the fee was paid after the joining date; call the job seeker and agree a new date.
  'joining_date_agree',
  // 12 Dec 2026 (matchmaker console): chase the owner for an interview result nobody has recorded (from the next
  // morning, interview-result-chase.ts), and chase the owner to pay the fee of a selection (a selection is never
  // cancelled for being unpaid). Both close themselves; see matchmaker-chase.service.ts.
  'interview_result_chase',
  'fee_chase',
  // Laboura app (switch app_jobs_and_people): the job seeker and the business both said Interested. Staff call both and book
  // the interview as usual (vacancy/mutual-interest-task.ts). One task per job seeker and vacancy.
  'mutual_interest',
  // Laboura app: the shop check did not pass by itself (vacancy/shop-check-task.ts). One call to the owner decides.
  'app_shop_check',
] as const;

export type FollowUpKind = (typeof FOLLOW_UP_KINDS)[number];

export const FOLLOW_UP_STATUSES = ['pending', 'done', 'missed'] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

export const FOLLOW_UP_ANSWERS = [
  'working_at_introduced_business',
  'working_elsewhere',
  'not_working',
  'no_answer',
] as const;

export type FollowUpAnswer = (typeof FOLLOW_UP_ANSWERS)[number];

/** A time-change task closed by hand after a call: nothing to change (the interview itself closes it otherwise). */
export const TIME_CHANGE_ANSWERS = ['no_change_needed'] as const;

/** Follow-up task kind opened when the fee is paid after the joining date (joining-date-task.ts), and its one answer. */
export const JOINING_DATE_TASK_KIND = 'joining_date_agree';
export const JOINING_DATE_ANSWERS = ['new_date_agreed'] as const;

/** A shop check call: the shop is real, or it is not (its jobs are then hidden in the app). */
export const SHOP_CHECK_ANSWERS = ['shop_ok', 'shop_not_ok'] as const;

/** A "Both said Interested" task: the interview is booked (on the usual booking screen), or the two are not going ahead. */
export const MUTUAL_INTEREST_ANSWERS = ['interview_booked', 'not_going_ahead'] as const;

/**
 * N4 repeat-business reminders (confirmed 11 Nov): tasks for the business's account
 * agent. Day 30 after an employee joins: "is the employee doing well? any other
 * staff needed?". The day after the 60-day guarantee ends (day 61 with the seeded
 * replacementWindowDays): "guarantee complete — next vacancy, and would you refer
 * another business?".
 */
export const REPEAT_BUSINESS_KINDS = ['repeat_business_day_30', 'repeat_business_day_61'] as const;
export type RepeatBusinessKind = (typeof REPEAT_BUSINESS_KINDS)[number];

/** Days after a joining for the first repeat-business call. */
export const REPEAT_BUSINESS_CHECK_IN_DAYS = 30;

/** What the owner said on a repeat-business call. */
export const REPEAT_BUSINESS_ANSWERS = [
  'needs_more_staff',
  'no_staff_needed_now',
  'no_answer',
] as const;
export type RepeatBusinessAnswer = (typeof REPEAT_BUSINESS_ANSWERS)[number];

export function isRepeatBusinessKind(kind: string): kind is RepeatBusinessKind {
  return (REPEAT_BUSINESS_KINDS as readonly string[]).includes(kind);
}

export const ALLOWED_FOLLOW_UP_CALL_PURPOSES = [
  'follow_up',
  'check_in',
  'refund_check',
  'exit_call',
] as const;

/**
 * The two matchmaker chase kinds (owner decision 12 Dec 2026). They go to a call agent in the matchmaker lane
 * (never handed to a teammate on leave: the sweep re-routes them); a field agent who booked the interview only sees them.
 */
export const INTERVIEW_RESULT_CHASE_KIND = 'interview_result_chase';
export const FEE_CHASE_KIND = 'fee_chase';
export const MATCHMAKER_FOLLOW_UP_KINDS = [INTERVIEW_RESULT_CHASE_KIND, FEE_CHASE_KIND] as const;
export function isMatchmakerChaseKind(kind: string): boolean {
  return (MATCHMAKER_FOLLOW_UP_KINDS as readonly string[]).includes(kind);
}

/** "Mark chasing": the note kept on the task, at most this long (never copied into the audit log). */
export const CHASE_NOTE_MAX_LENGTH = 300;
/** "Mark chasing": the next call time may not be further away than this. */
export const CHASE_NEXT_CALL_MAX_DAYS = 14;
