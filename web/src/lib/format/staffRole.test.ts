import { describe, expect, it } from 'vitest';
import { STAFF_ROLE_LABEL, staffRoleLabel } from './staffRole';

describe('staffRoleLabel', () => {
  it('names every staff role in plain words, never the code', () => {
    expect(staffRoleLabel('quality_auditor')).toBe('Quality auditor');
    expect(staffRoleLabel('hr')).toBe('HR');
    expect(staffRoleLabel('team_lead')).toBe('Team lead');
    expect(staffRoleLabel('call_agent')).toBe('Call agent');
    for (const [code, label] of Object.entries(STAFF_ROLE_LABEL)) {
      expect(label).not.toContain('_');
      expect(label).not.toBe(code);
    }
  });
  it('writes an unknown code as plain words and an empty one as a dash', () => {
    expect(staffRoleLabel('some_new_role')).toBe('Some new role');
    expect(staffRoleLabel('')).toBe('—');
    expect(staffRoleLabel(null)).toBe('—');
    expect(staffRoleLabel(undefined)).toBe('—');
  });
});
