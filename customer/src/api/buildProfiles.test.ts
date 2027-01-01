/**
 * Which server each build talks to (production setup, 4 Dec 2026): the
 * Play Store / App Store build (`production`) talks to the production server
 * app.laboura.in; the test builds (`preview`, `development`) stay on the test
 * server app.laboura.com.
 */
const eas = require('../../eas.json') as {
  build: Record<string, { extends?: string; env?: Record<string, string>; android?: { buildType?: string } }>;
};

/** A profile's environment with what it extends (EAS merges `env` down the `extends` chain). */
function envOf(profile: string): Record<string, string> {
  const own = eas.build[profile];
  if (!own) throw new Error(`No build profile ${profile}`);
  return { ...(own.extends ? envOf(own.extends) : {}), ...(own.env ?? {}) };
}

describe('build profiles: which server the app talks to', () => {
  it('the store build (production) talks to the production server', () => {
    expect(envOf('production').EXPO_PUBLIC_API_URL).toBe('https://app.laboura.in');
    expect(envOf('production').EXPO_PUBLIC_API_MODE).toBe('live');
    // The link pages follow the API address (app.config.js), so none is set apart.
    expect(envOf('production').EXPO_PUBLIC_LINK_PAGES_URL).toBeUndefined();
  });

  it('the production APK (production-apk, to install by hand before the store) talks to the production server too', () => {
    expect(envOf('production-apk').EXPO_PUBLIC_API_URL).toBe('https://app.laboura.in');
    expect(envOf('production-apk').EXPO_PUBLIC_API_MODE).toBe('live');
    expect((eas.build['production-apk'] as { android?: { buildType?: string } }).android?.buildType).toBe('apk');
  });

  it('the sample build (sample-apk: the remade screens with made-up data) never names the test server and has its own update channel', () => {
    expect(envOf('sample-apk').EXPO_PUBLIC_API_URL).toBe('https://app.laboura.in');
    expect(envOf('sample-apk').EXPO_PUBLIC_SAMPLE_BUILD).toBe('1');
    const profile = eas.build['sample-apk'] as { android?: { buildType?: string }; channel?: string };
    expect(profile.android?.buildType).toBe('apk');
    // Its own channel: an update published for the real app must never replace the sample screens.
    expect(profile.channel).toBe('sample');
    // No other build is a sample build.
    for (const name of ['production', 'production-apk', 'preview', 'development']) expect(envOf(name).EXPO_PUBLIC_SAMPLE_BUILD).toBeUndefined();
  });

  it('the test builds (preview, development) stay on the test server', () => {
    expect(envOf('base').EXPO_PUBLIC_API_URL).toBe('https://app.laboura.com');
    expect(envOf('preview').EXPO_PUBLIC_API_URL).toBe('https://app.laboura.com');
    expect(envOf('development').EXPO_PUBLIC_API_URL).toBe('https://app.laboura.com');
  });

  it('the connected build (v2-apk: the remade screens with the real server) talks to the production server and has its own update channel', () => {
    // Owner, 21 Dec 2026: "everything goes to the production only". Never the test server.
    expect(envOf('v2-apk').EXPO_PUBLIC_API_URL).toBe('https://app.laboura.in');
    expect(envOf('v2-apk').EXPO_PUBLIC_API_MODE).toBe('live');
    expect(envOf('v2-apk').EXPO_PUBLIC_V2).toBe('1');
    // Never a sample build: its sign-ups are real.
    expect(envOf('v2-apk').EXPO_PUBLIC_SAMPLE_BUILD).toBeUndefined();
    const profile = eas.build['v2-apk'] as { android?: { buildType?: string }; channel?: string };
    expect(profile.android?.buildType).toBe('apk');
    // Its own channel: an update for the store app must never replace it, nor the other way round.
    expect(profile.channel).toBe('v2');
    // It says "test" on every screen and never takes a payment, whatever the server says.
    expect(envOf('v2-apk').EXPO_PUBLIC_V2_TEST).toBe('1');
    expect(envOf('v2-apk').EXPO_PUBLIC_V2_PAY).toBe('0');
  });

  it('the real app (production and production-apk) shows the remade screens, and nothing in it says test', () => {
    // Owner, 25 Dec 2026: "Not test app I want production app".
    for (const name of ['production', 'production-apk']) {
      expect(envOf(name).EXPO_PUBLIC_V2).toBe('1');
      expect(envOf(name).EXPO_PUBLIC_V2_TEST).toBeUndefined();
      expect(envOf(name).EXPO_PUBLIC_SAMPLE_BUILD).toBeUndefined();
    }
    for (const name of ['preview', 'development', 'sample-apk']) expect(envOf(name).EXPO_PUBLIC_V2).toBeUndefined();
  });
});
