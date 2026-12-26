import { assertStoreReviewLoginSafe, isStoreReviewPhone, storeReviewLogin } from './store-review-login';

/** 3 Dec 2026: the store reviewers' sign-in is off unless both settings are given and safe. */
describe('Store review sign-in settings', () => {
  it('is off when neither is set, and the server starts', () => {
    expect(storeReviewLogin({})).toBeNull();
    expect(() => assertStoreReviewLoginSafe({})).not.toThrow();
    expect(isStoreReviewPhone('+919876543210', {})).toBe(false);
  });

  it('refuses half a setting, a bad number or an easy code at start-up', () => {
    expect(() => assertStoreReviewLoginSafe({ STORE_REVIEW_PHONE: '9876543210' })).toThrow(/go together/);
    expect(() => assertStoreReviewLoginSafe({ STORE_REVIEW_CODE: '480317' })).toThrow(/go together/);
    expect(() => assertStoreReviewLoginSafe({ STORE_REVIEW_PHONE: '12345', STORE_REVIEW_CODE: '480317' })).toThrow(/10-digit/);
    for (const code of ['123456', '111111', '654321', '234567', '48031', 'abcdef', '0000000']) {
      expect(() => assertStoreReviewLoginSafe({ STORE_REVIEW_PHONE: '9876543210', STORE_REVIEW_CODE: code })).toThrow();
    }
  });

  it('matches only the review number, in any written form', () => {
    const env = { STORE_REVIEW_PHONE: '+91 98765 43210', STORE_REVIEW_CODE: '480317' };
    expect(() => assertStoreReviewLoginSafe(env)).not.toThrow();
    expect(storeReviewLogin(env)).toEqual({ phones: ['9876543210'], code: '480317' });
    expect(isStoreReviewPhone('+919876543210', env)).toBe(true);
    expect(isStoreReviewPhone('9876543210', env)).toBe(true);
    expect(isStoreReviewPhone('+919876543211', env)).toBe(false);
  });

  it('takes two numbers, one for each side, and never three or the same one twice', () => {
    const env = { STORE_REVIEW_PHONE: '98765 43210, +919876543211', STORE_REVIEW_CODE: '480317' };
    expect(() => assertStoreReviewLoginSafe(env)).not.toThrow();
    expect(['9876543210', '9876543211', '9876543212'].map((phone) => isStoreReviewPhone(phone, env))).toEqual([true, true, false]);
    for (const phones of ['9876543210,9876543210', '9876543210,9876543211,9876543212', '9876543210,', '9876543210,12345']) {
      expect(() => assertStoreReviewLoginSafe({ STORE_REVIEW_PHONE: phones, STORE_REVIEW_CODE: '480317' })).toThrow(/one or two/);
    }
  });
});
