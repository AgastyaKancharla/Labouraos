import { testSiteNotice } from './test-site-notice';

describe('TEST SITE strip words (B17, 5 Dec; Codex on #280)', () => {
  it('never shows outside the test setup, even with pretend vendors', () => {
    expect(testSiteNotice({})).toBeNull();
    expect(testSiteNotice({ LABOURA_SETUP: 'live' })).toBeNull();
  });

  it('says nothing real goes out only when every messaging vendor is pretend', () => {
    expect(testSiteNotice({ LABOURA_SETUP: 'test' })).toEqual({ level: 'pretend', text: 'TEST SITE — no real messages or calls.' });
    expect(testSiteNotice({ LABOURA_SETUP: 'test', SMS_PROVIDER_MODE: 'off', WHATSAPP_PROVIDER_MODE: 'mock' })?.level).toBe('pretend');
  });

  it('with real WhatsApp and a safety list, says real sends go only to the listed numbers', () => {
    expect(testSiteNotice({ LABOURA_SETUP: 'test', WHATSAPP_PROVIDER_MODE: 'meta', TELEPHONY_PROVIDER_MODE: 'telecmi', TEST_SAFE_RECIPIENTS: '9876543210, 9123456780' }))
      .toEqual({ level: 'safety_list', text: 'TEST SITE — real WhatsApp messages and calls go only to the 2 numbers on the safety list.' });
  });

  it('with a real vendor and no safety list, says real messages ARE being sent', () => {
    expect(testSiteNotice({ LABOURA_SETUP: 'test', WHATSAPP_PROVIDER_MODE: 'meta' }))
      .toEqual({ level: 'real', text: 'TEST SITE — real WhatsApp messages ARE being sent, to anyone (no safety list is set).' });
  });

  it('says when card payments are real', () => {
    expect(testSiteNotice({ LABOURA_SETUP: 'test', PAYMENT_PROVIDER_MODE: 'razorpay' })).toEqual({ level: 'real', text: 'TEST SITE — no real messages or calls. Card payments are real.' });
  });
});
