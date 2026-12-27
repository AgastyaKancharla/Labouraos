/** The switch for the assistant (the computer that answers). Off: every message goes to the team. */
export const APP_ASSISTANT_SWITCH = 'app_assistant';

/** What a chat is about: a closed list, so the numbers page can count. */
export const APP_CHAT_TOPICS = ['sign_up', 'log_in', 'jobs', 'hiring', 'interview', 'id_check', 'payment', 'refund', 'referral', 'my_details', 'safety', 'app_problem', 'other'] as const;
export type AppChatTopic = (typeof APP_CHAT_TOPICS)[number];

export const HANDOVER_REASONS = ['asked', 'unsure', 'money', 'angry', 'assistant_off'] as const;
export type HandoverReason = (typeof HANDOVER_REASONS)[number];

export const MAX_MESSAGE = 1000;
/** Answers of the assistant one account can get in an hour and in a day: a stuck or playing phone never runs up a bill. */
export const ASSISTANT_PER_HOUR = 30;
export const ASSISTANT_PER_DAY = 80;
/** Messages one account can send in an hour, to anyone. */
export const MESSAGES_PER_HOUR = 60;
/** A chat nobody wrote in for this long is closed; the next message opens a new one. */
export const QUIET_CLOSE_HOURS = 24;
/** Message text is kept as long as WhatsApp text (terms, Part C, section 7). */
export const APP_CHAT_KEEP_MONTHS = 12;

const IST_MS = (5 * 60 + 30) * 60_000;
const OPEN_MINUTE = 9 * 60;
const CLOSE_MINUTE = 19 * 60;

/** A person answers Monday to Saturday, 9 AM to 7 PM India time (owner, 16 and 27 Dec 2026). */
export function teamIsOpen(now: Date): boolean {
  const ist = new Date(now.getTime() + IST_MS);
  const minute = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return ist.getUTCDay() !== 0 && minute >= OPEN_MINUTE && minute < CLOSE_MINUTE;
}

/** The start of the next working time, for "we answer on Monday from 9 AM". */
export function nextOpening(now: Date): Date {
  const ist = new Date(now.getTime() + IST_MS);
  const day = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 9, 0));
  if (ist.getUTCHours() * 60 + ist.getUTCMinutes() >= OPEN_MINUTE) day.setUTCDate(day.getUTCDate() + 1);
  while (day.getUTCDay() === 0) day.setUTCDate(day.getUTCDate() + 1);
  return new Date(day.getTime() - IST_MS);
}

/**
 * What goes to the AI company: never a long number (Aadhaar, card, account, phone), a UPI ID or an email address.
 * A 6-digit code is hidden too: people paste one-time codes.
 */
export function withoutPrivateNumbers(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)*/g, '[hidden]')
    .replace(/\+?\d(?:[\s-]?\d){8,}/g, '[hidden number]')
    .replace(/(?<!\d)\d{6}(?!\d)/g, '[hidden code]');
}

