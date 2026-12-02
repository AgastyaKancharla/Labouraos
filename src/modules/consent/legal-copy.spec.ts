import { LegalCopyService } from './legal-copy.service';

/** 3 Dec 2026 (deep check items 12, 13): a person's own signed copy. */
describe('LegalCopyService', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-legal-copy-at-least-32-chars';
    process.env.PUBLIC_APP_URL = process.env.PUBLIC_APP_URL || 'https://app.test';
  });
  const acceptedAt = new Date('2026-12-02T06:30:00Z');
  const make = () => {
    const prisma = {
      legalAcceptance: { findFirst: jest.fn().mockResolvedValue({ version: '1.1', language: 'en', method: 'sms_link', purposes: ['profile_storage', 'matching'], acceptedAt, text: { html: '<h2>Job seeker terms</h2>' } }) },
      jobSeeker: { findUnique: jest.fn().mockResolvedValue({ name: 'Ravi Kumar', code: 'JS-00012', phone: '+919876543210' }) },
      referral: { findUnique: jest.fn() },
      businessAgreement: { findFirst: jest.fn().mockResolvedValue({ documentStoragePath: 'business-agreements/b1/x.html' }) },
    };
    const links = { findByTokenAllowingUsed: jest.fn().mockResolvedValue({ purpose: 'registration', subjectId: 'js1' }) };
    const storage = { get: jest.fn().mockResolvedValue(Buffer.from('<html><body>Signed agreement</body></html>')) };
    return { service: new LegalCopyService(prisma as never, links as never, storage as never), prisma, links };
  };

  it('a job seeker\'s copy is the exact text accepted, with who, when, how and what he agreed to', async () => {
    const { service } = make();
    const copy = await service.copyFor('job_seeker', 'js1');
    expect(copy.title).toBe('Your Laboura job seeker terms');
    expect(copy.html).toMatch(/Accepted by <b>Ravi Kumar<\/b> \(JS-00012\) on 2 Dec 2026.*confirmed with a code sent to \*\*\*\*\*\*3210/);
    expect(copy.html).toMatch(/keep my profile, match me with jobs/);
    expect(copy.html).toContain('<h2>Job seeker terms</h2>');
  });

  it('a business gets its stored signed agreement, after its 24-hour link too', async () => {
    const copy = await make().service.copyFor('business', 'b1');
    expect(copy.html).toContain('Signed agreement');
  });

  it('the copy link is signed for that person and runs out after 30 minutes', () => {
    const { service } = make();
    const now = new Date('2026-12-03T06:00:00Z');
    const url = service.linkFor('job_seeker', 'js1', now);
    const token = decodeURIComponent(/token=([^&]+)/.exec(url)![1]!);
    expect(url).toMatch(/\/legal-copy\/job_seeker\/js1\?token=/);
    expect(service.isValid('job_seeker', 'js1', token, now)).toBe(true);
    expect(service.isValid('job_seeker', 'js2', token, now)).toBe(false);
    expect(service.isValid('job_seeker', 'js1', token, new Date(now.getTime() + 31 * 60 * 1000))).toBe(false);
  });

  it('a registration link (used or not) gives that person\'s copy link', async () => {
    const { service } = make();
    await expect(service.linkFromRegistrationToken('regtok')).resolves.toEqual({ url: expect.stringMatching(/\/legal-copy\/job_seeker\/js1\?token=/) });
  });
});
