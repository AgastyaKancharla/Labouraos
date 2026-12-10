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

  it('the test builds (preview, development) stay on the test server', () => {
    expect(envOf('base').EXPO_PUBLIC_API_URL).toBe('https://app.laboura.com');
    expect(envOf('preview').EXPO_PUBLIC_API_URL).toBe('https://app.laboura.com');
    expect(envOf('development').EXPO_PUBLIC_API_URL).toBe('https://app.laboura.com');
  });
});
