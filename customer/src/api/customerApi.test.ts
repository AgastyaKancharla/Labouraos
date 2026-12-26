import { SessionStore } from '@/auth/session';
import { createMemoryStore } from '@/lib/storage';
import { createApiClient } from './client';
import { translate } from '@/i18n/translate';
import { errorText } from './errorText';
import { ApiError } from './errors';
import { liveCustomerApi, refreshSession, toAccount, toBusinessHome, toChatHours, toChatStep, toChatView, toDetails, toJobSeekerHome, toJourney, toPayments, toReferralHome, toSupport } from './live';
import { waitFor } from '@testing-library/react-native';
import { mockLinkToken, mockStepsApi } from '@/verify/mockSteps';
import { MOCK_OTP, mockCustomerApi } from './mock';


type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** A fake fetch answering from a table of "METHOD /path" → { status, body }. */
function fakeServer(table: Record<string, { status?: number; body?: unknown } | ((call: Call) => { status?: number; body?: unknown })>) {
  const calls: Call[] = [];
  const fetchImpl = jest.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const call: Call = { url, method: init.method ?? 'GET', headers: (init.headers ?? {}) as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const key = `${call.method} ${new URL(url).pathname.replace('/customer-api/v1', '')}`;
    const entry = table[key];
    const answer = typeof entry === 'function' ? entry(call) : (entry ?? { status: 404, body: { code: 'NOT_FOUND' } });
    const status = answer.status ?? 200;
    return { ok: status < 300, status, text: async () => (answer.body === undefined ? '' : JSON.stringify(answer.body)) } as Response;
  });
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

const wireAccount = {
  id: 'acc-1',
  phone: '+919876543210',
  phoneVerified: true,
  email: null,
  displayName: 'Ravi Kumar',
  language: 'en',
  contactMeConsent: false,
  status: 'active',
  signInMethods: ['phone'],
  lastProfileId: 'p-1',
  profiles: [
    { id: 'p-1', kind: 'job_seeker', role: 'self', code: 'JS-01234', title: 'Ravi', branchName: null },
    { id: 'p-2', kind: 'referral', role: 'self', code: 'RF-00034', title: 'Ravi', branchName: null },
    { id: 'p-3', kind: 'business', role: 'manager', code: 'BZ-00456', title: 'Test Bakery', branchName: 'Jayanagar' },
  ],
};

function live(table: Parameters<typeof fakeServer>[0], token: string | null = 'tok') {
  const server = fakeServer(table);
  const client = createApiClient({ baseUrl: 'https://api.test/customer-api/v1', getToken: () => token, onUnauthorized: jest.fn(), fetchImpl: server.fetchImpl });
  const api = liveCustomerApi(client, {
    language: async () => 'en',
    device: async () => ({ installationId: 'install-uuid', platform: 'android', appVersion: '0.1.0' }),
  });
  return { api, ...server };
}

