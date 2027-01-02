import type { ApiClient } from './client';
import { createApiClient } from './client';
import { toSuitableJobs, toSuitablePeople } from './interest';
import { liveCustomerApi, toBlockers, toJobSeekerHome, toSeekerMoney } from './live';
import { toPlans } from './meetings';
import { toShopCheck } from './shopCheck';
import { toVacancyView, vacancyEditBody } from './v3b';
import { PIN_PROOF } from './types';

/** The fields the server already sent and the app dropped (plan 0.2, C1 to C10). */
function live(answers: Record<string, unknown>) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const fetchImpl = jest.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = String(input).replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ method, path, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
    const key = `${method} ${path}`;
    const found = key in answers;
    return { ok: found, status: found ? 200 : 404, text: async () => JSON.stringify(found ? answers[key] : { statusCode: 404 }) } as Response;
  });
  const client: ApiClient = createApiClient({ baseUrl: 'https://api.test', getToken: () => 'tok', onUnauthorized: jest.fn(), fetchImpl: fetchImpl as unknown as typeof fetch });
  return { api: liveCustomerApi(client), calls };
}

describe('C1, C2: jobs and people say what does not fit', () => {
  it('reads fits, the notes it knows, and the other openings', () => {
    const page = toSuitableJobs({
      waiting: null, total: 1,
      jobs: [{ id: 'j1', fits: false, notes: [{ code: 'distance', distanceKm: 9, limitKm: 5 }, { code: 'pay', payUpToPaise: 1_500_000, wantedPaise: 1_800_000 }, { code: 'shift', shift: 'night' }, { code: 'moon' }, { code: 'pay' }] }],
      otherOpenings: [{ id: 'j2', fits: true }, {}],
    }, 1);
    expect(page.jobs[0]).toMatchObject({ fits: false, notes: [{ code: 'distance', distanceKm: 9, limitKm: 5 }, { code: 'pay', payUpToPaise: 1_500_000, wantedPaise: 1_800_000 }, { code: 'shift', shift: 'night' }] });
    expect(page.otherOpenings).toHaveLength(1);
    expect(page.otherOpenings?.[0]).toMatchObject({ id: 'j2', fits: true, notes: [] });
    expect(toSuitableJobs({ waiting: 'consent', otherOpenings: [{ id: 'j2' }] }, 1).otherOpenings).toEqual([]);
  });

  it('reads the first day and the wishes of a person', () => {
    const [person] = toSuitablePeople({ waiting: null, people: [{ ref: 'r1', fits: false, notes: [{ code: 'start', date: '2027-01-20' }], availableFrom: '2027-01-20', wants: ['food', 7] }] }, 1).people;
    expect(person).toMatchObject({ fits: false, notes: [{ code: 'start', date: '2027-01-20' }], availableFrom: '2027-01-20', wants: ['food'] });
  });
});

describe('C3: what the percent is taken of', () => {
  it('keeps the percent and the pay it is worked out from', () => {
    const plans = toPlans({ plans: [{ plan: 'full', feePaise: 300_000, totalPaise: 300_000, feePercent: 15, salaryBasisPaise: 2_000_000 }, { plan: 'single', feePaise: 49_900, totalPaise: 49_900, feePercent: null, salaryBasisPaise: null }], covered: null, check: 'proof' });
    expect(plans.plans.map((p) => [p.feePercent, p.salaryBasisPaise])).toEqual([[15, 2_000_000], [null, null]]);
    expect(plans.check).toBe('proof');
    expect(toPlans({ covered: { plan: 'full', peopleLeft: 2 } }).covered).toEqual({ plan: 'full', peopleLeft: 2 });
  });
});

describe('C4: the shop check', () => {
  it('a proof is asked: it is never read as "we call you"', () => {
    const check = toShopCheck({ state: 'proof', canDo: true, holds: false, hasPhoto: true, photoUrl: 'https://x.test/a.jpg', proof: null, proofKinds: ['gst', 'fssai'], photoKm: null, home: false });
    expect(check).toMatchObject({ state: 'proof', holds: false, hasPhoto: true, photoUrl: 'https://x.test/a.jpg', proof: null, proofKinds: ['gst', 'fssai'] });
  });

  it('something new from a later server still asks nothing of the owner, and a strange picture address is dropped', () => {
    expect(toShopCheck({ state: 'moon', photoUrl: 'javascript:1', proof: { kind: 'gst', last4: '1Z5A' }, photoKm: 4 })).toMatchObject({ state: 'call', holds: true, photoUrl: null, proof: { kind: 'gst', last4: '1Z5A' }, photoKm: 4 });
  });

  it('sends the number of a paper', async () => {
    const { api, calls } = live({ 'POST /me/profiles/b1/shop-check/proof': { state: 'done' } });
    expect((await api.giveShopProof('b1', { kind: 'gst', number: ' 29ABCDE1234F1Z5 ' })).state).toBe('done');
    expect(calls[0]?.body).toEqual({ kind: 'gst', number: '29ABCDE1234F1Z5' });
  });
});

