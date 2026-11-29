import { callTestModeEnabled } from './call-test-mode';

describe('Call test mode (29 Nov): on only with test codes on and a pretend phone system', () => {
  const base = { NODE_ENV: 'development' } as NodeJS.ProcessEnv;
  it('is on for the all-pretend test server', () => {
    expect(callTestModeEnabled({ ...base })).toBe(true);
    expect(callTestModeEnabled({ ...base, TELEPHONY_PROVIDER_MODE: 'mock' })).toBe(true);
  });
  it('is off with a real phone system, even when test codes are on', () => {
    expect(callTestModeEnabled({ ...base, TELEPHONY_PROVIDER_MODE: 'telecmi' })).toBe(false);
    expect(callTestModeEnabled({ ...base, TELEPHONY_PROVIDER_MODE: 'real' })).toBe(false);
  });
  it('is off when test codes are off, and in production with a live vendor', () => {
    expect(callTestModeEnabled({ ...base, OTP_TEST_MODE: 'off' })).toBe(false);
    expect(callTestModeEnabled({ ...base, OTP_PROVIDER_MODE: 'real' })).toBe(false);
    expect(callTestModeEnabled({ NODE_ENV: 'production', SMS_PROVIDER_MODE: 'real' } as NodeJS.ProcessEnv)).toBe(false);
  });
  it('is off in the automated suite unless asked for', () => {
    expect(callTestModeEnabled({ NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toBe(false);
    expect(callTestModeEnabled({ NODE_ENV: 'test', OTP_TEST_MODE: 'on' } as NodeJS.ProcessEnv)).toBe(true);
  });
});