describe('the contract mapping (docs/customer-app-api.md)', () => {
  it('maps GET /me: referral → referral_partner, last 4 digits only, business role and branch', () => {
    const a = toAccount(wireAccount as never);
    expect(a.phoneLast4).toBe('3210');
    expect(a.profiles.map((p) => p.kind)).toEqual(['job_seeker', 'referral_partner', 'business']);
    expect(a.profiles[2]).toMatchObject({ businessRole: 'manager', branchName: 'Jayanagar', displayName: 'Test Bakery' });
    expect(a.lastProfileId).toBe('p-1');
  });

  it('job seeker Home: "confirming", day X of 30, hits, booked interview only, refund reference', () => {
    const confirming = toJobSeekerHome({ kind: 'job_seeker', steps: { phone: true, profile: true, consent: true, selfie: true, idCheck: true, terms: true, payment: false }, currentStep: 'payment', payment: { state: 'confirming', amountPaise: 49900 }, guarantee: { active: false }, hits: { count: 0, max: 3 }, interview: null, refund: { state: 'none' } });
    expect(confirming.payment.status).toBe('confirming');
    expect(confirming.steps.payment).toBe('in_progress');
    expect(confirming.guarantee.status).toBe('not_started');

    const running = toJobSeekerHome({ kind: 'job_seeker', code: 'JS-1', firstName: 'Ravi', steps: { phone: true, profile: true, consent: true, selfie: true, idCheck: true, terms: true, payment: true }, payment: { state: 'confirmed', amountPaise: 49900 }, guarantee: { active: true, day: 12, days: 30, endsAt: '2026-12-02T00:00:00Z' }, hits: { count: 1, max: 3 }, interview: { at: '2026-11-16T05:30:00Z', businessName: 'Test Bakery', address: 'JP Nagar', latitude: 1, longitude: 2, replyBy: null, state: 'booked' }, refund: { state: 'paid', reference: 'UPI-1' } });
    expect(running.guarantee).toMatchObject({ status: 'running', day: 12, totalDays: 30, endsOn: '2026-12-02', hits: 1 });
    expect(running.interview).toMatchObject({ businessName: 'Test Bakery', startsAt: '2026-11-16T05:30:00Z' });
    expect(running.refund).toMatchObject({ status: 'paid', upiRef: 'UPI-1', amountPaise: 49900 });

    const notBooked = toJobSeekerHome({ kind: 'job_seeker', steps: {}, payment: { state: 'confirmed' }, guarantee: { active: true, day: 3 }, interview: { state: 'pending', businessName: 'Should not show' } });
    expect(notBooked.interview).toBeNull();
    expect(toJobSeekerHome({ kind: 'job_seeker', steps: {}, payment: { state: 'confirmed' }, nextAction: 'pay_again' }).guarantee.status).toBe('deactivated');
    // 21 Dec 2026: one hit ends the refund, not the 30 days — running on day 4, the refund no longer applies.
    expect(toJobSeekerHome({ kind: 'job_seeker', status: 'active', steps: { payment: true }, payment: { state: 'confirmed' }, guarantee: { active: true, refundApplies: false, day: 4, days: 30 } }).guarantee).toMatchObject({ status: 'running', refundApplies: false, day: 4 });
    // An older server sent only `active` (then meaning "the refund applies").
    expect(toJobSeekerHome({ kind: 'job_seeker', steps: {}, payment: { state: 'confirmed' }, guarantee: { active: true, day: 3 } }).guarantee.refundApplies).toBe(true);
    // 4 Dec 2026: "partly verified" (his Aadhaar is genuine, the name is being checked) is read from idCheck.
    const partly = toJobSeekerHome({ kind: 'job_seeker', status: 'paid_waiting_id', steps: { payment: true }, currentStep: 'id_check', payment: { state: 'confirmed' }, idCheck: { waitingForTeamLead: true, lastResult: 'pending', partlyVerified: true, anotherIdRequested: true } });
    expect(partly).toMatchObject({ idPartlyVerified: true, anotherIdRequested: true, steps: { idCheck: 'in_progress' } });
    expect(toJobSeekerHome({ kind: 'job_seeker', steps: {}, idCheck: { waitingForTeamLead: true, lastResult: 'pending', anotherIdRequested: true } })).toMatchObject({ idPartlyVerified: false, anotherIdRequested: false });
  });

  it('5 Dec: an offer waiting for his reply shows its time, never the business; another ID waits for a Team Lead', () => {
    const offered = toJobSeekerHome({ kind: 'job_seeker', steps: { idCheck: true, payment: true }, payment: { state: 'confirmed' }, guarantee: { active: true, day: 4 }, interview: { state: 'offered', at: '2026-12-07T05:30:00Z', replyBy: '2026-12-06T12:00:00Z', businessName: null, address: null }, nextAction: 'reply_to_offer' });
    expect(offered.interview).toBeNull();
    expect(offered.offer).toEqual({ startsAt: '2026-12-07T05:30:00Z', replyDueAt: '2026-12-06T12:00:00Z', interviewType: null });
    expect(JSON.stringify(offered.offer)).not.toMatch(/business/i);
    expect(offered.interviewAccepted).toBeNull();
    const booked = toJobSeekerHome({ kind: 'job_seeker', steps: {}, payment: { state: 'confirmed' }, interview: { state: 'booked', at: '2026-12-07T05:30:00Z', businessName: 'Test Bakery', address: 'JP Nagar' } });
    expect(booked.offer).toBeNull();
    // Codex on #281: a yes whose details are not out yet is never a pending offer — 'accepted' (or an older server's 'offered' with no reply deadline).
    for (const state of ['accepted', 'offered']) {
      const yes = toJobSeekerHome({ kind: 'job_seeker', steps: {}, payment: { state: 'confirmed' }, interview: { state, at: '2026-12-07T05:30:00Z', replyBy: null, businessName: null } });
      expect(yes.offer).toBeNull();
      expect(yes.interviewAccepted).toEqual({ startsAt: '2026-12-07T05:30:00Z', interviewType: null });
    }
    const withTl = toJobSeekerHome({ kind: 'job_seeker', status: 'paid_waiting_id', steps: { payment: true }, currentStep: 'id_check', payment: { state: 'confirmed' }, idCheck: { waitingForTeamLead: true, lastResult: 'pending' } });
    expect(withTl).toMatchObject({ idWaitingForTeamLead: true, idPartlyVerified: false });
    expect(toJobSeekerHome({ kind: 'job_seeker', steps: { idCheck: true }, idCheck: { waitingForTeamLead: true } }).idWaitingForTeamLead).toBe(false);
  });

  it('business Home: tracker, drafts first (confirmable), open vacancies wait for the visit until approved', () => {
    const h = toBusinessHome({ kind: 'business', code: 'BZ-1', name: 'Test Bakery', tracker: { phoneVerified: true, agreement: false, visitBooked: true, visitDone: false, approved: false }, visit: { state: 'booked', requestedFor: '2026-11-16T05:30:00Z', agentFirstName: 'Suresh' }, vacancies: [{ code: 'VC-1', trade: 'Baker', headcount: 1, status: 'open', belowLegalMinimum: false }], drafts: [{ id: 'd-1', trade: 'Helper' }], counts: { interviewsUpcoming: 0, placements: 0 } });
    expect(h.tracker).toMatchObject({ agreement: 'not_signed', visit: 'booked', visitAgentFirstName: 'Suresh', approval: 'waiting' });
    expect(h.vacancies.map((v) => [v.id, v.status])).toEqual([
      ['d-1', 'draft'],
      ['VC-1', 'waiting_for_visit'],
    ]);
  });

  it('5 Dec: a staff-needed row from sign-up (a server draft) is "being checked", not open; one our team changed waits for the SMS confirmation', () => {
    const h = toBusinessHome({ kind: 'business', tracker: { agreement: true, approved: true }, vacancies: [{ code: 'VC-2', trade: 'Cook', headcount: 1, status: 'draft' }, { code: 'VC-3', trade: 'Helper', headcount: 1, status: 'awaiting_confirmation' }], drafts: [] });
    expect(h.vacancies.map((v) => [v.id, v.status])).toEqual([
      ['VC-2', 'being_checked'],
      ['VC-3', 'awaiting_otp'],
    ]);
  });

  it('referral Home: first name and stage only, server WhatsApp text, payout statement', () => {
    const h = toReferralHome({ kind: 'referral', code: 'RF-1', firstName: 'Manju', paused: false, steps: { terms: true, selfie: true, idCheck: true, upi: false }, share: { link: 'https://app.test/r/RF-1', whatsappText: 'Join: https://app.test/r/RF-1' }, referred: [{ firstName: 'Ravi', stage: 'joined', since: '2026-11-01T00:00:00Z' }], money: { duePaise: 20000, approvedPaise: 0, paidPaise: 40000, yearTotalPaise: 40000, statement: [{ amountPaise: 20000, status: 'paid', date: '2026-11-10T00:00:00Z', upiReference: 'U1' }] } });
    expect(h.steps.upi).toBe('not_started');
    expect(h.shareText).toBe('Join: https://app.test/r/RF-1');
    expect(h.referrals[0]).toEqual({ id: 'r-0', firstName: 'Ravi', stage: 'joined', referredOn: '2026-11-01T00:00:00Z' });
    expect(h.money.payouts[0]).toMatchObject({ status: 'paid', upiRef: 'U1', paidOn: '2026-11-10T00:00:00Z' });
    expect(h.documents).toEqual([]);
  });
});

