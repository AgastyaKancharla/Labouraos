import { isOfficeOpen, OFFICE_CLOSED_DAYS, OFFICE_CLOSE_MINUTE, OFFICE_HOURS_TEXT } from '../../common/office-hours';

/**
 * The one plain-text reply at night (switch night_reply, owner 22-23 Dec 2026). Pure helpers: the service decides with
 * the switch and the chat; nothing here reads the clock.
 */
export const NIGHT_REPLY_TEMPLATE_NAME = 'night_reply';
export const NIGHT_REPLY_TEXT = `Thanks for writing to Laboura! Our office is closed right now (we are open ${OFFICE_HOURS_TEXT}). We will call you back when we open.`;

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/**
 * When the current night began: the last 19:00 IST of an open day at or before `at`. Null when the office is open at `at`
 * (it is not night). A night runs until the office opens again, so a Saturday evening and the Sunday after are one night.
 */
export function nightStartOf(at: Date): Date | null {
  if (isOfficeOpen(at)) return null;
  const dayStart = Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
  for (let back = 0; back <= 7; back += 1) {
    const start = dayStart - back * DAY_MS;
    const dow = new Date(start + IST_OFFSET_MS).getUTCDay();
    if (OFFICE_CLOSED_DAYS.includes(dow)) continue;
    const close = start + OFFICE_CLOSE_MINUTE * 60_000;
    if (close <= at.getTime()) return new Date(close);
  }
  /* istanbul ignore next: an open day exists within a week */
  return new Date(at.getTime() - DAY_MS);
}
