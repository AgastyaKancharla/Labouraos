import { BadRequestException } from '@nestjs/common';
import { istDayStartUtc } from '../telephony/call-agent-load';

/**
 * The one list of contact outcomes (owner, 21 Dec 2026): what came of a call, a missed call, a WhatsApp chat or a
 * partner lead. Offer calls keep their own two answers (accepted / rejected offer, `call-outcomes.ts`).
 */
export const OUTCOME_GROUPS = ['won', 'later', 'closed', 'dead'] as const;
export type OutcomeGroup = (typeof OUTCOME_GROUPS)[number];

export const CONTACT_OUTCOME_CODES = [
  'registered',
  'business_lead',
  'partner_signed',
  'call_back',
  'future',
  'not_interested',
  'already_registered',
  'question_answered',
  'no_reply',
  'wrong_number_spam',
  // Matches calls (owner, 28 Dec 2026). The job questions ARE the outcome: one box, one row per call.
  'said_yes_to_job',
  'not_looking_now',
  'already_got_job',
] as const;
export type ContactOutcomeCode = (typeof CONTACT_OUTCOME_CODES)[number];

export interface OutcomeDefinition {
  code: ContactOutcomeCode;
  label: string;
  group: OutcomeGroup;
  /** call_back: a date and time; future: a month; not_interested: at least one reason; not_looking_now: 15, 30 or 60 days. */
  needs: 'none' | 'date_time' | 'month' | 'reasons' | 'days';
  /** Offered only on a call about jobs (Matches): not in the normal list of `outcomeOptions()`. */
  matchOnly?: boolean;
}

/** "Not looking for a job now": off matching for this many days, then back by itself (owner, 28 Dec 2026). */
export const NOT_LOOKING_DAYS = [15, 30, 60] as const;

export const CONTACT_OUTCOMES: readonly OutcomeDefinition[] = [
  { code: 'registered', label: 'Registered / link sent', group: 'won', needs: 'none' },
  { code: 'business_lead', label: 'Business lead – vacancy taken', group: 'won', needs: 'none' },
  { code: 'partner_signed', label: 'Partner signed up', group: 'won', needs: 'none' },
  { code: 'call_back', label: 'Interested – call back', group: 'later', needs: 'date_time' },
  { code: 'future', label: 'Future', group: 'later', needs: 'month' },
  { code: 'not_interested', label: 'Not interested', group: 'closed', needs: 'reasons' },
  { code: 'already_registered', label: 'Already registered', group: 'closed', needs: 'none' },
  { code: 'question_answered', label: 'Question answered', group: 'closed', needs: 'none' },
  { code: 'no_reply', label: 'No reply', group: 'dead', needs: 'none' },
  { code: 'wrong_number_spam', label: 'Wrong number / spam', group: 'dead', needs: 'none' },
  { code: 'said_yes_to_job', label: 'Said yes to a job', group: 'won', needs: 'none', matchOnly: true },
  { code: 'not_looking_now', label: 'Not looking now', group: 'later', needs: 'days', matchOnly: true },
  { code: 'already_got_job', label: 'Already got a job', group: 'closed', needs: 'none', matchOnly: true },
];

export const NOT_INTERESTED_REASONS = [
  { code: 'fee_too_high', label: 'Fee too high' },
  { code: 'found_job', label: 'Found a job' },
  { code: 'no_job_area_trade', label: 'No job in my area / trade' },
  { code: 'does_not_trust', label: 'Does not trust' },
  { code: 'just_enquiring', label: 'Just enquiring' },
  { code: 'other', label: 'Other' },
] as const;

export const CONTACT_CHANNELS = ['call', 'missed_call', 'whatsapp', 'partner_lead'] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

export const NOTE_MIN = 3;
export const NOTE_MAX = 200;

export function isContactOutcome(value: unknown): value is ContactOutcomeCode {
  return typeof value === 'string' && (CONTACT_OUTCOME_CODES as readonly string[]).includes(value);
}

export function definitionOf(code: ContactOutcomeCode): OutcomeDefinition {
  return CONTACT_OUTCOMES.find((o) => o.code === code)!;
}

export function outcomeOptions() {
  return { groups: OUTCOME_GROUPS, outcomes: CONTACT_OUTCOMES.filter((o) => !o.matchOnly), matchOutcomes: CONTACT_OUTCOMES.filter((o) => o.matchOnly), notLookingDays: NOT_LOOKING_DAYS, reasons: NOT_INTERESTED_REASONS, noteMin: NOTE_MIN, noteMax: NOTE_MAX };
}

export interface OutcomeInput {
  outcome?: unknown;
  reasons?: unknown;
  reason?: unknown;
  note?: unknown;
  followUpAt?: unknown;
  callbackAt?: unknown;
  month?: unknown;
  /** not_looking_now: 15, 30 or 60. */
  days?: unknown;
}

export interface ValidOutcome {
  outcome: ContactOutcomeCode;
  reasons: string[];
  note: string | null;
  followUpAt: Date | null;
  /** YYYY-MM */
  followUpMonth: string | null;
}

/**
 * Old call outcomes and old chat outcomes mapped to the new list. Stored data is never rewritten: this only lets
 * old values keep working at the API. accepted_offer / rejected_offer have no equivalent (offer calls only): null.
 */
