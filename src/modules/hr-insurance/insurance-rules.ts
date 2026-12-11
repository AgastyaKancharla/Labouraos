import { BadRequestException } from '@nestjs/common';

/** The only kind of cover for now (owner decision, 11 Dec 2026: group accident insurance). */
export const INSURANCE_KINDS = ['group_personal_accident'] as const;
export const INSURANCE_POLICY_STATUSES = ['active', 'ended'] as const;
export const INSURANCE_REVEAL_FIELDS = ['nomineeName', 'memberRef'] as const;
export type InsuranceRevealField = (typeof INSURANCE_REVEAL_FIELDS)[number];

/** HR-Home reminds this many days before the policy renews (and every day after it is overdue). */
export const INSURANCE_RENEWAL_REMINDER_DAYS = 30;
/** The nominee's name and the member reference are cleared this many months after the cover ends. LAWYER TO CONFIRM. */
export const INSURANCE_NOMINEE_KEEP_MONTHS = 12;
/** The largest whole number the database column holds (paise). This is a storage limit, not a business ceiling: the owner set none. */
export const SUM_INSURED_COLUMN_MAX_PAISE = 2_147_483_600;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const POLICY_NUMBER = /^[A-Za-z0-9/-]{4,40}$/;
const MEMBER_REF = /^[A-Za-z0-9/-]{3,40}$/;
/** Ten or more digits in a row (a phone number) or twelve with spaces or dashes (an Aadhaar number). */
const LONG_DIGITS = /\d{10,}/;
const AADHAAR_SHAPE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;

export function parseDay(value: unknown, label: string): Date {
  if (typeof value !== 'string' || !DAY.test(value)) throw new BadRequestException(`${label} must be a date like 2027-03-31`);
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${label} is not a real date`);
  return d;
}

export function parseInsurer(value: unknown): string {
  const t = typeof value === 'string' ? value.trim() : '';
  if (t.length < 2 || t.length > 80) throw new BadRequestException('Insurer must be 2 to 80 characters');
  return t;
}

export function parsePolicyNumber(value: unknown): string {
  const t = typeof value === 'string' ? value.trim() : '';
  if (!POLICY_NUMBER.test(t)) throw new BadRequestException('Policy number must be 4 to 40 letters, digits, / or -');
  return t;
}

export function parseMemberRef(value: unknown): string {
  const t = typeof value === 'string' ? value.trim() : '';
  if (!MEMBER_REF.test(t)) throw new BadRequestException('Member reference must be 3 to 40 letters, digits, / or -');
  return t;
}

/** The nominee is a name: 2 to 80 characters, never a phone number or an Aadhaar number. */
export function parseNomineeName(value: unknown): string {
  const t = typeof value === 'string' ? value.trim() : '';
  if (t.length < 2 || t.length > 80) throw new BadRequestException('Nominee name must be 2 to 80 characters');
  if (LONG_DIGITS.test(t) || AADHAAR_SHAPE.test(t)) throw new BadRequestException('Nominee name looks like a number. Type the name only; never a phone or Aadhaar number');
  return t;
}

/** Whole rupees, as paise, with no business ceiling (only what the database column can hold). */
export function parseSumInsuredPaise(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) throw new BadRequestException('Sum insured must be a whole number of paise');
  if (value % 100 !== 0) throw new BadRequestException('Sum insured is a whole number of rupees');
  if (value > SUM_INSURED_COLUMN_MAX_PAISE) throw new BadRequestException('Sum insured is too large for the system. Check the amount');
  return value;
}

/** Whole days from `today` to `renewsOn` (negative once overdue). Both are calendar days. */
export function daysUntil(renewsOn: Date, today: Date): number {
  return Math.round((renewsOn.getTime() - today.getTime()) / 86_400_000);
}

/** True when an active policy renews within the reminder window or is already overdue: 30 days counts, 31 does not. */
export function renewalDue(status: string, renewsOn: Date, today: Date): boolean {
  return status === 'active' && daysUntil(renewsOn, today) <= INSURANCE_RENEWAL_REMINDER_DAYS;
}
