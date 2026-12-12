import { BadRequestException } from '@nestjs/common';

/**
 * Roles only the CEO creates (owner decision 12 Dec 2026, plan default): an HR account that could make a CEO account
 * would see all money and release refunds, and an HR account that could make another HR account could widen its own reach.
 */
export const ALWAYS_CEO_ONLY_ROLES = ['ceo', 'hr'] as const;

/** The roles HR creates, from "Add a joiner" (owner decision 12 Dec 2026). Every other role is the CEO's. */
export const HR_CREATABLE_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'finance', 'quality_auditor'] as const;
export type JoinerRole = (typeof HR_CREATABLE_ROLES)[number];
/** Kept for the callers that import the old name. */
export const JOINER_ROLES = HR_CREATABLE_ROLES;

/** The role a joiner's boss has: agents report to a Team Lead; Team Leads and the Quality Auditor to a Manager; Manager and Finance to the CEO. */
export const BOSS_ROLE_FOR: Record<JoinerRole, 'team_lead' | 'manager' | 'ceo'> = {
  call_agent: 'team_lead',
  field_agent: 'team_lead',
  team_lead: 'manager',
  quality_auditor: 'manager',
  manager: 'ceo',
  finance: 'ceo',
};

/** The roles that sit on the salary sheet and so need a probation and a confirmed pay. The Quality Auditor has none. */
export const PAID_JOINER_ROLES: readonly JoinerRole[] = ['call_agent', 'field_agent', 'team_lead', 'manager', 'finance'];

export const JOINER_STATUS = {
  requested: 'requested',
  approved: 'approved',
  rejected: 'rejected',
  loginCreated: 'login_created',
  cancelled: 'cancelled',
} as const;
export const JOINER_STATUSES = ['requested', 'approved', 'rejected', 'login_created', 'cancelled'] as const;
/** A request still open: pay may change, it may be cancelled. */
export const OPEN_JOINER_STATUSES: readonly string[] = [JOINER_STATUS.requested, JOINER_STATUS.approved];

/** A boss must be active or not signed in yet (the same statuses the reporting line accepts). */
export const JOINER_BOSS_STATUSES = ['active', 'pending_invite'];

export function isJoinerRole(role: string): role is JoinerRole {
  return (HR_CREATABLE_ROLES as readonly string[]).includes(role);
}

export function joinerNeedsPay(role: string): boolean {
  return (PAID_JOINER_ROLES as readonly string[]).includes(role);
}

const MAX_MONTHLY_PAISE = 100_000_000; // 10 lakh rupees a month, a sanity ceiling
const PAISE_PER_RUPEE = 100;

function wholeRupees(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > MAX_MONTHLY_PAISE) throw new BadRequestException(`${label} must be a whole number of paise`);
  if (value % PAISE_PER_RUPEE !== 0) throw new BadRequestException(`${label} is a whole number of rupees`);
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
