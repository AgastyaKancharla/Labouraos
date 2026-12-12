/** Shapes of the group accident insurance (11 Dec 2026): /hr/insurance/policies and /hr/people/:id/insurance. HR never gets an amount. */
export interface InsurancePolicyRow {
  id: string;
  kind: string;
  insurer: string;
  policyNumberLast4: string;
  startsOn: string;
  renewsOn: string;
  daysLeft: number | null;
  status: 'active' | 'ended';
  note: string | null;
  enrolled: number;
  /** Only in the CEO's answer. */
  sumInsuredPaise?: number;
}

export interface PersonCover {
  id: string;
  policyId: string;
  insurer: string;
  policyNumberLast4: string;
  coveredFrom: string;
  coveredTo: string | null;
  active: boolean;
  nominee: { saved: boolean };
  memberRef: { saved: boolean; last4: string | null };
}

export interface PersonInsurance {
  staffId: string;
  availablePolicies: { id: string; insurer: string; policyNumberLast4: string; renewsOn: string | null }[];
  cover: PersonCover[];
}
