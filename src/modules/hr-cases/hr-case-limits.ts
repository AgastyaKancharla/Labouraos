/**
 * HR cases: every time limit and every fixed list in one place (plan sections 1.7, 5.4 and 8, questions Q-L5 and Q-L8).
 *
 * LAWYER TO CONFIRM (Q-L): none of the numbers below is a legal rule yet. They are provisional working values
 * so the screens have a timer; the lawyer sets the real ones (a fair process for a company under 300 staff,
 * and the POSH Internal Committee's inquiry limits). Change a number here and nowhere else: no service,
 * screen or test holds its own copy.
 */

/** Days a staff member has to answer a show-cause notice. LAWYER TO CONFIRM (Q-L5). */
export const SHOW_CAUSE_REPLY_DAYS = 3;

/** Whole days of notice before a hearing: the hearing is set at least this far ahead. LAWYER TO CONFIRM (Q-L5). */
export const HEARING_NOTICE_DAYS = 2;

/** Days after a decision in which the staff member may appeal to the CEO. LAWYER TO CONFIRM (Q-L5). */
export const APPEAL_WINDOW_DAYS = 7;

/** Days the owner of a staff grievance has to close it. LAWYER TO CONFIRM (Q-L5, Q-N11). */
export const GRIEVANCE_RESPONSE_DAYS = 15;

/** Days from receiving a POSH complaint to the inquiry's due date. LAWYER TO CONFIRM (Q-L8). */
export const POSH_INQUIRY_DAYS = 90;

export const DAY_MS = 24 * 3600_000;

export const addDays = (from: Date, days: number): Date => new Date(from.getTime() + days * DAY_MS);

/** Disciplinary categories (fixed list; job conduct only). Sexual harassment is a POSH case, never listed here. */
export const DISCIPLINE_CATEGORIES = [
  { key: 'absence', label: 'Absence without leave' },
  { key: 'lateness', label: 'Repeated lateness' },
  { key: 'work_quality', label: 'Work quality or targets' },
  { key: 'confidentiality', label: 'Breach of data or confidentiality' },
  { key: 'false_records', label: 'False or altered records' },
  { key: 'company_property', label: 'Misuse of company property or systems' },
  { key: 'insubordination', label: 'Refusing a lawful instruction' },
  { key: 'conduct', label: 'Conduct towards colleagues or customers' },
  { key: 'other', label: 'Other (explain in the summary)' },
] as const;
export const DISCIPLINE_CATEGORY_KEYS: readonly string[] = DISCIPLINE_CATEGORIES.map((c) => c.key);

export const DISCIPLINE_DECISIONS = ['no_action', 'warning', 'final_warning', 'suspension', 'termination'] as const;
export type DisciplineDecision = (typeof DISCIPLINE_DECISIONS)[number];

/** Appeal outcomes, decided by the CEO. */
export const APPEAL_DECISIONS = ['upheld', 'reduced', 'set_aside'] as const;

export const GRIEVANCE_CATEGORIES = [
  { key: 'workload', label: 'Workload or targets' },
  { key: 'leave_attendance', label: 'Leave or attendance' },
  { key: 'payroll_process', label: 'How payroll was handled' },
  { key: 'manager_conduct', label: 'A manager or team lead' },
  { key: 'colleague_conduct', label: 'A colleague' },
  { key: 'tools_systems', label: 'Tools, systems or devices' },
  { key: 'safety', label: 'Safety at work or in the field' },
  { key: 'other', label: 'Other (explain in the summary)' },
] as const;
export const GRIEVANCE_CATEGORY_KEYS: readonly string[] = GRIEVANCE_CATEGORIES.map((c) => c.key);

export const GRIEVANCE_OUTCOMES = ['resolved', 'upheld', 'not_upheld', 'withdrawn'] as const;

export const POSH_OUTCOMES = ['substantiated', 'not_substantiated', 'withdrawn'] as const;

/** Roles the CEO may flag as Internal Committee members: exactly the roles the POSH routes admit besides the CEO. */
export const POSH_COMMITTEE_ROLES: readonly string[] = ['hr', 'manager'];

/** Longest free text on a case (a short job-only note, never a story). */
export const CASE_TEXT_MAX = 300;
