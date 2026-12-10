import { BadRequestException } from '@nestjs/common';

export const COURSE_KINDS = ['orientation', 'compliance', 'skill'] as const;
export const TRAINING_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'finance', 'hr', 'quality_auditor'] as const;

/** A newly assigned course is due this many days later unless HR picks a date. */
export const DEFAULT_DUE_DAYS = 14;
/** "Expiring soon" on the board: certificates that run out within this many days. */
export const EXPIRING_SOON_DAYS = 30;

export type TrainingStatus = 'assigned' | 'overdue' | 'completed' | 'failed' | 'expired';

export interface RecordFacts {
  dueOn: Date;
  completedOn: Date | null;
  passed: boolean | null;
  validUntil: Date | null;
}

/** Where one record stands today (`today` is the IST calendar day as a UTC midnight). */
export function statusOf(r: RecordFacts, today: Date): TrainingStatus {
  if (!r.completedOn) return r.dueOn.getTime() < today.getTime() ? 'overdue' : 'assigned';
  if (r.passed === false) return 'failed';
  if (r.validUntil && r.validUntil.getTime() < today.getTime()) return 'expired';
  return 'completed';
}

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * 86_400_000);
}

export function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

/** What completing a course records: the pass result and the date the certificate runs out. */
export function outcome(args: { passMarkPercent: number | null; validForMonths: number | null; scorePercent: number | null; completedOn: Date }) {
  const { passMarkPercent, validForMonths, scorePercent, completedOn } = args;
  if (passMarkPercent !== null) {
    if (scorePercent === null) throw new BadRequestException('This course has a pass mark: give the score');
    const passed = scorePercent >= passMarkPercent;
    return { passed, validUntil: passed && validForMonths ? addMonths(completedOn, validForMonths) : null };
  }
  return { passed: true, validUntil: validForMonths ? addMonths(completedOn, validForMonths) : null };
}
