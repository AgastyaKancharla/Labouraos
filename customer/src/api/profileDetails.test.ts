import { createApiClient } from './client';
import { errorText } from './errorText';
import { ApiError } from './errors';
import { liveCustomerApi, toDetails, toDetailsPatch } from './live';
import { MOCK_OTP, mockCustomerApi } from './mock';
import { translate } from '@/i18n';

type Call = { url: string; method: string; body: unknown };

/** A fake fetch answering from a table of "METHOD /path" → body (200). */
function live(table: Record<string, unknown>) {
  const calls: Call[] = [];
  const fetchImpl = jest.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const call: Call = { url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const key = `${call.method} ${new URL(url).pathname.replace('/customer-api/v1', '')}`;
    const found = key in table;
    return { ok: found, status: found ? 200 : 404, text: async () => JSON.stringify(found ? table[key] : { code: 'NOT_FOUND' }) } as Response;
  });
  const client = createApiClient({ baseUrl: 'https://api.test/customer-api/v1', getToken: () => 'tok', onUnauthorized: jest.fn(), fetchImpl: fetchImpl as unknown as typeof fetch });
  return { api: liveCustomerApi(client, { language: async () => 'en', device: async () => ({ installationId: 'i', platform: 'android', appVersion: '1' }) }), calls };
}

const wireJsDetails = {
  profileId: 'p-1',
  kind: 'job_seeker' as const,
  code: 'JS-01234',
  canEdit: true,
  values: { name: 'Ravi Kumar', dateOfBirth: '1996-05-10', trades: [{ trade: 'Cook', yearsExperience: 4 }, { name: 'Tandoor', years: 2 }], minSalary: 1_800_000 },
  locked: { name: 'id_verified', minSalary: 'paid', pincode: 'something_new' },
};