const OLD_TO_NEW: Record<string, ContactOutcomeCode | null> = {
  interested: 'registered',
  callback_requested: 'call_back',
  not_interested: 'not_interested',
  working_now: 'not_interested',
  other: 'question_answered',
  wrong_number: 'wrong_number_spam',
  do_not_call: 'wrong_number_spam',
  busy: 'no_reply',
  switched_off: 'no_reply',
  accepted_offer: null,
  rejected_offer: null,
  registered: 'registered',
  call_booked: 'call_back',
  answered_question: 'question_answered',
  spam: 'wrong_number_spam',
};

export function mapOldOutcome(old: string | null | undefined): ContactOutcomeCode | null {
  if (!old) return null;
  if (isContactOutcome(old)) return old;
  return OLD_TO_NEW[old] ?? null;
}

/** The old call outcome the existing call logic (blocks, retries, quality screens) still reads. */
export function toLegacyCallOutcome(outcome: ContactOutcomeCode): string {
  switch (outcome) {
    case 'registered':
    case 'business_lead':
    case 'partner_signed':
    case 'said_yes_to_job':
      return 'interested';
    case 'already_got_job':
      return 'working_now';
    case 'call_back':
      return 'callback_requested';
    case 'not_interested':
      return 'not_interested';
    case 'wrong_number_spam':
      return 'wrong_number';
    case 'no_reply':
      return 'busy';
    default:
      return 'other';
  }
}

export function istMonthOf(at: Date): string {
  const ist = new Date(at.getTime() + (5 * 60 + 30) * 60_000);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The 1st of that month, 00:00 IST, as a UTC instant. */
export function firstOfMonthIst(month: string): Date {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) throw new BadRequestException('month must be YYYY-MM');
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1) - (5 * 60 + 30) * 60_000);
}

function coded(code: string, message: string): BadRequestException {
  return new BadRequestException({ statusCode: 400, message, code });
}

/**
 * call_back needs a future date and time, future a month after this one, not_interested at least one known reason,
 * and the reason "other" needs a typed note of 3 to 200 characters.
 */
export function validateOutcome(input: OutcomeInput, now: Date): ValidOutcome {
  const raw = input.outcome;
  const mapped = isContactOutcome(raw) ? raw : typeof raw === 'string' ? mapOldOutcome(raw) : null;
  if (!mapped) throw coded('OUTCOME_UNKNOWN', 'outcome is not one of the allowed outcomes');
  const def = definitionOf(mapped);
  const result: ValidOutcome = { outcome: mapped, reasons: [], note: null, followUpAt: null, followUpMonth: null };
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (def.needs === 'date_time') {
    const value = input.followUpAt ?? input.callbackAt;
    const when = typeof value === 'string' || value instanceof Date ? new Date(value as string) : null;
    if (!when || Number.isNaN(when.getTime())) throw coded('FOLLOW_UP_DATE_REQUIRED', '"Call back" needs a date and time');
    if (when.getTime() <= now.getTime()) throw coded('FOLLOW_UP_IN_PAST', 'The call back time must be in the future');
    result.followUpAt = when;
  }
  if (def.needs === 'month') {
    const value = typeof input.month === 'string' ? input.month : '';
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw coded('MONTH_REQUIRED', '"Future" needs a month (YYYY-MM)');
    if (value <= istMonthOf(now)) throw coded('MONTH_IN_PAST', 'Pick a month after this one');
    result.followUpMonth = value;
    result.followUpAt = firstOfMonthIst(value);
    const reason = typeof input.reason === 'string' ? input.reason.trim() : note;
    if (reason) result.note = reason.slice(0, NOTE_MAX);
  }
  if (def.needs === 'days') {
    const days = typeof input.days === 'number' ? input.days : Number.NaN;
    if (!(NOT_LOOKING_DAYS as readonly number[]).includes(days)) throw coded('DAYS_REQUIRED', `"Not looking now" needs ${NOT_LOOKING_DAYS.join(', ')} days`);
    result.followUpAt = new Date(now.getTime() + days * 86_400_000);
  }
  if (def.needs === 'reasons') {
    const list = Array.isArray(input.reasons) ? input.reasons : typeof input.reason === 'string' && input.reason ? [input.reason] : [];
    const known = NOT_INTERESTED_REASONS.map((r) => r.code as string);
    const picked = [...new Set(list.filter((r): r is string => typeof r === 'string' && known.includes(r)))];
    if (picked.length === 0) throw coded('REASON_REQUIRED', 'Pick at least one reason');
    result.reasons = picked;
    if (picked.includes('other')) {
      if (note.length < NOTE_MIN || note.length > NOTE_MAX) {
        throw coded('OTHER_NOTE_REQUIRED', `Type what the reason is (${NOTE_MIN} to ${NOTE_MAX} characters)`);
      }
      result.note = note;
    }
  }
  return result;
}

export function istDayStart(at: Date): Date {
  return istDayStartUtc(at);
}

export function sameIstDay(a: Date, b: Date): boolean {
  return istDayStartUtc(a).getTime() === istDayStartUtc(b).getTime();
}
