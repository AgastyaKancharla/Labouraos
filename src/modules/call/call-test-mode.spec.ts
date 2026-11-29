import { callTestModeEnabled } from './call-test-mode';

describe('Call test mode (29 Nov): only on the explicit test setup with every vendor pretend', () => {
  const testSetup = { NODE_ENV: 'production', LABOURA_SETUP: 'test' } as NodeJS.ProcessEnv;
  it('is on for the all-pretend test server (LABOURA_SETUP=test)', () => {
    expect(callTestModeEnabled({ ...testSetup })).toBe(true);
    expect(callTestModeEnabled({ ...testSetup, TELEPHONY_PROVIDER_MODE: 'mock' })).toBe(true);
  });
  it('is off on the live or unmarked setup, even with every vendor pretend', () => {
    expect(callTestModeEnabled({ NODE_ENV: 'production', LABOURA_SETUP: 'live' } as NodeJS.ProcessEnv)).toBe(false);
    expect(callTestModeEnabled({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toBe(false);
  });
  it('is off when any vendor is live — the phone system, or WhatsApp alone (#203 review)', () => {
    expect(callTestModeEnabled({ ...testSetup, TELEPHONY_PROVIDER_MODE: 'telecmi' })).toBe(false);
    expect(callTestModeEnabled({ ...testSetup, WHATSAPP_PROVIDER_MODE: 'meta' })).toBe(false);
    expect(callTestModeEnabled({ ...testSetup, SMS_PROVIDER_MODE: 'real' })).toBe(false);
  });
  it('is off when test codes are off, and in the automated suite unless asked for', () => {
    expect(callTestModeEnabled({ ...testSetup, OTP_TEST_MODE: 'off' })).toBe(false);
    expect(callTestModeEnabled({ NODE_ENV: 'test', LABOURA_SETUP: 'test' } as NodeJS.ProcessEnv)).toBe(false);
    expect(callTestModeEnabled({ NODE_ENV: 'test', LABOURA_SETUP: 'test', OTP_TEST_MODE: 'on' } as NodeJS.ProcessEnv)).toBe(true);
  });
});
