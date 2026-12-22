/**
 * When each repeating background job runs.
 *
 * Laboura works on India time, so every once-a-day job is a cron pattern read
 * in Asia/Kolkata (BullMQ passes `tz` to its cron parser). Without `tz` a
 * pattern is read in UTC, and '0 0 * * *' fires at 05:30 IST instead of
 * midnight. Plain `every: 86_400_000` is not used for daily jobs: it fires
 * 24 hours after whenever the worker first started, so the time of day drifts
 * with each fresh deploy.
 *
 * The short-interval jobs (every minute, 5 minutes, 15 minutes) are the same in
 * any time zone, so they keep a fixed interval.
 *
 * Times are staggered so the nightly jobs do not all hit the database at once.
 */
export const JOB_TIME_ZONE = 'Asia/Kolkata';

export const DAILY_JOB_PATTERNS = {
  /** Midnight: the calling day that just ended is complete. */
  noPickupEvaluation: '0 0 * * *',
  /** Midnight: closes any working day an agent forgot to log out of. */
  forgottenLogout: '0 0 * * *',
  placementCompletion: '15 0 * * *',
  claimOverdue: '30 0 * * *',
  /** The ₹499 first-hire work (refunds, paid-outside records, invoices) and full vacancies. 06:15 IST; was "joiningReward" until 15 Dec 2026. */
  firstHireDaily: '45 0 * * *',
  patternFlags: '0 1 * * *',
  /** Quiet hours: deletes and anonymises records past their keeping period. */
  retentionCleanup: '0 2 * * *',
  /** After the clean-up, so a file deleted for retention is also removed from the copy the same night. */
  fileBackup: '30 3 * * *',
  /** Before the working day, so agents see today's follow-up tasks at login. */
  followUp: '0 6 * * *',
  /** N3: after the follow-ups, so Team Leads see today's shortage tasks at login. */
  shortageTasks: '15 6 * * *',
  /** N5: the win-back call list is ready before the working day starts. */
  winBack: '30 6 * * *',
  /** Customer app v3 (6 Dec 2026): 9 AM, when the app's quiet hours end — "interviews today" to each business. */
  businessInterviewDay: '0 9 * * *',
  /** Audit feedback to agents: runs every morning, tells people only on a Monday (last week) and on the 1st (last month). */
  qualitySummary: '15 9 * * *',
  /** HR data retention (plan 5.6): after the general retention clean-up, in quiet hours. Dry run until the lawyer confirms. */
  hrRetention: '30 2 * * *',
} as const;

export type DailyJobName = keyof typeof DAILY_JOB_PATTERNS;

export interface IndiaCronRepeat {
  pattern: string;
  tz: typeof JOB_TIME_ZONE;
}

/** The BullMQ repeat options for a once-a-day job, read in India time. */
export function dailyInIndia(job: DailyJobName): IndiaCronRepeat {
  return { pattern: DAILY_JOB_PATTERNS[job], tz: JOB_TIME_ZONE };
}

/** The same, for an explicit pattern (used by callers that override the time). */
export function cronInIndia(pattern: string): IndiaCronRepeat {
  return { pattern, tz: JOB_TIME_ZONE };
}

/** Once-a-week jobs, read in India time like the daily ones. */
export const WEEKLY_JOB_PATTERNS = {
  /** MG-Reports: "sent every Monday at 9 AM" — last week's report for each Manager and the CEO. */
  weeklyReport: '0 9 * * 1',
} as const;

export type WeeklyJobName = keyof typeof WEEKLY_JOB_PATTERNS;

/** The BullMQ repeat options for a once-a-week job, read in India time. */
export function weeklyInIndia(job: WeeklyJobName): IndiaCronRepeat {
  return { pattern: WEEKLY_JOB_PATTERNS[job], tz: JOB_TIME_ZONE };
}

export const INTERVAL_JOB_MS = {
  /** Overnight build (21 Dec 2026): the inbox projector (shadow), every minute. */
  inboxProject: 60_000,
  interviewReply: 60_000,
  /** Phase 21 Task 6: bells that change with the clock (escalation, idle, break overrun). */
  notificationSweep: 5 * 60 * 1000,
  /** Customer app pushes (Agent C): what is due, every minute; a "send now" kick makes most go at once. */
  customerPush: 60_000,
  /**
   * Customer app: unfinished sign-ups (reminders at 7 min and 4 h, call tasks, closing). Every 2 minutes
   * (10 Dec 2026, was 5): the owner's "steps left" WhatsApp goes 7 to 9 minutes after they stop.
   */
  signupTracker: 2 * 60 * 1000,
  /** WhatsApp (rev 202): hand out conversations and partner leads, waiting bells, event messages. */
  whatsappInbox: 2 * 60 * 1000,
  /** 21 Nov fixes: missed calls handed out (target: first call back within 30 minutes), their bells, no-shows. */
  callWorkSweep: 5 * 60 * 1000,
} as const;
