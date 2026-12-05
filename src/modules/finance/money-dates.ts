import { BadRequestException } from '@nestjs/common';
import { istDay, istDayBounds } from './finance-rules';

/**
 * 5 Dec 2026: "Paid on" on every pay form (salary, payout, refund, bill). Finance often pays at
 * 6 pm from the UPI app and records it the next morning: the money belongs to the day it left the
 * bank, not the day it was typed in.
 *
 * - Nothing sent: now.
 * - A date alone (yyyy-mm-dd, an Indian calendar day): today → now; an earlier day → the last
 *   moment of that day (23:59:59.999 IST), so no time is invented before anything else that day.
 * - A date and time: taken as it is.
 * Never later than now (one minute's leeway for clocks), never before the year 2000.
 */
export function parsePaidOn(value: unknown, now: Date, name = 'Paid on'): Date {
  if (value === undefined || value === null || value === '') return now;
  if (value instanceof Date) return checkPaid(value, now, name);
  if (typeof value !== 'string') throw new BadRequestException(`${name} must be a date`);
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    let bounds: { from: Date; to: Date };
    try {
      bounds = istDayBounds(text);
    } catch {
      throw new BadRequestException(`${name} must be a valid date`);
    }
    if (istDay(bounds.from) !== text) throw new BadRequestException(`${name} must be a valid date`);
    const today = istDay(now);
    if (text > today) throw new BadRequestException(`${name} cannot be in the future`);
    return checkPaid(text === today ? now : bounds.to, now, name);
  }
  const at = new Date(text);
  if (Number.isNaN(at.getTime())) throw new BadRequestException(`${name} must be a valid date`);
  return checkPaid(at, now, name);
}

function checkPaid(at: Date, now: Date, name: string): Date {
  if (Number.isNaN(at.getTime())) throw new BadRequestException(`${name} must be a valid date`);
  if (at.getTime() > now.getTime() + 60_000) throw new BadRequestException(`${name} cannot be in the future`);
  if (at.getTime() < new Date('2000-01-01T00:00:00+05:30').getTime()) throw new BadRequestException(`${name} is before the year 2000; check the year`);
  return at;
}

type BankDayDb = { bankDayClose: { findFirst: (args: { where: { day: { gte: string } }; orderBy: { day: 'asc' }; select: { day: true } }) => Promise<{ day: string } | null> } };

/**
 * 5 Dec 2026: money leaving the bank on a day already closed against the statement would make that
 * closed day (and every later closed day, which carries its balance forward) disagree with the
 * bank. Salaries were already refused; payouts, refunds, bills and money returned now are too.
 * The way out is to reopen the day on Bank (the CEO, or Finance with a reason) or pay on an open day.
 */
export async function assertBankDayOpen(db: unknown, at: Date, what: string): Promise<void> {
  const d = db as Partial<BankDayDb>;
  if (!d.bankDayClose?.findFirst) return;
  const day = istDay(at);
  const closed = await d.bankDayClose.findFirst({ where: { day: { gte: day } }, orderBy: { day: 'asc' }, select: { day: true } });
  if (!closed) return;
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code: 'bank_day_closed',
    day: closed.day,
    message:
      closed.day === day
        ? `The bank day ${day} is already closed, so ${what} dated ${day} would no longer agree with the bank. Reopen ${day} on Bank (the CEO, or Finance with a reason) or record it on an open day.`
        : `The bank day ${closed.day} is already closed, and it carries forward the balance of ${day}, so ${what} dated ${day} would no longer agree with the bank. Reopen ${closed.day} on Bank (the CEO, or Finance with a reason) or record it on an open day.`,
  });
}

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 3600 * 1000;

/**
 * Whether a statement credit was typed with a date only (no time). New credits say so
 * (BankCredit.receivedDateOnly); older ones are recognised by the made-up time a date alone was
 * given: 12:00:00.000 IST (until 4 Dec 2026) or 23:59:59.999 IST (from 4 Dec) — a typed time never
 * has seconds or milliseconds like these.
 */
export function creditHasDateOnly(credit: { source: string; receivedAt: Date; receivedDateOnly?: boolean | null }): boolean {
  if (credit.receivedDateOnly) return true;
  if (credit.source !== 'finance_manual') return false;
  const msIntoIstDay = (credit.receivedAt.getTime() + IST_OFFSET_MS) % DAY_MS;
  return msIntoIstDay === 12 * 3600 * 1000 || msIntoIstDay === DAY_MS - 1;
}

/**
 * S1 / M-7 (5 Dec 2026): the latest moment a waiting payment may have been created to be offered
 * for a credit on Match. A credit with its own time: one minute after it (a link sent after the
 * money landed did not ask for it). A credit with a date only: the end of that IST day — most
 * statements show no time, so a link sent at 2 pm and paid at 3 pm must still be offered.
 */
export function matchWindowEnd(credit: { source: string; receivedAt: Date; receivedDateOnly?: boolean | null }): Date {
  if (creditHasDateOnly(credit)) return istDayBounds(istDay(credit.receivedAt)).to;
  return new Date(credit.receivedAt.getTime() + 60_000);
}
