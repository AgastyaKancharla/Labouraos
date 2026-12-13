/**
 * The one place that turns a staff role code ('quality_auditor', 'hr') into the words a person reads on screen.
 * Screens never print the raw code: an unknown code is shown as plain words too ('some_new_role' becomes 'Some new role').
 */
export const STAFF_ROLE_LABEL: Record<string, string> = {
  ceo: 'CEO',
  manager: 'Manager',
  team_lead: 'Team lead',
  call_agent: 'Call agent',
  field_agent: 'Field agent',
  finance: 'Finance',
  hr: 'HR',
  quality_auditor: 'Quality auditor',
};

export function staffRoleLabel(role: string | null | undefined): string {
  if (!role) return '—';
  const known = STAFF_ROLE_LABEL[role];
  if (known) return known;
  const words = role.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '—';
}