describe('my details on the wire (6 Dec 2026)', () => {
  it('maps GET details: trades to { trade, years }, only known lock reasons, referral → referral_partner', () => {
    const d = toDetails(wireJsDetails, 'p-1');
    expect(d).toEqual({
      profileId: 'p-1',
      pending: {},
      kind: 'job_seeker',
      code: 'JS-01234',
      canEdit: true,
      values: { name: 'Ravi Kumar', dateOfBirth: '1996-05-10', trades: [{ trade: 'Cook', years: 4 }, { trade: 'Tandoor', years: 2 }], minSalary: 1_800_000 },
      locked: { name: 'id_verified', minSalary: 'paid' },
    });
    expect(toDetails({ kind: 'referral', values: { name: 'Asha' } }, 'p-2')).toMatchObject({ profileId: 'p-2', kind: 'referral_partner', canEdit: true, locked: {} });
  });

  it('PATCH sends only the changes, trades back as the registration sends them', () => {
    expect(toDetailsPatch({ locality: 'JP Nagar', trades: [{ trade: 'Cook', years: 3 }, { trade: 'other', otherName: 'Tandoor', years: 1 }] })).toEqual({
      locality: 'JP Nagar',
      trades: [{ trade: 'Cook', yearsExperience: 3 }, { trade: 'Tandoor', yearsExperience: 1 }],
    });
  });

  it('calls the contract routes: details, step-up verify, phone change, a callback with its note', async () => {
    const { api, calls } = live({
      'GET /me/profiles/p-1/details': wireJsDetails,
      'PATCH /me/profiles/p-1/details': { ...wireJsDetails, values: { ...wireJsDetails.values, gender: 'male' } },
      'POST /auth/step-up/verify': { purpose: 'change_phone' },
      'POST /me/phone-change/send': { requestId: 'chg-1', testModeCode: '111111' },
      'POST /me/phone-change/verify': { account: { id: 'acc-1', phone: '+919811112222', phoneVerified: true, profiles: [] } },
      'POST /me/callback-requests': { id: 'cb-1' },
      'POST /me/phone-change/lost-old/send': { requestId: 'lost-1' },
      'POST /me/phone-change/lost-old/verify': { requested: true, alreadyOpen: true },
    });
    expect((await api.profileDetails('p-1')).values.name).toBe('Ravi Kumar');
    expect((await api.updateProfileDetails('p-1', { gender: 'male' })).values.gender).toBe('male');
    await api.verifyStepUp('change_phone', { requestId: 'st-1', code: '123456' });
    expect(await api.sendPhoneChangeOtp('9811112222')).toMatchObject({ requestId: 'chg-1', testModeBanner: 'Test mode code: 111111' });
    const account = await api.verifyPhoneChange({ newPhone: '9811112222', requestId: 'chg-1', code: '111111' });
    expect(account.phoneLast4).toBe('2222');
    await api.requestCallback({ profileId: 'p-1', topic: 'profile_change', when: 'now', note: 'Wants to change: Full name' });
    expect((await api.sendLostOldPhoneOtp('9811113333')).requestId).toBe('lost-1');
    expect(await api.requestLostOldPhoneChange({ newPhone: '9811113333', requestId: 'lost-1', code: '222222' })).toEqual({ requested: true, alreadyOpen: true });
    expect(calls.map((c) => [c.method, new URL(c.url).pathname.replace('/customer-api/v1', ''), c.body])).toEqual([
      ['GET', '/me/profiles/p-1/details', undefined],
      ['PATCH', '/me/profiles/p-1/details', { gender: 'male' }],
      ['POST', '/auth/step-up/verify', { purpose: 'change_phone', requestId: 'st-1', code: '123456' }],
      ['POST', '/me/phone-change/send', { newPhone: '9811112222' }],
      ['POST', '/me/phone-change/verify', { newPhone: '9811112222', requestId: 'chg-1', code: '111111' }],
      ['POST', '/me/callback-requests', { profileId: 'p-1', topic: 'profile_change', note: 'Wants to change: Full name' }],
      ['POST', '/me/phone-change/lost-old/send', { newPhone: '9811113333' }],
      ['POST', '/me/phone-change/lost-old/verify', { newPhone: '9811113333', requestId: 'lost-1', code: '222222' }],
    ]);
  });

  it('FIELD_LOCKED has its own words', () => {
    const err = new ApiError({ status: 409, messages: ['locked'], body: { statusCode: 409, message: 'locked', details: { code: 'FIELD_LOCKED', field: 'name', reason: 'id_verified' } } });
    expect(errorText((k, p) => translate('en', k, p), err)).toMatch(/can't be changed in the app/);
  });
});

describe('pretend data: my details and my number', () => {
  const jsForm = {
    fullName: 'Ravi Kumar', dateOfBirth: '1996-05-10', gender: 'male' as const, messageLanguage: 'en' as const, bestTimeToCall: '09-21' as const, area: 'BTM Layout', pincode: '560076',
    pin: null, travelKm: 10, trades: [{ trade: 'Cook', years: 4 }], availableFrom: '2026-12-10', lookingSince: '2026-12-01', salaryMinPaise: 1_800_000, salaryMaxPaise: 2_200_000,
    salaryPeriod: 'monthly' as const, shift: 'day' as const, jobType: 'full_time' as const, languagesSpoken: ['Kannada'], heardFrom: 'laboura_app' as const,
  };

  it('saves a change, renames the profile, refuses under 18 and an unknown detail', async () => {
    const api = mockCustomerApi({ latencyMs: 0 });
    const sent = await api.sendSignInOtp('9876500001');
    await api.verifySignInOtp({ phone: '9876500001', requestId: sent.requestId, code: MOCK_OTP, contactConsent: false });
    const { profile } = await api.registerJobSeeker(jsForm, { requestId: 'r', code: MOCK_OTP });
    const before = await api.profileDetails(profile.id);
    expect(before.values).toMatchObject({ name: 'Ravi Kumar', locality: 'BTM Layout', trades: [{ trade: 'Cook', years: 4 }] });
    expect(before.locked).toEqual({});

    await api.updateProfileDetails(profile.id, { name: 'Raju Kumar' });
    expect((await api.me()).profiles[0].displayName).toBe('Raju');
    await expect(api.updateProfileDetails(profile.id, { dateOfBirth: '2015-01-01' })).rejects.toMatchObject({ code: 'UNDER_18' });
    await expect(api.updateProfileDetails(profile.id, { nickname: 'R' })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('a new number needs the code to the current number first, then moves the account', async () => {
    const api = mockCustomerApi({ latencyMs: 0 });
    const sent = await api.sendSignInOtp('9876500002');
    await api.verifySignInOtp({ phone: '9876500002', requestId: sent.requestId, code: MOCK_OTP, contactConsent: false });
    await expect(api.sendPhoneChangeOtp('9811112222')).rejects.toMatchObject({ code: 'STEP_UP_REQUIRED' });
    await api.verifyStepUp('change_phone', { requestId: 'x', code: MOCK_OTP });
    await expect(api.sendPhoneChangeOtp('9811119999')).rejects.toMatchObject({ code: 'PHONE_IN_USE' });
    const code = await api.sendPhoneChangeOtp('9811112222');
    const account = await api.verifyPhoneChange({ newPhone: '9811112222', requestId: code.requestId, code: MOCK_OTP });
    expect(account.phoneLast4).toBe('2222');
    await expect(api.sendPhoneChangeOtp('9811113333')).rejects.toMatchObject({ code: 'STEP_UP_REQUIRED' });
  });

  it('old SIM lost: no step-up, the new number\'s code makes one request (a second says alreadyOpen)', async () => {
    const api = mockCustomerApi({ latencyMs: 0 });
    const sent = await api.sendSignInOtp('9876500003');
    await api.verifySignInOtp({ phone: '9876500003', requestId: sent.requestId, code: MOCK_OTP, contactConsent: false });
    await expect(api.sendLostOldPhoneOtp('9811119999')).rejects.toMatchObject({ code: 'PHONE_IN_USE' });
    const code = await api.sendLostOldPhoneOtp('9811114444');
    await expect(api.requestLostOldPhoneChange({ newPhone: '9811114444', requestId: code.requestId, code: '000000' })).rejects.toMatchObject({ code: 'OTP_INVALID' });
    expect(await api.requestLostOldPhoneChange({ newPhone: '9811114444', requestId: code.requestId, code: MOCK_OTP })).toEqual({ requested: true, alreadyOpen: false });
    expect(await api.requestLostOldPhoneChange({ newPhone: '9811114444', requestId: code.requestId, code: MOCK_OTP })).toEqual({ requested: true, alreadyOpen: true });
    // Nothing changed yet: an agent changes it after the call.
    expect((await api.me()).phoneLast4).toBe('0003');
  });
});
