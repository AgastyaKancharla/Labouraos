import { isValidLegalCopyToken, LEGAL_COPY_LINK_VALID_DAYS, legalCopyLink, legalCopyToken } from './legal-copy-link';

/** Item 12 (3 Dec 2026): the signed-copy link opens one acceptance, for 7 days. */
describe('legal copy link', () => {
  const original = { secret: process.env.JWT_SECRET, url: process.env.PUBLIC_APP_URL };
  beforeAll(() => {
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters';
    process.env.PUBLIC_APP_URL = 'https://app.laboura.test';
  });
  afterAll(() => {
    if (original.secret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = original.secret;
    if (original.url === undefined) delete process.env.PUBLIC_APP_URL; else process.env.PUBLIC_APP_URL = original.url;
  });
  const made = new Date('2026-12-03T06:00:00Z');
  const day = 24 * 60 * 60 * 1000;

  it('opens that acceptance only, until the days are up', () => {
    const token = legalCopyToken('acc-1', made);
    expect(isValidLegalCopyToken('acc-1', token, new Date(made.getTime() + LEGAL_COPY_LINK_VALID_DAYS * day - 1000))).toBe(true);
    expect(isValidLegalCopyToken('acc-1', token, new Date(made.getTime() + LEGAL_COPY_LINK_VALID_DAYS * day + 1000))).toBe(false);
    expect(isValidLegalCopyToken('acc-2', token, made)).toBe(false);
    expect(isValidLegalCopyToken('acc-1', undefined, made)).toBe(false);
    expect(legalCopyLink('acc-1', made)).toMatch(/^https:\/\/app\.laboura\.test\/legal\/copy\/acc-1\?token=/);
  });
});
