import { quickOnboardingOn, savedByStaff } from './quick-onboarding';

describe('BUSINESS_QUICK_ONBOARDING (owner, 19 Dec 2026)', () => {
  it('is on only when set to on', () => {
    expect(quickOnboardingOn({ BUSINESS_QUICK_ONBOARDING: 'on' } as NodeJS.ProcessEnv)).toBe(true);
    expect(quickOnboardingOn({ BUSINESS_QUICK_ONBOARDING: ' ON ' } as NodeJS.ProcessEnv)).toBe(true);
    expect(quickOnboardingOn({ BUSINESS_QUICK_ONBOARDING: 'off' } as NodeJS.ProcessEnv)).toBe(false);
    expect(quickOnboardingOn({} as NodeJS.ProcessEnv)).toBe(false);
  });
  it('a call or a shop visit is a staff save; a customer-app sign-up is not', () => {
    expect(savedByStaff('phone_call')).toBe(true);
    expect(savedByStaff('field_visit')).toBe(true);
    expect(savedByStaff('laboura_app')).toBe(false);
    expect(savedByStaff(null)).toBe(false);
  });
});
