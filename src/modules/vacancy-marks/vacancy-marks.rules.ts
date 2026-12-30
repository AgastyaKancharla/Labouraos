import { BadRequestException } from '@nestjs/common';
import { istDateValue, istDayStartUtc } from '../telephony/call-agent-load';

/**
 * The Result of a call about one person for one vacancy (owner, 26 Dec 2026, the vacancy work card). Pure rules: the list of
 * results, what each needs, how tries are counted, who may undo. Nothing here reads the database.
 *
 * Money and hits: a result never touches money and never makes a hit. "No answer" is one more try, nothing else.
 */
export const MARK_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'] as const;
/** Seniors who may undo anyone's mark in their scope, at any time. */
export const SENIOR_UNDO_ROLES: readonly string[] = ['team_lead', 'manager', 'ceo'];

/** What the agent picks. The first five are marks; the last two use the existing contact blocks (call-outcomes.ts). */
export const MARK_RESULTS = ['interested', 'no_answer', 'call_back', 'not_for_job', 'not_looking', 'never_call', 'wrong_number'] as const;
export type MarkResult = (typeof MARK_RESULTS)[number];
export const STORED_MARK_KINDS = ['interested', 'no_answer', 'call_back', 'not_for_job', 'not_looking'] as const;
export type StoredMarkKind = (typeof STORED_MARK_KINDS)[number];

export const NOT_FOR_JOB_REASONS = ['too_far', 'pay_too_low', 'shift', 'kind_of_work', 'wants_another_job', 'other'] as const;
export type NotForJobReason = (typeof NOT_FOR_JOB_REASONS)[number];
export const NOT_LOOKING_REASONS = ['got_job', 'left_city', 'later'] as const;
export type NotLookingReason = (typeof NOT_LOOKING_REASONS)[number];

export const NOTE_MIN = 3;
export const NOTE_MAX = 200;
/** "Hard to reach": this many tries on this many different days (owner, 26 Dec 2026: 3 tries on 3 different days). */
export const HARD_TO_REACH_TRIES = 3;
export const HARD_TO_REACH_DAYS = 3;
/** A date typed for "call back" or "not looking now" can be at most this far ahead. */
export const CALL_BACK_MAX_DAYS = 60;
export const NOT_LOOKING_MAX_DAYS = 365;
const DAY_MS = 86_400_000;

export interface ValidMark {
  result: MarkResult;
  reason: string | null;
  note: string | null;
  /** IST calendar date as a @db.Date value. */
  untilDate: Date | null;
  callBackAt: Date | null;
  callRecordId: string | null;
}

function text(value: unknown, name: string, max = NOTE_MAX): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new BadRequestException(`${name} must be text`);
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;
  if (trimmed.length > max) throw new BadRequestException(`${name} is too long (at most ${max} characters)`);
  // A phone number never goes into a note (a mark is shown to many people).
  if (/\d(?:[\s.-]?\d){7,}/.test(trimmed)) throw new BadRequestException(`${name} must not hold a phone number`);
  return trimmed;
}