describe('C5: the job seeker home keeps the server\'s own state', () => {
  it('status, step, next action, stop and money', () => {
    const money = { state: 'full', feePaise: 49_900, paidPaise: 49_900, leftPaise: 0, paidAt: '2027-01-01T05:00:00Z', balanceRequest: null };
    const home = toJobSeekerHome({ status: 'active', currentStep: 'complete', nextAction: 'wait_for_offer', stopped: null, money });
    expect(home).toMatchObject({ status: 'active', currentStep: 'complete', nextAction: 'wait_for_offer', stopped: null, money });
    expect(toJobSeekerHome({ stopped: 'under_18' }).stopped).toBe('under_18');
    expect(toJobSeekerHome({}).money).toBeNull();
    expect(toSeekerMoney({ feePaise: 49_900, state: 'moon', balanceRequest: { paymentId: 'x' } })).toMatchObject({ state: 'other', balanceRequest: null });
  });
});

describe('C6, C7: what a vacancy gives', () => {
  it('reads and changes the extras', () => {
    expect(toVacancyView({ id: 'v1', extras: ['food', 3] }).extras).toEqual(['food']);
    expect(toVacancyView({ id: 'v1' }).extras).toEqual([]);
    expect(vacancyEditBody({ extras: [] })).toEqual({ extras: [] });
  });

  it('a new vacancy sends extras, the day off and its hours', async () => {
    const { api, calls } = live({ 'POST /me/profiles/b1/vacancy-drafts': { id: 'd1' } });
    await api.createVacancy('b1', { trade: 'Cook', roleTitle: null, openings: 1, salaryMinPaise: 1, salaryMaxPaise: null, salaryPeriod: 'monthly', businessShiftId: '', startDate: '2027-01-10', experienceYears: 0, description: '', legalMinimumAcknowledged: false, extras: ['food'], weeklyOff: 'Sunday', workingHours: '09:00-18:00' });
    expect(calls[0]?.body).toMatchObject({ form: { extras: ['food'], weeklyOff: 'Sunday', workingHours: '09:00-18:00' } });
    expect(calls[0]?.body).not.toHaveProperty('form.businessShiftId');
  });
});

it('C8: the form options keep the server\'s limits and lists', async () => {
  const { api } = live({ 'GET /me/form-options': { areas: [], trades: [{ name: 'Cook', paidMaxPaise: 2_500_000 }], jobSeeker: { maxTrades: 3, wantedExtras: ['food'] }, vacancy: { extras: ['food'] } } });
  const options = await api.formOptions();
  expect(options.trades[0]?.paidMaxPaise).toBe(2_500_000);
  expect(options.jobSeeker?.maxTrades).toBe(3);
  expect(options.vacancy?.extras).toEqual(['food']);
});

describe('C9: delete now', () => {
  it('says whether it can be done at once and what is in the way', async () => {
    const { api } = live({ 'GET /me/deletion': { canDeleteNow: false, refundOwed: true, blockers: [{ code: 'refund_owed', profileKind: 'referral' }, {}] } });
    expect(await api.deletionInfo()).toMatchObject({ canDeleteNow: false, refundOwed: true, blockers: [{ code: 'refund_owed', profileKind: 'referral_partner' }] });
    expect(toBlockers('x')).toEqual([]);
  });

  it('proves the person first; the tick goes only when it was given', async () => {
    const { api, calls } = live({ 'POST /auth/step-up/pin': {}, 'POST /me/deletion/now': { status: 'done' } });
    expect(await api.deleteNow({ otp: { requestId: PIN_PROOF, code: '4821' }, acceptGuaranteeLoss: false })).toEqual({ status: 'done' });
    expect(await api.deleteNow({ otp: null, acceptGuaranteeLoss: true })).toEqual({ status: 'done' });
    expect(calls.map((c) => [c.path, c.body])).toEqual([
      ['/auth/step-up/pin', { purpose: 'delete_account', pin: '4821' }],
      ['/me/deletion/now', {}],
      ['/me/deletion/now', { refundLossAcknowledged: true }],
    ]);
  });
});

it('C10: every new flag is off unless the server says true', async () => {
  const flags = ['codeSignIn', 'payToApply', 'blurredPhotos', 'stagedPermissions', 'appTerms', 'appCalls', 'appRequests'] as const;
  const off = await live({ 'GET /config': { codeSignIn: 'yes' } }).api.config();
  const on = await live({ 'GET /config': Object.fromEntries(flags.map((f) => [f, true])) }).api.config();
  for (const flag of flags) {
    expect(off[flag]).toBe(false);
    expect(on[flag]).toBe(true);
  }
});
