import { isPayOn, isV2Connected, isV2TestBuild } from './connected';

const eas = require('../../eas.json') as { build: Record<string, { env?: Record<string, string> }> };

const KEYS = ['EXPO_PUBLIC_V2', 'EXPO_PUBLIC_V2_TEST', 'EXPO_PUBLIC_V2_PAY', 'EXPO_PUBLIC_SAMPLE_BUILD'] as const;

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

  it('the server decides, and only in the connected build', () => {
    for (const says of [true, false, undefined]) expect(isPayOn(says)).toBe(false);
    process.env.EXPO_PUBLIC_V2 = '1';
    expect(isV2Connected()).toBe(true);
    expect(isPayOn(true)).toBe(true);
    // Switched off, or an older server that says nothing.
    expect(isPayOn(false)).toBe(false);
    expect(isPayOn(undefined)).toBe(false);
  });

  it('a build can keep it off, never switch it on', () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    process.env.EXPO_PUBLIC_V2_PAY = '0';
    expect(isPayOn(true)).toBe(false);
    process.env.EXPO_PUBLIC_V2_PAY = '1';
    expect(isPayOn(false)).toBe(false);
    expect(isPayOn(undefined)).toBe(false);
  });

  it('never in the sample build', () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    process.env.EXPO_PUBLIC_SAMPLE_BUILD = '1';
    expect(isPayOn(true)).toBe(false);
  });

  it('only the test app says it is a test', () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    expect(isV2TestBuild()).toBe(false);
    process.env.EXPO_PUBLIC_V2_TEST = '1';
    expect(isV2TestBuild()).toBe(true);
    process.env.EXPO_PUBLIC_SAMPLE_BUILD = '1';
    expect(isV2TestBuild()).toBe(false);
  });

  it('no build profile switches it on', () => {
    for (const profile of Object.values(eas.build)) expect(profile.env?.EXPO_PUBLIC_V2_PAY).not.toBe('1');
  });
});
