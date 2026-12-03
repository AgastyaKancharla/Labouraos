import { candidatePhotoLink, candidatePhotoToken, endOfInterviewDayIst, isValidCandidatePhotoToken } from './candidate-photo-link';

/** Item 30 (3 Dec 2026): the owner's candidate photo address works until the end of the interview day. */
describe('candidate photo link', () => {
  const original = { secret: process.env.JWT_SECRET, url: process.env.PUBLIC_APP_URL };
  beforeAll(() => {
    process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters';
    process.env.PUBLIC_APP_URL = 'https://app.laboura.test';
  });
  afterAll(() => {
    if (original.secret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = original.secret;
    if (original.url === undefined) delete process.env.PUBLIC_APP_URL; else process.env.PUBLIC_APP_URL = original.url;
  });

  const slot = new Date('2026-12-05T05:00:00.000Z'); // 10:30 AM IST on 5 Dec
  const sentAt = new Date('2026-12-03T06:00:00.000Z');

  it('ends the day at 23:59:59 IST', () => {
    expect(endOfInterviewDayIst(slot).toISOString()).toBe('2026-12-05T18:29:59.000Z');
  });

  it('opens until the end of the interview day, for that interview only', () => {
    const token = candidatePhotoToken('iv-1', slot, sentAt);
    expect(isValidCandidatePhotoToken('iv-1', token, new Date('2026-12-05T18:00:00.000Z'))).toBe(true);
    expect(isValidCandidatePhotoToken('iv-1', token, new Date('2026-12-05T18:31:00.000Z'))).toBe(false);
    expect(isValidCandidatePhotoToken('iv-2', token, sentAt)).toBe(false);
    expect(candidatePhotoLink('iv-1', slot, sentAt)).toMatch(/\/interviews\/iv-1\/candidate-photo\?token=/);
  });
});
