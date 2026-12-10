import { BadRequestException } from '@nestjs/common';

/** The roles HR may ask a login for. Manager, finance, HR and quality auditor logins are made by the CEO only. */
export const JOINER_ROLES = ['call_agent', 'field_agent', 'team_lead'] as const;
export type JoinerRole = (typeof JOINER_ROLES)[number];

export const JOINER_STATUSES = ['requested', 'approved', 'rejected', 'login_created', 'cancelled'] as const;

const MAX_MONTHLY_PAISE = 100_000_000; // 10 lakh rupees a month, a sanity ceiling

function wholeRupees(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > MAX_MONTHLY_PAISE) throw new BadRequestException(`${label} must be a whole number of paise`);
  if (value % 100 !== 0) throw new BadRequestException(`${label} is a whole number of rupees`);
  return value;
}

/** The probation pay is the lower one (owner decision 10 Dec): it may equal, never exceed, the confirmed pay. */
export function assertPayPair(probation: unknown, confirmed: unknown): { probationPaise: number; confirmedPaise: number } {
  const probationPaise = wholeRupees(probation, 'Probation pay');
  const confirmedPaise = wholeRupees(confirmed, 'Confirmed pay');
  if (probationPaise > confirmedPaise) throw new BadRequestException('The probation pay cannot be more than the confirmed pay');
  return { probationPaise, confirmedPaise };
}

/** The IST month (yyyy-mm) of a joining date held as a plain calendar day. */
export function istMonth(joinedOn: Date): string {
  return joinedOn.toISOString().slice(0, 7);
}
