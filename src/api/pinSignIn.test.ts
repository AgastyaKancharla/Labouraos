import { createApiClient } from './client';
import { errorText } from './errorText';
import { ApiError } from './errors';
import { liveCustomerApi } from './live';
import { mockCustomerApi } from './mock';
import { PIN_PROOF } from './types';
import { en } from '@/i18n/en';

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** A fake fetch answering "METHOD /path" from a table (as in customerApi.test.ts). */
function live(table: Record<string, { status?: number; body?: unknown }>) {
  const calls: Call[] = [];
  const fetchImpl = jest.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const call: Call = { url, method: init.method ?? 'GET', headers: (init.headers ?? {}) as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const answer = table[`${call.method} ${new URL(url).pathname.replace('/customer-api/v1', '')}`] ?? { status: 404, body: { code: 'NOT_FOUND' } };
    const status = answer.status ?? 200;
    return { ok: status < 300, status, text: async () => (answer.body === undefined ? '' : JSON.stringify(answer.body)) } as Response;
  });
  const client = createApiClient({ baseUrl: 'https://api.test/customer-api/v1', getToken: () => 'tok', onUnauthorized: jest.fn(), fetchImpl: fetchImpl as unknown as typeof fetch });
  const api = liveCustomerApi(client, { language: async () => 'en', device: async () => ({ installationId: 'install-uuid', platform: 'android', appVersion: '0.1.0' }) });
  return { api, calls };
}

const wireAccount = { id: 'acc-1', phone: '+919876543210', phoneVerified: false, pinSet: true, email: null, displayName: null, language: 'en', contactMeConsent: false, status: 'active', signInMethods: ['pin'], lastProfileId: null, profiles: [] };
const session = { accessToken: 'tok-new', refreshToken: 'ref', account: wireAccount, linked: [], next: 'choose_role' };

describe('PIN sign-in on the live client', () => {
  it('reads signInMode from GET /config (anything but "pin" is "otp")', async () => {
    expect((await live({ 'GET /config': { body: { signInMode: 'pin' } } }).api.config()).signInMode).toBe('pin');
    expect((await live({ 'GET /config': { body: {} } }).api.config()).signInMode).toBe('otp');
  });

  it('a code before the PIN (contract 3.1c): send, send again, check, and the PIN made with it', async () => {
    const config = async (body: object) => (await live({ 'GET /config': { body } }).api.config()).pinNeedsCode;
    expect(await config({ signInMode: 'pin', pinNeedsCode: true })).toBe(true);
    expect(await config({ signInMode: 'pin' })).toBe(false);
    expect(await config({ signInMode: 'otp', pinNeedsCode: true })).toBe(false);
    const { api, calls } = live({
      'POST /auth/pin/start': { body: { state: 'create_pin', codeNeeded: true } },
      'POST /auth/pin/code/send': { body: { requestId: 'req-1', resendAvailableAt: '2026-12-26T05:00:00.000Z', resendsLeft: 3 } },
      'POST /auth/pin/code/check': { body: { checked: true } },
      'POST /auth/pin/set': { body: session },
    });
    expect(await api.pinStart('9876543210')).toEqual({ state: 'create_pin', lockedUntil: null, codeNeeded: true });
    expect(await api.sendPinCode('9876543210')).toMatchObject({ requestId: 'req-1', resendsLeft: 3 });
    await api.sendPinCode('9876543210', 'req-1');
    await api.checkPinCode({ phone: '9876543210', requestId: 'req-1', code: '123456' });
    await api.pinSet({ phone: '9876543210', pin: '4821', pinAgain: '4821', contactConsent: false, otpRequestId: 'req-1' });
    expect(calls.slice(1).map((c) => c.body)).toEqual([
      { phone: '9876543210' },
      { phone: '9876543210', requestId: 'req-1' },
      { phone: '9876543210', requestId: 'req-1', code: '123456' },
      expect.objectContaining({ pin: '4821', otpRequestId: 'req-1' }),
    ]);
  });

  it('start, set (device + language, then the contact tick on the new token) and verify', async () => {
    const { api, calls } = live({
      'POST /auth/pin/start': { body: { state: 'create_pin' } },
      'POST /auth/pin/set': { body: session },
      'PATCH /me': { body: { ...wireAccount, contactMeConsent: true } },
      'POST /auth/pin/verify': { body: session },
    });
    expect(await api.pinStart('9876543210')).toEqual({ state: 'create_pin', lockedUntil: null });
    const set = await api.pinSet({ phone: '9876543210', pin: '4821', pinAgain: '4821', contactConsent: true });
    expect(set.accessToken).toBe('tok-new');
    expect(set.account.pinSet).toBe(true);
    expect(calls[1].body).toEqual({ phone: '9876543210', pin: '4821', pinAgain: '4821', device: { installationId: 'install-uuid', platform: 'android', appVersion: '0.1.0' }, language: 'en' });
    expect(calls[2].method).toBe('PATCH');
    expect(calls[2].headers.Authorization).toBe('Bearer tok-new');
    await api.pinSignIn({ phone: '9876543210', pin: '4821' });
    expect(calls[3].url).toMatch(/\/auth\/pin\/verify$/);
    expect(calls[3].body).toEqual({ phone: '9876543210', pin: '4821', device: { installationId: 'install-uuid', platform: 'android', appVersion: '0.1.0' } });
  });

  it('a PIN proof goes to /auth/step-up/pin; a code still to /auth/step-up/verify', async () => {
    const { api, calls } = live({ 'POST /auth/step-up/pin': { body: { validUntil: 'x' } }, 'POST /auth/step-up/verify': { body: { validUntil: 'x' } } });
    await api.verifyStepUp('delete_account', { requestId: PIN_PROOF, code: '4821' });
    await api.verifyStepUp('delete_account', { requestId: 'req-1', code: '123456' });
    expect(calls.map((c) => [c.url.replace(/.*\/v1/, ''), c.body])).toEqual([
      ['/auth/step-up/pin', { purpose: 'delete_account', pin: '4821' }],
      ['/auth/step-up/verify', { purpose: 'delete_account', requestId: 'req-1', code: '123456' }],
    ]);
  });
});

