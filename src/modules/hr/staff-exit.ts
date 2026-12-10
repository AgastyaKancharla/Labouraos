/**
 * Exits (HR wave 4, plan 1.8 and 4.9). The fixed lists live in code: they are rules, not settings. Nothing in
 * this file holds money: the settlement's amounts belong to Finance and the CEO (`finance/settlement-*`), and HR
 * only ever sees its status.
 */
import { BadRequestException } from '@nestjs/common';

export const EXIT_REASONS = ['resignation', 'end_of_probation', 'termination', 'absconding', 'other'] as const;
export type ExitReason = (typeof EXIT_REASONS)[number];

export const REHIRE_MARKS = ['eligible', 'not_eligible', 'review'] as const;
export type RehireMark = (typeof REHIRE_MARKS)[number];

export const NOTICE_OUTCOMES = ['served', 'shortened', 'pay_in_lieu'] as const;
export type ExitNoticeOutcome = (typeof NOTICE_OUTCOMES)[number];

export const EXIT_STATUSES = ['in_progress', 'settled', 'closed'] as const;

/** What HR sees of a settlement: never an amount. */
export type SettlementStatusForHr = 'not_started' | 'prepared' | 'approved' | 'paid';

export function settlementStatusForHr(dbStatus: string | null | undefined): SettlementStatusForHr {
  switch (dbStatus) {
    case 'draft':
      return 'prepared';
    case 'approved':
      return 'approved';
    case 'paid':
      return 'paid';
    default:
      return 'not_started';
  }
}

/** The exit interview: fixed questions rated 1 (poor) to 5 (very good), and one short comment. */
export const INTERVIEW_QUESTIONS: readonly { key: string; label: string }[] = [
  { key: 'work_content', label: 'The work itself was what I was told it would be' },
  { key: 'manager_support', label: 'My boss supported me' },
  { key: 'training', label: 'The training prepared me for the job' },
  { key: 'workload', label: 'My workload and targets were fair' },
  { key: 'growth', label: 'I could see a way to grow here' },
  { key: 'would_recommend', label: 'I would recommend Laboura to a friend' },
];
export const COMMENT_MAX = 300;

export interface ExitInterview {
  answers: Record<string, number>;
  comment: string | null;
}

const AADHAAR_SHAPE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const LONG_NUMBER = /\d{10,}/;

export function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

/** Validates an interview: only the fixed keys, whole ratings 1 to 5, a short comment without a phone or Aadhaar number. */
export function parseInterview(value: unknown): ExitInterview {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('The interview must be { answers, comment }');
  const input = value as Record<string, unknown>;
  const extra = Object.keys(input).filter((k) => !['answers', 'comment'].includes(k));
  if (extra.length) throw new BadRequestException(`Cannot set: ${extra.join(', ')}`);
  const rawAnswers = input.answers ?? {};
  if (typeof rawAnswers !== 'object' || rawAnswers === null || Array.isArray(rawAnswers)) throw new BadRequestException('answers must be an object of question key and rating');
  const known = new Set(INTERVIEW_QUESTIONS.map((q) => q.key));
  const answers: Record<string, number> = {};
  for (const [key, rating] of Object.entries(rawAnswers as Record<string, unknown>)) {
    if (!known.has(key)) throw new BadRequestException(`Unknown question: ${key}`);
    if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) throw new BadRequestException('Each rating is a whole number from 1 to 5');
    answers[key] = rating;
  }
  let comment: string | null = null;
  if (input.comment !== undefined && input.comment !== null && input.comment !== '') {
    if (typeof input.comment !== 'string') throw new BadRequestException('The comment must be text');
    const text = input.comment.trim();
    if (text.length > COMMENT_MAX) throw new BadRequestException(`The comment can be at most ${COMMENT_MAX} characters`);
    if (AADHAAR_SHAPE.test(text) || LONG_NUMBER.test(text.replace(/[\s-]/g, ''))) throw new BadRequestException('Do not type a phone, bank or Aadhaar number in the comment');
    comment = text || null;
  }
  return { answers, comment };
}

/** The interview as stored (a Json column): trusted shape back out. */
export function interviewFromJson(value: unknown): ExitInterview | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as { answers?: Record<string, number>; comment?: string | null };
  return { answers: v.answers ?? {}, comment: v.comment ?? null };
}