/** `YYYY-MM-DD` to the date value, or throws. */
function dateOnly(value: unknown, name: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException(`${name} must be a date (YYYY-MM-DD)`);
  const at = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${name} is not a real date`);
  return at;
}

export function validateMark(input: Record<string, unknown>, now: Date): ValidMark {
  const result = input.result;
  if (typeof result !== 'string' || !(MARK_RESULTS as readonly string[]).includes(result)) {
    throw new BadRequestException(`result must be one of: ${MARK_RESULTS.join(', ')}`);
  }
  const note = text(input.note, 'note');
  const callRecordId = typeof input.callRecordId === 'string' && input.callRecordId.trim() ? input.callRecordId.trim() : null;
  const base: ValidMark = { result: result as MarkResult, reason: null, note, untilDate: null, callBackAt: null, callRecordId };
  const today = istDateValue(now);
  switch (result as MarkResult) {
    case 'not_for_job': {
      const reason = input.reason;
      if (typeof reason !== 'string' || !(NOT_FOR_JOB_REASONS as readonly string[]).includes(reason)) {
        throw new BadRequestException(`reason must be one of: ${NOT_FOR_JOB_REASONS.join(', ')}`);
      }
      if (reason === 'other' && (note?.length ?? 0) < NOTE_MIN) throw new BadRequestException(`Write a short note (at least ${NOTE_MIN} characters) when the reason is other`);
      return { ...base, reason };
    }
    case 'not_looking': {
      const reason = input.reason;
      if (typeof reason !== 'string' || !(NOT_LOOKING_REASONS as readonly string[]).includes(reason)) {
        throw new BadRequestException(`reason must be one of: ${NOT_LOOKING_REASONS.join(', ')}`);
      }
      const until = dateOnly(input.untilDate, 'untilDate');
      if (until.getTime() <= today.getTime()) throw new BadRequestException('untilDate must be a day after today');
      if (until.getTime() - today.getTime() > NOT_LOOKING_MAX_DAYS * DAY_MS) throw new BadRequestException(`untilDate can be at most ${NOT_LOOKING_MAX_DAYS} days ahead`);
      return { ...base, reason, untilDate: until };
    }
    case 'call_back': {
      const raw = input.callBackAt;
      const at = typeof raw === 'string' ? new Date(raw) : null;
      if (!at || Number.isNaN(at.getTime())) throw new BadRequestException('callBackAt must be a date and time');
      if (at.getTime() <= now.getTime()) throw new BadRequestException('callBackAt must be in the future');
      if (at.getTime() - now.getTime() > CALL_BACK_MAX_DAYS * DAY_MS) throw new BadRequestException(`callBackAt can be at most ${CALL_BACK_MAX_DAYS} days ahead`);
      return { ...base, callBackAt: at, untilDate: istDateValue(at) };
    }
    default:
      return base;
  }
}

/** "vacancyId|jobSeekerId|kind": the unique key of a live mark. `no_answer` has none (every try is a row). */
export function liveKeyOf(vacancyId: string, jobSeekerId: string, kind: StoredMarkKind): string | null {
  return kind === 'no_answer' ? null : `${vacancyId}|${jobSeekerId}|${kind}`;
}

export interface TriesSummary {
  tries: number;
  /** Different IST days the tries fell on. */
  days: number;
  lastAt: Date | null;
  hardToReach: boolean;
}

/** Tries = every unanswered attempt (a no-answer mark or an unanswered call), counted once; hard to reach = 3 tries on 3 days. */
export function triesSummary(attempts: ReadonlyArray<{ at: Date }>): TriesSummary {
  const days = new Set(attempts.map((a) => istDayStartUtc(a.at).getTime()));
  const lastAt = attempts.reduce<Date | null>((best, a) => (best === null || a.at.getTime() > best.getTime() ? a.at : best), null);
  return { tries: attempts.length, days: days.size, lastAt, hardToReach: attempts.length >= HARD_TO_REACH_TRIES && days.size >= HARD_TO_REACH_DAYS };
}

/**
 * Who may undo a mark: the agent who made it, the same IST day; a Team Lead, Manager or the CEO any time (the service has
 * already checked the mark is inside his own scope). Anyone else, never.
 */
export function mayUndo(actor: { id: string; role: string }, mark: { staffId: string; createdAt: Date }, now: Date): boolean {
  if (SENIOR_UNDO_ROLES.includes(actor.role)) return true;
  if (actor.role !== 'call_agent' && actor.role !== 'field_agent') return false;
  return mark.staffId === actor.id && istDayStartUtc(mark.createdAt).getTime() === istDayStartUtc(now).getTime();
}

/** A removed person: any "not for this job" mark that is still live. */
export function removesFromList(mark: { kind: string; liftedAt: Date | null }): boolean {
  return mark.kind === 'not_for_job' && mark.liftedAt === null;
}

/** Hidden from every vacancy list until the date (a @db.Date value; the day itself is still hidden). */
export function hidesEverywhere(mark: { kind: string; liftedAt: Date | null; untilDate: Date | null }, now: Date): boolean {
  return mark.kind === 'not_looking' && mark.liftedAt === null && mark.untilDate !== null && mark.untilDate.getTime() >= istDateValue(now).getTime();
}
