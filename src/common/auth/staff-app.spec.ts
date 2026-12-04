import { FIELD_APP_ONLY_PREFIX, fieldAppOnlyMessage, officeSignInAddress, wrongAppMessage } from './staff-app';

/**
 * Production (4 Dec 2026) runs on its own address (app.laboura.in) while the
 * test server stays on app.laboura.com: Laboura Field's refusal of office staff
 * names this server's own office address, from PUBLIC_APP_URL, never a fixed host.
 */
describe('Laboura Field refusal names this server\'s office address', () => {
  const env = (url?: string): NodeJS.ProcessEnv => (url === undefined ? {} : { PUBLIC_APP_URL: url });

  it('says app.laboura.in on production and app.laboura.com on the test server', () => {
    expect(fieldAppOnlyMessage(env('https://app.laboura.in'))).toBe('This app is for field agents. Please sign in at app.laboura.in/login.');
    expect(fieldAppOnlyMessage(env('https://app.laboura.com/'))).toBe('This app is for field agents. Please sign in at app.laboura.com/login.');
  });

  it('keeps a path prefix and a port, and drops the scheme', () => {
    expect(officeSignInAddress(env('https://example.test/office/'))).toBe('example.test/office/login');
    expect(officeSignInAddress(env('http://localhost:3000'))).toBe('localhost:3000/login');
  });

  it('never names a host when PUBLIC_APP_URL is missing or not a web address', () => {
    for (const url of [undefined, '', '   ', 'not a url', 'ftp://app.laboura.in', 'https://user:pw@app.laboura.in']) {
      expect(officeSignInAddress(env(url))).toBeNull();
      expect(fieldAppOnlyMessage(env(url))).toBe('This app is for field agents. Please sign in at the office web app.');
    }
  });

  it('is the refusal for the field app, and always starts the same way (the field app recognises it)', () => {
    expect(wrongAppMessage('field', env('https://app.laboura.in'))).toBe(fieldAppOnlyMessage(env('https://app.laboura.in')));
    expect(fieldAppOnlyMessage(env('https://app.laboura.in')).startsWith(FIELD_APP_ONLY_PREFIX)).toBe(true);
    expect(wrongAppMessage('office', { FIELD_HOST: 'field.laboura.in' })).toBe('Field agents use Laboura Field: https://field.laboura.in/');
  });
});
