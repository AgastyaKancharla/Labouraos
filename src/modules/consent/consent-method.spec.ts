import { consentMethodFor, consentStatusReason } from './consent-link.service';

/** Security review M3: consent given on a link opened inside the Laboura app is recorded as in_app. */
describe('consent method by link', () => {
  it('in_app for links issued to a customer account, sms_link otherwise', () => {
    expect(consentMethodFor({ issuedTo: 'customer:acc-1' })).toBe('in_app');
    expect(consentMethodFor({ issuedTo: null })).toBe('sms_link');
    expect(consentMethodFor({})).toBe('sms_link');
    expect(consentMethodFor({ issuedTo: 'staff:1' })).toBe('sms_link');
  });
});

/** 3 Dec 2026: the link goes on WhatsApp first, so the status history reason names the link, not SMS. */
describe('status history reason for consent given on the registration link', () => {
  it('says "via registration link", never "sms"', () => {
    expect(consentStatusReason('consented')).toBe('all_required_consents_granted_via_registration_link');
    expect(consentStatusReason('active')).toBe('all_required_consents_restored_via_registration_link');
    expect(consentStatusReason('consented')).not.toMatch(/sms/);
    expect(consentStatusReason('active')).not.toMatch(/sms/);
  });
});
