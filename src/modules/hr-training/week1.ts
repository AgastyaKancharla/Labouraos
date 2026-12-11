import { QUALITY_PASS_MARK } from '../screens-team-lead/quality';
import { DueCalendar, addWorkingDays } from '../hr/staff-checklist';

/** The quiz pass mark of the week-1 courses (owner default O9, 11 Dec 2026). HR types the score. */
export const WEEK1_QUIZ_PASS_PERCENT = 80;
/** The quiz is due this many working days after the training ends. */
export const WEEK1_QUIZ_GAP_WORKING_DAYS = 2;
export const WEEK1_TRACKS = ['call_agent', 'field_agent'] as const;
export type Week1Track = (typeof WEEK1_TRACKS)[number];

export const WEEK1: Record<Week1Track, { trainingDays: number; courseKeys: [string, string]; quizKey: string; evidence: { kind: 'audits' | 'visits'; count: number } }> = {
  call_agent: { trainingDays: 3, courseKeys: ['ca_week1_classroom', 'ca_week1_quiz'], quizKey: 'ca_week1_quiz', evidence: { kind: 'audits', count: 3 } },
  field_agent: { trainingDays: 2, courseKeys: ['fa_week1_ride_along', 'fa_week1_quiz'], quizKey: 'fa_week1_quiz', evidence: { kind: 'visits', count: 2 } },
};

export interface SeedCourse {
  key: string;
  title: string;
  summary: string;
  kind: 'orientation' | 'skill';
  roles: string[];
  passMarkPercent: number | null;
}

export const SEED_COURSES: readonly SeedCourse[] = [
  { key: 'ca_week1_classroom', title: 'Call agent week 1: classroom', summary: 'Classroom days for a new call agent: the product, the call flow, the consent and the guarantee wording.', kind: 'orientation', roles: ['call_agent'], passMarkPercent: null },
  { key: 'ca_week1_quiz', title: 'Call agent week 1: quiz', summary: 'The week-1 quiz for a new call agent. HR types the score.', kind: 'skill', roles: ['call_agent'], passMarkPercent: WEEK1_QUIZ_PASS_PERCENT },
  { key: 'fa_week1_ride_along', title: 'Field agent week 1: ride-along', summary: 'Ride-along days with a Team Lead: shop pitch, board photo and proof, the agreement.', kind: 'orientation', roles: ['field_agent'], passMarkPercent: null },
  { key: 'fa_week1_quiz', title: 'Field agent week 1: quiz', summary: 'The week-1 quiz for a new field agent. HR types the score.', kind: 'skill', roles: ['field_agent'], passMarkPercent: WEEK1_QUIZ_PASS_PERCENT },
];

function isWorkingDay(d: Date, cal: DueCalendar): boolean {
  return !cal.weeklyOffDays.includes(d.getUTCDay()) && !cal.holidays.has(d.toISOString().slice(0, 10));
}

/** True when `start` can be training day one: a weekly day off or a holiday cannot. */
export function isTrainingStartDay(start: Date, cal: DueCalendar): boolean {
  return isWorkingDay(start, cal);
}

/**
 * The last training day: the first day counts, so `days` working days end on the (days-1)th working day after it.
 * A start on a day off is never counted as day one: day one is the first working day on or after it, so the agent
 * always gets the full number of working days (start() also refuses such a start date).
 */
export function trainingEndsOn(start: Date, days: number, cal: DueCalendar): Date {
  const first = isWorkingDay(start, cal) ? start : addWorkingDays(start, 1, cal);
  return addWorkingDays(first, Math.max(days - 1, 0), cal);
}

export interface AuditFacts {
  staffId: string;
  scoredByStaffId: string;
  createdAt: Date;
  formVersion: number | null;
  score: number;
  criticalFails: string[];
}

/** An audit that counts for the pass: on the agent's own call, by someone else, on or after the start, new form, passing, no critical fail. */
export function eligibleAudit(a: AuditFacts, staffId: string, since: Date): boolean {
  return a.staffId === staffId && a.scoredByStaffId !== staffId && a.createdAt.getTime() >= since.getTime() && a.formVersion !== null && a.score >= QUALITY_PASS_MARK && a.criticalFails.length === 0;
}

export interface VisitFacts {
  staffId: string | null;
  visitedAt: Date;
  boardPhotoPath: string | null;
  proofAt: Date | null;
  outcomeRecordedAt: Date | null;
  gpsSuspect: boolean;
  geofenceFlag: boolean;
  businessId: string | null;
}

/** A visit that counts: the agent's own, on or after the start, with board photo, proof and outcome, and neither flag. */
export function eligibleVisit(v: VisitFacts, staffId: string, since: Date): boolean {
  return v.staffId === staffId && v.visitedAt.getTime() >= since.getTime() && Boolean(v.boardPhotoPath) && v.proofAt !== null && v.outcomeRecordedAt !== null && !v.gpsSuspect && !v.geofenceFlag && v.businessId !== null;
}
