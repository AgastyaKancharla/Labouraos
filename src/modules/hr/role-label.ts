/**
 * The words a role stands for as a job title (owner decision, 15 Dec 2026: "Fill automatically, HR can edit").
 * Used when a person has no designation yet: the joiner flow and the letters fall back to this, so a letter never
 * stops on "designation missing". Same words as the web's role label, each word capitalised.
 */
const DESIGNATION_FOR_ROLE: Record<string, string> = {
  manager: 'Manager',
  team_lead: 'Team Lead',
  call_agent: 'Call Agent',
  field_agent: 'Field Agent',
  finance: 'Finance',
  hr: 'HR',
  quality_auditor: 'Quality Auditor',
  ceo: 'CEO',
};

export function designationForRole(role: string | null | undefined): string | undefined {
  if (!role) return undefined;
  return DESIGNATION_FOR_ROLE[role];
}
