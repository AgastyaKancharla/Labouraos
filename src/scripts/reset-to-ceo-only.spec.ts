import { parseResetArgs } from './reset-to-ceo-only';

describe('reset-to-ceo-only arguments (one-off reset, 14 Dec)', () => {
  it('checks only unless --delete, reads the kept staff code, and the role-override flag', () => {
    expect(parseResetArgs(['node', 'x', '--keep-staff', 'CEO-00001'])).toEqual({
      keepStaffCode: 'CEO-00001',
      delete: false,
      allowAnyRole: false,
    });
    expect(parseResetArgs(['node', 'x', '--keep-staff', 'CEO-00001', '--delete'])).toEqual({
      keepStaffCode: 'CEO-00001',
      delete: true,
      allowAnyRole: false,
    });
    expect(parseResetArgs(['node', 'x', '--keep-staff', 'MG-00002', '--keep-any-role', '--delete'])).toEqual({
      keepStaffCode: 'MG-00002',
      delete: true,
      allowAnyRole: true,
    });
    // A flag with no value keeps nothing (the script then stops and changes nothing).
    expect(parseResetArgs(['node', 'x', '--keep-staff', '--delete'])).toEqual({
      keepStaffCode: null,
      delete: true,
      allowAnyRole: false,
    });
  });
});
