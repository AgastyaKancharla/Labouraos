import { isPayOn, isV2Connected } from './connected';

const eas = require('../../eas.json') as { build: Record<string, { env?: Record<string, string> }> };

const KEYS = ['EXPO_PUBLIC_V2', 'EXPO_PUBLIC_V2_PAY', 'EXPO_PUBLIC_SAMPLE_BUILD'] as const;

describe('paying in the connected build (isPayOn)', () => {
  const before = KEYS.map((key) => [key, process.env[key]] as const);
  beforeEach(() => {
    for (const key of KEYS) delete process.env[key];
  });
  afterAll(() => {
    for (const [key, value] of before) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('is off unless it is switched on', () => {
    expect(isPayOn()).toBe(false);
    process.env.EXPO_PUBLIC_V2 = '1';
    expect(isV2Connected()).toBe(true);
    expect(isPayOn()).toBe(false);
    process.env.EXPO_PUBLIC_V2_PAY = '0';
    expect(isPayOn()).toBe(false);
    process.env.EXPO_PUBLIC_V2_PAY = '1';
    expect(isPayOn()).toBe(true);
  });

  it('counts only in the connected build, never in the sample build', () => {
    process.env.EXPO_PUBLIC_V2_PAY = '1';
    expect(isPayOn()).toBe(false);
    process.env.EXPO_PUBLIC_V2 = '1';
    process.env.EXPO_PUBLIC_SAMPLE_BUILD = '1';
    expect(isPayOn()).toBe(false);
  });

  it('no build profile switches it on', () => {
    for (const profile of Object.values(eas.build)) expect(profile.env?.EXPO_PUBLIC_V2_PAY).toBeUndefined();
  });
});
