import { designationForRole } from './role-label';

describe('designationForRole', () => {
  it('names every role HR makes a record for', () => {
    expect(designationForRole('manager')).toBe('Manager');
    expect(designationForRole('team_lead')).toBe('Team Lead');
    expect(designationForRole('call_agent')).toBe('Call Agent');
    expect(designationForRole('field_agent')).toBe('Field Agent');
    expect(designationForRole('finance')).toBe('Finance');
    expect(designationForRole('hr')).toBe('HR');
    expect(designationForRole('quality_auditor')).toBe('Quality Auditor');
  });
  it('gives nothing for an unknown or empty role', () => {
    expect(designationForRole('some_new_role')).toBeUndefined();
    expect(designationForRole(null)).toBeUndefined();
  });
});
