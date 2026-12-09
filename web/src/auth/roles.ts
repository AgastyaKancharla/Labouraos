/** Staff roles as the API spells them (JwtPayload.role). */
export const STAFF_ROLES = ['ceo', 'manager', 'team_lead', 'finance', 'hr', 'call_agent', 'field_agent', 'quality_auditor'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && (STAFF_ROLES as readonly string[]).includes(value);
}

/** CEO, Managers and Finance: management (the app shell uses this for more than sign-in). */
export const MANAGEMENT_ROLES: readonly StaffRole[] = ['ceo', 'manager', 'finance'];

/**
 * Who signs in with their own authenticator app (TOTP) instead of a login
 * code (Master Guide rev 174–175): CEO, Manager, Finance and Team Lead. Kept
 * apart from MANAGEMENT_ROLES on purpose: a Team Lead is not management.
 */
export const AUTHENTICATOR_ROLES: readonly StaffRole[] = ['ceo', 'manager', 'finance', 'team_lead', 'hr', 'quality_auditor'];

/** Where each role lands after signing in. */
export const ROLE_HOME: Record<StaffRole, string> = {
  ceo: '/ceo',
  manager: '/manager',
  team_lead: '/team-lead',
  finance: '/finance',
  hr: '/hr',
  call_agent: '/call-agent',
  // Field agents use the Laboura Field phone app; this page points them to it.
  field_agent: '/field-app',
  // 9 Dec 2026: the Quality Auditor's console (audit queue, his own audits). Only the CEO creates the account.
  quality_auditor: '/quality',
};

export const ROLE_LABEL: Record<StaffRole, string> = {
  ceo: 'CEO',
  manager: 'Manager',
  team_lead: 'Team Lead',
  finance: 'Finance',
  hr: 'HR',
  call_agent: 'Call agent',
  field_agent: 'Field agent',
  quality_auditor: 'Quality Auditor',
};

/**
 * Where a fresh sign-in lands. Same as ROLE_HOME except call agents, who
 * start on Attendance to start their day (CA02 design: "Next she lands on
 * the Attendance tab"). Sign-in passes `{ landing: true }` in the route
 * state, and the Attendance screen moves straight on to Home when the day
 * has already started.
 */
export const ROLE_LANDING: Record<StaffRole, string> = {
  ...ROLE_HOME,
  call_agent: '/call-agent/attendance',
};