describe('PIN errors in the person’s words', () => {
  const t = (key: keyof typeof en, params?: Record<string, string | number>) => Object.entries(params ?? {}).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), en[key]);
  const err = (body: Record<string, unknown>) => new ApiError({ status: 400, messages: ['x'], body });
  it('wrong PIN with and without tries left, locked, already set, needs help, codes off', () => {
    expect(errorText(t, err({ code: 'PIN_INVALID', attemptsLeft: 2 }))).toBe('Wrong PIN. 2 tries left.');
    expect(errorText(t, err({ code: 'PIN_INVALID' }))).toBe('Wrong number or PIN.');
    expect(errorText(t, err({ code: 'PIN_LOCKED', lockedUntil: '2026-12-11T10:15:00.000Z' }))).toMatch(/^Too many wrong PINs\. Try again after 3:45 PM\.$/);
    expect(errorText(t, err({ code: 'PIN_ALREADY_SET' }))).toBe(en['pin.alreadySet']);
    expect(errorText(t, err({ code: 'PIN_NEEDS_HELP' }))).toBe(en['pin.needsHelp']);
    expect(errorText(t, err({ code: 'SIGN_IN_BY_PIN' }))).toBe(en['pin.signInByPin']);
  });
});

describe('the pretend server (mock)', () => {
  it('create once, then enter; a wrong PIN or a second create is refused', async () => {
    const api = mockCustomerApi({ latencyMs: 0 });
    expect((await api.pinStart('9876543210')).state).toBe('create_pin');
    await api.pinSet({ phone: '9876543210', pin: '4821', pinAgain: '4821', contactConsent: true });
    expect((await api.pinStart('9876543210')).state).toBe('enter_pin');
    await expect(api.pinSet({ phone: '9876543210', pin: '4821', pinAgain: '4821', contactConsent: true })).rejects.toMatchObject({ code: 'PIN_ALREADY_SET' });
    await expect(api.pinSignIn({ phone: '9876543210', pin: '1111' })).rejects.toMatchObject({ code: 'PIN_INVALID' });
    expect((await api.pinSignIn({ phone: '9876543210', pin: '4821' })).account.pinSet).toBe(true);
  });
});
