import { Prisma } from '@prisma/client';

/**
 * "Call back later" leads (owner, 19 Dec 2026) — the pure rules.
 *
 * On a call many people give half their details, then say no, hang up or stop picking up. The agent saves what was
 * typed "as a lead with a callback": NOT a job seeker, not in the job pool, never counted as a registration. Later he
 * reopens it, calls back and finishes the registration (the lead is then marked done with the job seeker's id).
 */
export const CALLBACK_KINDS = ['job_seeker'] as const;
export type CallbackKind = (typeof CALLBACK_KINDS)[number];

export const CALLBACK_STATUSES = ['open', 'done', 'dropped'] as const;
export type CallbackStatus = (typeof CALLBACK_STATUSES)[number];

/** A short note ("call after 6, at work now"). */
export const MAX_CALLBACK_NOTE = 200;
/** How far ahead a call back may be set. */
export const MAX_CALLBACK_AHEAD_DAYS = 60;
/** A time a little in the past is accepted (the dialog was open a while); anything older is a mistake. */
export const CALLBACK_PAST_GRACE_MS = 10 * 60 * 1000;
/** Open leads one agent can hold (a bound, never reached by real work). */
export const MAX_OPEN_CALLBACK_LEADS = 500;

/**
 * Keeping (nightly retention): a done or dropped lead is deleted 7 days after it was closed; an open lead nobody called
 * back is deleted 30 days after its call-back time (rescheduling moves that time).
 */
export const CALLBACK_CLOSED_KEEP_DAYS = 7;
export const CALLBACK_OPEN_KEEP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isCallbackKind(value: unknown): value is CallbackKind {
  return typeof value === 'string' && (CALLBACK_KINDS as readonly string[]).includes(value);
}

/** The leads the nightly clean-up deletes (`where: { OR: callbackLeadExpiredOr(now) }`). */
export function callbackLeadExpiredOr(now: Date): Prisma.CallbackLeadWhereInput[] {
  return [
    { status: { in: ['done', 'dropped'] }, doneAt: { lt: new Date(now.getTime() - CALLBACK_CLOSED_KEEP_DAYS * DAY_MS) } },
    { status: 'open', callBackAt: { lt: new Date(now.getTime() - CALLBACK_OPEN_KEEP_DAYS * DAY_MS) } },
  ];
}

/** The call-back time, or a reason it is refused. */
export function parseCallBackAt(value: unknown, now: Date): Date | string {
  if (typeof value !== 'string' || !value.trim()) return 'Choose when to call back';
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return 'Choose when to call back';
  if (at.getTime() < now.getTime() - CALLBACK_PAST_GRACE_MS) return 'The call-back time has already passed: choose a later time';
  if (at.getTime() > now.getTime() + MAX_CALLBACK_AHEAD_DAYS * DAY_MS) return `Choose a time within ${MAX_CALLBACK_AHEAD_DAYS} days`;
  return at;
}

/** The note, trimmed; null when empty; a refusal when too long. */
export function parseCallbackNote(value: unknown): string | null | { error: string } {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return { error: 'The note must be text' };
  const note = value.trim();
  if (!note) return null;
  if (note.length > MAX_CALLBACK_NOTE) return { error: `Keep the note under ${MAX_CALLBACK_NOTE} characters` };
  return note;
}
