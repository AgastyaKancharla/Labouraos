import type { ScorecardBrief } from '../../../scorecards/Scorecards';

/** Shapes and labels of probation, reviews, improvement plans and the scorecard (HR waves 5 and 6). No money anywhere. */
export interface ProbationRow {
  staffId: string;
  code: string;
  name: string;
  role: string;
  teamLeadName: string | null;
  probationEndsOn: string;
  daysLeft: number;
  reminderDue: boolean;
  overdue: boolean;
  reviewDone: boolean;
  lastDecision: string | null;
}

export interface ScorecardBoardRow {
  id: string;
  code: string;
  name: string;
  role: string;
  daysWorked: number;
  absent: number;
  leave: number;
  lateMinutes: number;
  audits: number;
  qualityAverage: number | null;
  /** Call agents (owner, 21 Dec 2026): scorecard points against the points target of the period. */
  scorecard?: { period: string; points: number; pointsTarget: number | null; rag: 'red' | 'amber' | 'green' | null } | null;
}

export interface Scorecard {
  person: { id: string; code: string; name: string; role: string };
  year: number;
  month: number;
  attendance: { full: number; half: number; absent: number; leave: number; lateDays: number; lateMinutes: number };
  quality: { audits: number; average: number | null; criticalFails: number };
  targetsSet: Record<string, number | null> | null;
  /** Call agents (owner, 21 Dec 2026): his scorecard for the period (probation week, or the month after probation). */
  callScorecard?: (ScorecardBrief & { metrics: Array<{ key: string; n: number; label: string; unit: string; value: number | null; target: { min: number; max: number } | null; rag: 'red' | 'amber' | 'green' | null; standing: string }> }) | null;
}

export interface ReviewRow {
  id: string;
  kind: string;
  period: string;
  ratings: Record<string, number>;
  strengths: string | null;
  improve: string | null;
  decision: string | null;
  extendedTo: string | null;
  sharedAt: string | null;
  createdAt: string;
}

export interface PipRow {
  id: string;
  startsOn: string;
  endsOn: string;
  goals: Array<{ text: string }>;
  checkIns: Array<{ on: string; onTrack: boolean; note: string | null }>;
  outcome: string | null;
}

export const RATING_NAME: Record<string, string> = {
  work_quality: 'Quality of work',
  attendance_punctuality: 'Attendance and punctuality',
  teamwork: 'Teamwork',
  learning: 'Learning',
  customer_handling: 'Handling callers and customers',
};
export const REVIEW_KIND_NAME: Record<string, string> = { probation: 'Probation', yearly: 'Yearly', adhoc: 'Other' };
export const DECISION_NAME: Record<string, string> = { confirm: 'Confirm', extend: 'Extend', end: 'End probation' };
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const ROLE_NAME: Record<string, string> = { call_agent: 'Call agent', field_agent: 'Field agent', team_lead: 'Team lead', manager: 'Manager', finance: 'Finance', hr: 'HR' };
