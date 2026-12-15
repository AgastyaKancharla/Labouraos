/** Fixed lists for probation, reviews, improvement plans and the scorecard (HR waves 5 and 6). */
export const REVIEW_KINDS = ['probation', 'yearly', 'adhoc'] as const;
export const PROBATION_DECISIONS = ['confirm', 'extend', 'end'] as const;
export const PIP_OUTCOMES = ['passed', 'extended', 'exit'] as const;

/** Ratings are 1 to 5 by these keys, never by position. */
export const RATING_QUESTIONS = ['work_quality', 'attendance_punctuality', 'teamwork', 'learning', 'customer_handling'] as const;

/** Probation can be extended by at most 3 months (model standing orders: 6 + 3). */
export const PROBATION_MAX_EXTENSION_MONTHS = 3;
/** The Team Lead and HR are reminded this many days before probation ends. */
export const PROBATION_REMINDER_DAYS = 14;
export const PIP_MIN_DAYS = 30;
export const PIP_MAX_DAYS = 60;
export const PIP_MAX_GOALS = 5;
export const REVIEW_TEXT_MAX = 600;
/** The most people one scorecard table lists. */
export const SCORECARD_BOARD_LIMIT = 300;