describe('the real API calls', () => {
  it('5 Dec: "Welcome back" details from a partner profile say referral_partner (the wire says referral)', async () => {
    const { api, calls } = live({
      'GET /me/profiles/p-3/reuse-details': { body: { kind: 'referral', name: 'Manju', area: 'JP Nagar', pincode: '560078', latitude: null, longitude: null, businessName: null } },
    });
    const details = await api.reuseDetails('p-3');
    expect(calls[0]).toMatchObject({ method: 'GET' });
    expect(details).toEqual({ kind: 'referral_partner', name: 'Manju', area: 'JP Nagar', pincode: '560078', latitude: null, longitude: null, businessName: null });
  });

  it('signs in by OTP with the device and language; the contact tick is saved on the account', async () => {
    const { api, calls } = live(
      {
        'POST /auth/otp/send': { body: { requestId: 'otp_1', resendAvailableAt: null, resendsLeft: 3, testModeCode: '123456' } },
        'POST /auth/otp/verify': { body: { accessToken: 'new', refreshToken: 'ref', account: wireAccount, linked: [], next: 'home' } },
        'PATCH /me': { body: { ...wireAccount, contactMeConsent: true } },
      },
      null,
    );
    const sent = await api.sendSignInOtp('9876543210');
    expect(sent.testModeBanner).toBe('Test mode code: 123456');
    const auth = await api.verifySignInOtp({ phone: '9876543210', requestId: 'otp_1', code: '123456', contactConsent: true });
    expect(calls[1].body).toEqual({ phone: '9876543210', requestId: 'otp_1', code: '123456', device: { installationId: 'install-uuid', platform: 'android', appVersion: '0.1.0' }, language: 'en' });
    expect(calls[2]).toMatchObject({ method: 'PATCH', body: { contactMe: true } });
    expect(calls[2].headers.Authorization).toBe('Bearer new');
    expect(auth).toMatchObject({ accessToken: 'new', refreshToken: 'ref', account: { contactMe: true } });
  });

  it('every registration carries the fresh OTP in its body; 409 PROFILE_EXISTS continues the existing record', async () => {
    const { api, calls } = live({
      'POST /auth/step-up/send': { body: { requestId: 'otp_r' } },
      'POST /me/register/referral': { status: 409, body: { statusCode: 409, code: 'PROFILE_EXISTS', profileId: 'p-2' } },
    });
    await api.sendStepUp('register');
    expect(calls[0].body).toEqual({ purpose: 'register' });
    const result = await api.registerReferralPartner(
      { name: 'Manju', partnerType: 'individual', individualKind: 'auto_driver', businessType: null, businessName: null, area: 'JP Nagar', pincode: '560078', pin: { latitude: 12.9, longitude: 77.5 }, messageLanguage: 'en', whatsappPhone: null },
      { requestId: 'otp_r', code: '123456' },
    );
    expect(calls[1].body).toMatchObject({ name: 'Manju', type: 'individual', individualRole: 'auto_driver', locality: 'JP Nagar', latitude: 12.9, heardFrom: 'laboura_app', otp: { requestId: 'otp_r', code: '123456' } });
    expect(calls[1].body).not.toHaveProperty('whatsappPhone');
    expect(result).toEqual({ profile: { id: 'p-2', kind: 'referral_partner', code: null, displayName: 'Manju' }, existing: true });
  });

  it('21 Dec: a number our team registered answers "we will call you" at the role picker and on the form, in the app\'s words', async () => {
    const answer = { status: 409, body: { statusCode: 409, code: 'ALREADY_REGISTERED_CALL_BACK', callBackRequested: true, message: 'This number is already registered with Laboura.' } };
    const { api } = live({ 'POST /me/signups': answer, 'POST /me/register/referral': answer });
    expect(await api.startSignup('referral_partner')).toEqual({ existingProfileId: null, alreadyRegistered: true });
    const failed = await api
      .registerReferralPartner(
        { name: 'Manju', partnerType: 'individual', individualKind: 'auto_driver', businessType: null, businessName: null, area: 'JP Nagar', pincode: '560078', pin: null, messageLanguage: 'en', whatsappPhone: null },
        { requestId: 'otp_r', code: '123456' },
      )
      .catch((err: unknown) => err);
    expect(errorText((key, params) => translate('kn', key, params), failed)).toBe(translate('kn', 'pin.alreadyRegisteredCallBack'));
  });

  it('vacancy: draft, step-up verify, then confirm; deletion: step-up verify, then the request', async () => {
    const { api, calls } = live({
      'POST /me/profiles/p-3/vacancy-drafts': { body: { id: 'd-9', status: 'draft', warnings: { belowLegalMinimum: true, legalMinimumPaise: 2340000 } } },
      'POST /auth/step-up/verify': { body: { validUntil: 'x' } },
      'POST /me/profiles/p-3/vacancy-drafts/d-9/confirm': { status: 201, body: { vacancy: { code: 'VC-9', status: 'open' } } },
      'POST /me/deletion': { status: 201, body: { id: 'del', status: 'requested' } },
    });
    const draft = await api.createVacancy('p-3', { trade: 'Helper', roleTitle: null, openings: 2, salaryMinPaise: 2_000_000, salaryMaxPaise: null, salaryPeriod: 'monthly', businessShiftId: 'sh-1', startDate: '2026-12-01', experienceYears: 2, description: '', legalMinimumAcknowledged: true });
    expect(calls[0].body).toEqual({ form: { tradeSkill: 'Helper', headcount: 2, salaryMinPaise: 2_000_000, salaryPeriod: 'monthly', businessShiftId: 'sh-1', startDate: '2026-12-01', experienceRequiredYears: 2, ownerToldMinimumWage: true } });
    expect(draft).toMatchObject({ id: 'd-9', belowLegalMinimum: true, legalMinimumPaise: 2340000 });
    const confirmed = await api.confirmVacancy('p-3', 'd-9', { otp: { requestId: 'otp_v', code: '123456' }, ownerToldMinimumWage: true });
    expect(calls[1].body).toEqual({ purpose: 'confirm_vacancy', requestId: 'otp_v', code: '123456' });
    expect(calls[2].body).toEqual({ ownerToldMinimumWage: true });
    expect(confirmed.code).toBe('VC-9');
    await api.requestDeletion({ otp: { requestId: 'otp_d', code: '654321' }, acceptGuaranteeLoss: true });
    expect(calls[3].body).toEqual({ purpose: 'delete_account', requestId: 'otp_d', code: '654321' });
    expect(calls[4].body).toEqual({ refundLossAcknowledged: true });
  });

  it('17 Nov: form options map the server\'s marketSalaryMin/MaxPaise onto the trade\'s usual pay (no more ₹NaN)', async () => {
    const { api } = live({
      'GET /me/form-options': { body: { languages: {}, areas: [], trades: [{ name: 'Cook', marketSalaryMinPaise: 1800000, marketSalaryMaxPaise: 3000000, minimumWageLevel: 'skilled', legalMinimumPaise: 2828547, legalMinimumPaiseByZone: { 1: 2828547 } }] } },
    });
    const options = await api.formOptions();
    expect(options.trades[0]).toMatchObject({ id: 'Cook', name: 'Cook', salaryMinPaise: 1800000, salaryMaxPaise: 3000000, legalMinimumPaise: 2828547 });
  });

  it('17 Nov: the business\'s shifts — list, add, remove on my own profile', async () => {
    const shift = { id: 'sh-1', name: 'Morning', startTime: '07:00', endTime: '15:00', label: 'Morning 07:00–15:00', category: 'day' };
    const { api, calls } = live({
      'GET /me/profiles/p-3/shifts': { body: { shifts: [shift] } },
      'POST /me/profiles/p-3/shifts': { status: 201, body: shift },
      'DELETE /me/profiles/p-3/shifts/sh-1': { status: 204 },
    });
    expect(await api.shifts('p-3')).toEqual([shift]);
    expect(await api.addShift('p-3', { name: 'Morning', startTime: '07:00', endTime: '15:00' })).toEqual(shift);
    expect(calls[1].body).toEqual({ name: 'Morning', startTime: '07:00', endTime: '15:00' });
    await api.removeShift('p-3', 'sh-1');
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname.replace('/customer-api/v1', '')}`)).toEqual(['GET /me/profiles/p-3/shifts', 'POST /me/profiles/p-3/shifts', 'DELETE /me/profiles/p-3/shifts/sh-1']);
  });

  it('4 Dec 2026: "Ask to change the time" posts to my own interview; Home reads the request state and a yes after the time', async () => {
    const { api, calls } = live({
      'POST /me/profiles/p-1/interviews/iv-9/time-change-request': { status: 201, body: { interviewId: 'iv-9', requested: true, alreadyAsked: false } },
    });
    expect(await api.askInterviewTimeChange('p-1', 'iv-9', '  After 2 PM  ')).toEqual({ interviewId: 'iv-9', requested: true, alreadyAsked: false });
    expect(calls[0].body).toEqual({ text: 'After 2 PM' });
    await api.askInterviewTimeChange('p-1', 'iv-9');
    expect(calls[1].body).toEqual({});

    const booked = toJobSeekerHome({ kind: 'job_seeker', steps: {}, payment: { state: 'confirmed' }, guarantee: { active: true, day: 3 }, interview: { id: 'iv-9', state: 'booked', at: '2026-11-16T05:30:00Z', businessName: 'Test Bakery', address: 'JP Nagar', canAskTimeChange: true, timeChangeRequested: true } });
    expect(booked.interview).toMatchObject({ id: 'iv-9', canAskTimeChange: true, timeChangeRequested: true });
    expect(booked.interviewTimePassed).toBe(false);
    const late = toJobSeekerHome({ kind: 'job_seeker', steps: {}, payment: { state: 'confirmed' }, guarantee: { active: true, day: 3 }, interview: { id: 'iv-9', state: 'needs_new_time', at: '2026-11-16T05:30:00Z', canAskTimeChange: false } });
    expect(late.interview).toBeNull();
    expect(late.interviewTimePassed).toBe(true);
    const biz = toBusinessHome({ kind: 'business', tracker: {}, visit: {}, vacancies: [], drafts: [], interviews: [{ id: 'iv-1', trade: 'Cook', startsAt: 'a', endsAt: 'b', state: 'upcoming', canAskTimeChange: true, timeChangeRequested: false, candidate: {} }], counts: {} });
    expect(biz.interviews[0]).toMatchObject({ canAskTimeChange: true, timeChangeRequested: false });
  });

  it('links, home and callback paths name only my own profile ids', async () => {
    const { api, calls } = live({
      'POST /me/profiles/p%201/links': { status: 201, body: { url: 'https://app.test/p/register/t' } },
      'POST /me/callback-requests': { status: 201, body: { id: 'cb' } },
    });
    await api.sheetLink('p 1', 'referral_registration');
    expect(calls[0].body).toEqual({ purpose: 'referral_registration' });
    await api.requestCallback({ profileId: 'p-1', topic: 'business', when: 'later', from: '18:00', to: '20:00' });
    expect(calls[1].body).toEqual({ profileId: 'p-1', topic: 'vacancy', preferredFrom: '18:00', preferredTo: '20:00' });
  });
});

describe('the HTTP client', () => {
  it('sends the installation id, renews an expired access token once and retries', async () => {
    let token = 'old';
    let n = 0;
    const server = fakeServer({
      'GET /me': (call) => (call.headers.Authorization === 'Bearer old' ? { status: 401, body: { code: 'CUSTOMER_TOKEN_EXPIRED' } } : { body: wireAccount }),
    });
    const onUnauthorized = jest.fn();
    const client = createApiClient({
      baseUrl: 'https://api.test/customer-api/v1',
      getToken: () => token,
      getHeaders: async () => ({ 'X-Laboura-Installation': 'install-uuid' }),
      refresh: async () => {
        n += 1;
        token = 'fresh';
        return true;
      },
      onUnauthorized,
      fetchImpl: server.fetchImpl,
    });
    await client.get('/me');
    expect(n).toBe(1);
    expect(server.calls.map((c) => c.headers.Authorization)).toEqual(['Bearer old', 'Bearer fresh']);
    expect(server.calls[0].headers['X-Laboura-Installation']).toBe('install-uuid');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('any other 401 ends the session', async () => {
    const server = fakeServer({ 'GET /me': { status: 401, body: { code: 'CUSTOMER_SESSION_ENDED' } } });
    const onUnauthorized = jest.fn();
    const client = createApiClient({ baseUrl: 'https://api.test', getToken: () => 'tok', refresh: async () => true, onUnauthorized, fetchImpl: server.fetchImpl });
    await expect(client.get('/me')).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledWith(expect.any(String), 'CUSTOMER_SESSION_ENDED');
  });

  it('refreshSession swaps both tokens (the old refresh token stops working)', async () => {
    const store = new SessionStore(createMemoryStore());
    await store.start('old', 'refresh-1');
    const server = fakeServer({ 'POST /auth/refresh': { body: { accessToken: 'new', refreshToken: 'refresh-2', account: wireAccount } } });
    await expect(refreshSession('https://api.test/customer-api/v1', store, server.fetchImpl)).resolves.toBe(true);
    expect(server.calls[0].body).toEqual({ refreshToken: 'refresh-1' });
    expect(store.session()).toMatchObject({ accessToken: 'new', refreshToken: 'refresh-2' });
  });

  it('shows the app’s own words for contract error codes', () => {
    const t = (key: string, p?: Record<string, string | number>) => (p ? `${key}:${JSON.stringify(p)}` : key);
    const err = (body: object) => new ApiError({ status: 400, messages: ['x'], body });
    expect(errorText(t as never, err({ code: 'OTP_LIMIT', retryAfterSeconds: 300 }))).toBe('error.otpLimitWait:{"minutes":5}');
    expect(errorText(t as never, err({ code: 'PHONE_IN_USE' }))).toBe('error.phoneInUse');
    expect(errorText(t as never, err({ code: 'VALIDATION_FAILED', message: 'pincode must be 6 digits' }))).toBe('x');
    expect(errorText(t as never, new ApiError({ status: 0, messages: ['net'], isNetworkError: true }))).toBe('common.networkError');
  });
});

describe('pretend data (EXPO_PUBLIC_API_MODE=mock)', () => {
  it('walks a job seeker from sign-in to day 1 of 30, with the registration OTP', async () => {
    const api = mockCustomerApi({ latencyMs: 0 });
    const sent = await api.sendSignInOtp('9876543210');
    await expect(api.verifySignInOtp({ phone: '9876543210', requestId: sent.requestId, code: '000000', contactConsent: false })).rejects.toMatchObject({ code: 'OTP_INVALID' });
    const auth = await api.verifySignInOtp({ phone: '9876543210', requestId: sent.requestId, code: MOCK_OTP, contactConsent: true });
    expect(auth.account).toMatchObject({ phoneVerified: true, phoneLast4: '3210', profiles: [] });
    const step = await api.sendStepUp('register');
    const { profile } = await api.registerJobSeeker({ fullName: 'Ravi Kumar' } as never, { requestId: step.requestId, code: MOCK_OTP });
    expect(profile).toMatchObject({ kind: 'job_seeker', displayName: 'Ravi' });
    // Opening the steps changes nothing; each step finished on the pretend link endpoints shows on Home.
    await api.sheetLink(profile.id, 'registration');
    expect(await api.home(profile.id)).toMatchObject({ steps: { consent: 'not_started' } });
    const steps = mockStepsApi(0);
    const token = mockLinkToken(profile.id);
    const code = await steps.sendLinkOtp(token);
    await steps.verifyRegistrationOtp(token, code.requestId, '123456');
    await steps.submitConsent(token, code.requestId, ['job_matching']);
    await steps.registrationSelfie(token, code.requestId, { uri: 'file:///s.jpg', name: 'selfie.jpg', type: 'image/jpeg' });
    await steps.registrationAadhaarQr(token, code.requestId, 'qr');
    await steps.acceptRegistrationTerms(token, code.requestId);
    await waitFor(async () => expect(await api.home(profile.id)).toMatchObject({ steps: { consent: 'done', selfie: 'done', idCheck: 'done' }, payment: { status: 'confirming' } }));
  });

  it('the pretend agreement shows the business you registered, not a made-up one', async () => {
    const api = mockCustomerApi({ latencyMs: 0 });
    const sent = await api.sendSignInOtp('9876543210');
    await api.verifySignInOtp({ phone: '9876543210', requestId: sent.requestId, code: MOCK_OTP, contactConsent: true });
    const step = await api.sendStepUp('register');
    const { profile } = await api.registerBusiness({ boardName: 'Zoom Foods', contactName: 'Agastya', staffNeeded: [] } as never, { requestId: step.requestId, code: MOCK_OTP });
    const details = await mockStepsApi(0).agreementDetails(mockLinkToken(profile.id));
    expect(details).toMatchObject({ businessName: 'Zoom Foods', ownerName: 'Agastya' });
  });

  it('remembers everything across closing and opening the app (pretend builds keep a file)', async () => {
    let file: string | null = null;
    const persist = { load: async () => file, save: (json: string) => void (file = json) };
    const first = mockCustomerApi({ latencyMs: 0, persist });
    const sent = await first.sendSignInOtp('9876543210');
    await first.verifySignInOtp({ phone: '9876543210', requestId: sent.requestId, code: MOCK_OTP, contactConsent: true });
    const step = await first.sendStepUp('register');
    const { profile } = await first.registerJobSeeker({ fullName: 'Ravi Kumar' } as never, { requestId: step.requestId, code: MOCK_OTP });
    // "Close and open the app": a new pretend server reading the same file.
    const again = mockCustomerApi({ latencyMs: 0, persist });
    expect((await again.me()).profiles).toEqual([expect.objectContaining({ id: profile.id, kind: 'job_seeker' })]);
    expect(await again.home(profile.id)).toMatchObject({ kind: 'job_seeker' });
  });

  it('Google gives no phone; a number ending 0000 finds the agent-made record', async () => {
    const api = mockCustomerApi({ latencyMs: 0 });
    const auth = await api.signInWithGoogle('x');
    expect(auth.account.phoneVerified).toBe(false);
    const sent = await api.sendPhoneOtp({ phone: '9876500000', contactConsent: false });
    const verified = await api.verifyPhoneOtp({ phone: '9876500000', requestId: sent.requestId, code: MOCK_OTP });
    expect(verified.linkedExisting).toEqual([{ kind: 'job_seeker', code: 'JS-1234' }]);
    expect(verified.account.profiles).toHaveLength(1);
  });
});

describe('Sign in with Apple (contract 3.2)', () => {
  it('sends idToken, the raw nonce and the name, with the device', async () => {
    const { api, calls } = live({ 'POST /auth/apple': { body: { accessToken: 'new', refreshToken: 'ref', account: wireAccount, linked: [], next: 'verify_phone' } } }, null);
    await api.signInWithApple({ idToken: 'a.b.c', nonce: 'raw-nonce', name: 'Asha Rao' });
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toMatch(/\/customer-api\/v1\/auth\/apple$/);
    expect(calls[0].body).toMatchObject({ idToken: 'a.b.c', nonce: 'raw-nonce', name: 'Asha Rao', device: { installationId: 'install-uuid' } });
    expect(calls[0].body).not.toHaveProperty('identityToken');
    expect(calls[0].body).not.toHaveProperty('fullName');
  });
});

describe('7 Dec 2026 redesign fields', () => {
  it('support phone/email from /config (blank = null), interview type, the last ID result', () => {
    expect(toSupport({ phone: ' +91 80 1234 5678 ', email: '' })).toEqual({ phone: '+91 80 1234 5678', email: null, whatsapp: null });
    expect(toSupport(undefined)).toEqual({ phone: null, email: null, whatsapp: null });
    // Contact us (21 Dec 2026): only 91 + an Indian mobile is kept.
    expect(toSupport({ whatsapp: '919876543210' }).whatsapp).toBe('919876543210');
    expect(toSupport({ whatsapp: '9876543210' }).whatsapp).toBeNull();
    expect(toSupport({ whatsapp: 'https://evil.example' }).whatsapp).toBeNull();
    const home = toJobSeekerHome({ kind: 'job_seeker', steps: {}, payment: { state: 'confirmed' }, idCheck: { lastResult: 'failed' }, interview: { state: 'booked', at: '2026-12-07T05:30:00Z', businessName: 'B', address: 'A', interviewType: 'phone' } });
    expect(home.interview?.interviewType).toBe('phone');
    expect(home.idCheckResult).toBe('failed');
    expect(toJourney({ entries: [{ id: 'e', kind: 'offer', at: 'x', interviewType: 'walk' as never }] }).entries[0].interviewType).toBeNull();
    expect(toDetails({ kind: 'job_seeker', values: {}, pending: { name: { requestedAt: '2026-12-07T05:00:00Z' } } }, 'p').pending).toEqual({ name: { requestedAt: '2026-12-07T05:00:00Z' } });
  });
});

describe('In-app chat (21 Dec 2026, docs/plans/app-chat-2026-12-21.md)', () => {
  it('the chat readers are tolerant of missing and odd fields', () => {
    expect(toChatView(undefined)).toEqual({ conversation: null, messages: [], hours: null });
    expect(toChatStep(null)).toEqual({ conversation: null, messages: [] });
    const view = toChatView({
      conversation: { id: 'c1', status: 'something_new' },
      messages: [
        {
          id: 'm1',
          sender: 'bot',
          textKey: 'appchat.bot.menuPrompt',
          params: { count: 2, name: 'Ravi', nested: { x: 1 }, gone: null },
          buttons: [
            { id: 'menu', labelKey: 'appchat.btn.menu', kind: 'action' },
            { id: 'open_screen', kind: 'route', route: 'https://evil.example' },
            { id: 'open_screen', kind: 'route', route: '//evil.example/x' },
            { id: 'open_screen', labelKey: 'appchat.btn.open_screen', kind: 'route', route: '/edit-details' },
            { kind: 'action' },
            { id: 'odd', labelKey: 'appchat.btn.odd', kind: 'dance' },
          ],
          createdAt: '2026-12-21T05:00:00.000Z',
        },
        { id: 'm2', sender: 'robot', body: 'x' },
        { sender: 'agent', body: 'no id' },
        { id: 'm3', sender: 'customer', tappedButtonId: 'menu' },
      ],
      hours: { from: '10:00', to: '18:00', openNow: true },
    });
    expect(view.conversation).toEqual({ id: 'c1', status: 'bot', agentFirstName: null, language: 'en' });
    expect(view.messages.map((m) => m.id)).toEqual(['m1', 'm3']);
    expect(view.messages[0].params).toEqual({ count: 2, name: 'Ravi' });
    expect(view.messages[0].buttons).toEqual([
      { id: 'menu', labelKey: 'appchat.btn.menu', kind: 'action' },
      { id: 'open_screen', labelKey: 'appchat.btn.open_screen', kind: 'route', route: '/edit-details' },
      { id: 'odd', labelKey: 'appchat.btn.odd', kind: 'action' },
    ]);
    expect(view.messages[1]).toMatchObject({ sender: 'customer', body: null, textKey: null, params: null, buttons: null, tappedButtonId: 'menu' });
    expect(view.hours).toEqual({ from: '10:00', to: '18:00', openNow: true });
    expect(toChatHours({ from: 'ten', to: '18:00' })).toBeNull();
    expect(toChatStep([{ id: 'm9', sender: 'agent', body: 'Hi' }])).toMatchObject({ conversation: null, messages: [{ id: 'm9', sender: 'agent', body: 'Hi' }] });
    expect(toChatStep({ conversation: { id: 'c2', status: 'with_agent', agentFirstName: ' Asha ', language: 'kn' }, messages: 'nope' })).toEqual({
      conversation: { id: 'c2', status: 'with_agent', agentFirstName: 'Asha', language: 'kn' },
      messages: [],
    });
  });

  it('start sends the profile and the app language; updates ask after the last message', async () => {
    const { api, calls } = live({
      'POST /me/chat/start': { body: { conversation: { id: 'c1', status: 'bot', agentFirstName: null, language: 'kn' }, messages: [] } },
      'GET /me/chat/updates': { body: { conversation: null, messages: [{ id: 'm2', sender: 'agent', body: 'Hi', createdAt: '2026-12-21T05:00:00.000Z' }] } },
      'POST /me/chat/tap': { body: { conversation: null, messages: [] } },
    });
    const started = await api.chatStart('p-1', 'kn');
    expect(started.conversation?.language).toBe('kn');
    expect(calls[0].body).toEqual({ profileId: 'p-1', language: 'kn' });
    const step = await api.chatUpdates('p-1', 'm1');
    expect(new URL(calls[1].url).search).toBe('?profileId=p-1&after=m1');
    expect(step.messages[0].body).toBe('Hi');
    await api.chatTap('p-1', 'talk_to_person');
    expect(calls[2].body).toEqual({ profileId: 'p-1', buttonId: 'talk_to_person' });
  });
});

describe('21 Dec 2026: Payments "checking"', () => {
  it('reads checking (missing = false)', () => {
    const v = toPayments({ due: [{ id: 'd', kind: 'job_seeker_fee', amountPaise: 49_900, label: 'PAY-1', payPageToken: null, checking: true }, { id: 'e', kind: 'job_seeker_fee', amountPaise: 49_900, label: 'PAY-2', payPageToken: null }] });
    expect(v.due.map((d) => d.checking)).toEqual([true, false]);
  });
});
