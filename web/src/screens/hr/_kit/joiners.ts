/**
 * Shapes and labels of "Add a joiner" (HR onboards end to end, 12 Dec 2026): GET/POST /hr/joiners. HR and the CEO both see
 * the two pay figures of a joiner (amounts are integer paise) and both may set them; nothing waits for the CEO.
 */
export type JoinerStatus = 'requested' | 'approved' | 'rejected' | 'login_created' | 'cancelled';

export interface HrJoinerRow {
  id: string;
  candidateId: string | null;
  name: string;
  role: string;
  teamLeadId: string | null;
  reportsToId?: string | null;
  reportsToName?: string | null;
  email: string | null;
  joinedOn: string;
  status: JoinerStatus;
  needsPay?: boolean;
  payApproved: boolean;
  staffId: string | null;
  paySet: boolean;
  /** Only a yes or no (no amount): probation is confirmed and the CEO has not applied the confirmed pay. */
  confirmedPayWaiting?: boolean;
  confirmedPayAppliedAt?: string | null;
  probationPaise?: number | null;
  confirmedPaise?: number | null;
  requestedByStaffId?: string;
  requestedByName?: string | null;
  paySetByName?: string | null;
  paySetAt?: string | null;
  loginCreatedByName?: string | null;
  loginCreatedAt?: string | null;
  /** The login is made and the person has not finished the first sign-in yet (HR may give a new temporary password). */
  waitingForFirstSignIn?: boolean;
  createdAt: string;
}

export interface CreatedLogin {
  staff: { id: string; code: string; name: string; role: string };
  /** Only on "New temporary password": making the employee record gives no password. */
  tempPassword?: string;
  tempPasswordExpiresAt?: string;
  /** True when the employee record was made (no login yet). */
  recordMade?: boolean;
  /** True when this is a new temporary password for a login made earlier, not a new login. */
  again?: boolean;
  paySet?: boolean;
  payPending: boolean;
}

export interface JoinerBoss {
  id: string;
  name: string;
  code: string;
  role: string;
}

export interface JoinerBossesResponse {
  role: string;
  bossRole: string;
  rows: JoinerBoss[];
}

/** The six roles HR makes a login for. CEO and HR accounts are made by the CEO. */
export const JOINER_ROLE_NAME: Record<string, string> = {
  call_agent: 'Call agent',
  field_agent: 'Field agent',
  team_lead: 'Team lead',
  manager: 'Manager',
  finance: 'Finance',
  quality_auditor: 'Quality auditor',
};

/** The role only the CEO makes a login for through New joiners (an accepted HR candidate). HR is never offered it. */
export const CEO_ONLY_JOINER_ROLE_NAME: Record<string, string> = { hr: 'HR' };

/** Shown to HR in place of a candidate whose login HR may not make. */
export const CEO_MAKES_THESE_LOGINS = 'HR and CEO logins are made by the CEO.';

/** Whether this person may make a login for the role: HR the six in the list, the CEO those and HR. */
export function mayMakeJoinerRole(role: string, isCeo: boolean): boolean {
  return role in JOINER_ROLE_NAME || (isCeo && role in CEO_ONLY_JOINER_ROLE_NAME);
}

/** What the joiner reports to, by role (the label of the boss picker). */
export const JOINER_BOSS_LABEL: Record<string, string> = {
  call_agent: 'Team lead',
  field_agent: 'Team lead',
  team_lead: 'Manager',
  quality_auditor: 'Manager',
  manager: 'CEO',
  finance: 'CEO',
  hr: 'CEO',
};

export const JOINER_STATUS_NAME: Record<string, string> = {
  requested: 'Pay not set yet',
  approved: 'Ready: make the employee record',
  rejected: 'Turned down',
  login_created: 'Employee record made',
  cancelled: 'Cancelled',
};

/** The quality auditor and HR are not on the salary sheet, so they have no pay here. */
export function joinerNeedsPay(role: string): boolean {
  return role !== 'quality_auditor' && role !== 'hr';
}

const PAISE_PER_RUPEE = 100;

/** Why a pay pair cannot be sent (whole rupees, probation not above confirmed), or null when it is fine. Amounts are integer paise. */
export function payPairProblem(probationPaise: number | null, confirmedPaise: number | null): string | null {
  if (probationPaise === null || confirmedPaise === null) return 'Enter both the probation pay and the confirmed pay';
  if (probationPaise <= 0 || confirmedPaise <= 0) return 'Pay must be more than zero';
  if (probationPaise % PAISE_PER_RUPEE !== 0 || confirmedPaise % PAISE_PER_RUPEE !== 0) return 'Pay is a whole number of rupees';
  if (probationPaise > confirmedPaise) return 'The probation pay cannot be more than the confirmed pay';
  return null;
}
