import { BadRequestException } from '@nestjs/common';
import { istDay } from '../finance/finance-rules';

/**
 * "Hired on" for a bypass charge: a calendar day in India (yyyy-mm-dd), today in
 * India when none is sent. Refused when it is after today in India; at 00:10 IST
 * on 4 Dec that is 5 Dec onward, and at 23:00 IST on 4 Dec still 5 Dec onward.
 * Kept as the date at UTC midnight, like every other date-only column.
 */
export function bypassHiredOn(value: unknown, now: Date): { text: string; date: Date } {
  const today = istDay(now);
  const text = typeof value === 'string' && value ? value : today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new BadRequestException('hiredOn is a date (yyyy-mm-dd)');
  const date = new Date(`${text}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) throw new BadRequestException('hiredOn is a date (yyyy-mm-dd)');
  if (text > today) throw new BadRequestException('hiredOn cannot be in the future');
  return { text, date };
}

/** True when the hire day is before the IST day of Laboura's first introduction. */
export function hiredBeforeIntroduction(hiredText: string, firstIntroducedAt: Date): boolean {
  return hiredText < istDay(firstIntroducedAt);
}
