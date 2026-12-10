import { BadRequestException } from '@nestjs/common';
import { CASE_TEXT_MAX } from './hr-case-limits';

/** Twelve digits, with or without spaces or dashes between groups of four: the shape of an Aadhaar number (AGENTS 2.3). */
const AADHAAR_SHAPE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;
/** Ten or more digits in a row (with spaces, dashes or dots between): a phone number. */
const PHONE_SHAPE = /\+?\d(?:[\s.-]?\d){9,}/;

/**
 * Short job-only text on a case. Trimmed, 3 to 300 characters, never an Aadhaar number, a phone number or an
 * email address: a case holds no personal data beyond the job (plan 5.4).
 */
export function caseText(value: unknown, label: string, { required }: { required: boolean }): string | null {
  if (value === undefined || value === null || value === '') {
    if (required) throw new BadRequestException(`${label} is required`);
    return null;
  }
  if (typeof value !== 'string') throw new BadRequestException(`${label} must be text`);
  const text = value.trim();
  if (text.length < 3 || text.length > CASE_TEXT_MAX) throw new BadRequestException(`${label} must be 3 to ${CASE_TEXT_MAX} characters`);
  if (AADHAAR_SHAPE.test(text)) throw new BadRequestException(`${label} looks like an Aadhaar number. Never type one here`);
  if (PHONE_SHAPE.test(text) || text.includes('@')) throw new BadRequestException(`${label} must not hold a phone number or an email address`);
  return text;
}

/** An id from a body: a UUID string. */
export function uuidValue(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new BadRequestException(`${label} must be an id`);
  }
  return value;
}

/** Rejects any key a route does not take: a body is read key by key, never copied. */
export function onlyKeys(body: Record<string, unknown>, allowed: readonly string[]): void {
  const unknown = Object.keys(body).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
}

/** A moment from a body: an ISO date-time string. */
export function momentValue(value: unknown, label: string): Date {
  if (typeof value !== 'string') throw new BadRequestException(`${label} must be a date and time`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new BadRequestException(`${label} is not a real date and time`);
  return date;
}
