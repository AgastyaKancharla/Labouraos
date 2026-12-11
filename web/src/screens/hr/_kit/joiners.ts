/** Shapes and labels of "Create login" (10 Dec 2026): GET /hr/joiners. Only the CEO's rows carry the pay. */
export interface HrJoinerRow {
  id: string;
  candidateId: string | null;
  name: string;
  role: string;
  teamLeadId: string | null;
  email: string | null;
  joinedOn: string;
  status: 'requested' | 'approved' | 'rejected' | 'login_created' | 'cancelled';
  payApproved: boolean;
  staffId: string | null;
  paySet: boolean;
  /** Only a yes or no (no amount): probation is confirmed and the CEO has not applied the confirmed pay. */
  confirmedPayWaiting?: boolean;
  confirmedPayAppliedAt?: string | null;
  probationPaise?: number | null;
  confirmedPaise?: number | null;
  createdAt: string;
}

export interface CreatedLogin {
  staff: { id: string; code: string; name: string; role: string };
  tempPassword: string;
  tempPasswordExpiresAt: string;
  payPending: boolean;
}

export const JOINER_ROLE_NAME: Record<string, string> = { call_agent: 'Call agent', field_agent: 'Field agent', team_lead: 'Team lead' };

export const JOINER_STATUS_NAME: Record<string, string> = {
  requested: 'Waiting for the CEO',
  approved: 'Approved, login not made',
  rejected: 'Turned down',
  login_created: 'Login made',
  cancelled: 'Cancelled',
};
