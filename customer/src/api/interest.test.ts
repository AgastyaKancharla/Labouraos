import { createApiClient } from './client';
import { ApiError } from './errors';
import { interestQueryKeys, nextPage, toSuitableJobs, toSuitablePeople } from './interest';
import { liveCustomerApi } from './live';
import { MOCK_OTP, mockCustomerApi } from './mock';

type Call = { method: string; path: string; body: unknown };

/** The live API over a fake fetch: "METHOD /path?query" → { status, body }. */
function live(table: Record<string, { status?: number; body?: unknown }>) {
  const calls: Call[] = [];
  const fetchImpl = jest.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = String(input).replace('https://api.test/customer-api/v1', '');
    const method = init.method ?? 'GET';
    calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const answer = table[`${method} ${path}`] ?? { status: 404, body: { statusCode: 404, message: `Cannot ${method} ${path}` } };
    const status = answer.status ?? 200;
    return { ok: status < 300, status, text: async () => (answer.body === undefined ? '' : JSON.stringify(answer.body)) } as Response;
  });
  const client = createApiClient({ baseUrl: 'https://api.test/customer-api/v1', getToken: () => 'tok', onUnauthorized: jest.fn(), fetchImpl: fetchImpl as unknown as typeof fetch });
  return { api: liveCustomerApi(client), calls };
}

const wireJob = { id: 'j-1', trade: 'Cook', roleTitle: 'Tandoor', businessKind: 'bakery', area: 'Test Nagar', salaryMinPaise: 1_700_000, salaryMaxPaise: 1_900_000, shift: 'day', workingHours: null, weeklyOff: 'Monday', extras: ['food'], distanceKm: 2.1, interest: 'other_side', fits: true, notes: [] };
const wirePerson = { ref: 'r-1', firstName: 'Deepa', age: 33, trade: 'Cook', yearsExperience: 5, languages: ['Kannada'], distanceKm: 2.3, shift: 'night', interest: 'none', fits: false, notes: [{ code: 'shift', shift: 'night' }], availableFrom: '2027-01-08', wants: ['food'] };

describe('jobs for me, people for my vacancy, Interested (live)', () => {
  it('GET /config jobsAndPeople: true only when the server says so', async () => {
    expect((await live({ 'GET /config': { body: { jobsAndPeople: true } } }).api.config()).jobsAndPeople).toBe(true);
    expect((await live({ 'GET /config': { body: { jobsAndPeople: false } } }).api.config()).jobsAndPeople).toBe(false);
    expect((await live({ 'GET /config': { body: {} } }).api.config()).jobsAndPeople).toBe(false);
  });

  it('GET /config appPayments: true only when the server says so', async () => {
    expect((await live({ 'GET /config': { body: { appPayments: true } } }).api.config()).appPayments).toBe(true);
    for (const body of [{ appPayments: false }, { appPayments: 'on' }, {}]) expect((await live({ 'GET /config': { body } }).api.config()).appPayments).toBe(false);
  });

  it('sends each call to the contract\'s own path, with my profile, the page and encoded ids', async () => {
    const { api, calls } = live({
      'GET /me/profiles/p-1/suitable-jobs?page=2': { body: { page: 2, pageSize: 1, total: 3, waiting: null, canSayInterested: true, jobs: [wireJob] } },
      'POST /me/profiles/p-1/suitable-jobs/j-1/interest': { body: { interest: 'both' } },
      'DELETE /me/profiles/p-1/suitable-jobs/j-1/interest': { body: { interest: 'other_side' } },
      'GET /me/profiles/p-3/vacancies/v-1/suitable-people?page=1': { body: { page: 1, pageSize: 20, total: 1, waiting: null, people: [wirePerson] } },
      'POST /me/profiles/p-3/vacancies/v-1/suitable-people/a%2Fb%3D/interest': { body: { interest: 'you' } },
      'DELETE /me/profiles/p-3/vacancies/v-1/suitable-people/a%2Fb%3D/interest': { body: { interest: 'none' } },
    });
    expect(await api.suitableJobs('p-1', 2)).toEqual({ page: 2, pageSize: 1, total: 3, waiting: null, canSayInterested: true, jobs: [wireJob], almost: [], otherOpenings: [] });
    expect(await api.sayInterestedInJob('p-1', 'j-1')).toBe('both');
    expect(await api.takeBackInterestInJob('p-1', 'j-1')).toBe('other_side');
    expect(await api.suitablePeople('p-3', 'v-1', 1)).toEqual({ page: 1, pageSize: 20, total: 1, waiting: null, people: [wirePerson] });
    expect(await api.sayInterestedInPerson('p-3', 'v-1', 'a/b=')).toBe('you');
    expect(await api.takeBackInterestInPerson('p-3', 'v-1', 'a/b=')).toBe('none');
    // Interested carries no details of anyone: an empty body.
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{}, {}]);
    expect(calls).toHaveLength(6);
  });

  it('a refusal keeps the server\'s code, also under details', async () => {
    const { api } = live({
      'POST /me/profiles/p-1/suitable-jobs/j-1/interest': { status: 409, body: { statusCode: 409, message: 'staff words', details: { code: 'NO_LONGER_SUITABLE' } } },
      'GET /me/profiles/p-1/suitable-jobs?page=1': { status: 404, body: { statusCode: 404, code: 'FEATURE_OFF', message: 'off' } },
    });
    await expect(api.sayInterestedInJob('p-1', 'j-1')).rejects.toMatchObject({ status: 409, code: 'NO_LONGER_SUITABLE' });
    await expect(api.suitableJobs('p-1', 1)).rejects.toMatchObject({ status: 404, code: 'FEATURE_OFF' });
  });
});

describe('reading the answers', () => {
  it('a name, number, address or code the server should not send never gets into the app', () => {
    const jobs = toSuitableJobs({ page: 1, pageSize: 20, total: 1, waiting: null, canSayInterested: true, jobs: [{ ...wireJob, businessName: 'Secret Bakery', address: '12 Secret Road', phone: '9000000001', latitude: 12.9, vacancyCode: 'VC-1' }] }, 1);
    expect(jobs.jobs).toEqual([wireJob]);
    const people = toSuitablePeople({ page: 1, pageSize: 20, total: 1, waiting: null, people: [{ ...wirePerson, name: 'Deepa Secret', phone: '9000000002', dateOfBirth: '1993-01-01', photoUrl: 'https://x.test/p.jpg', code: 'JS-1', hits: 2 }] }, 1);
    expect(people.people).toEqual([wirePerson]);
  });

  it('why no job suits: known reasons with a count, anything else left out', () => {
    const raw = { page: 1, pageSize: 20, total: 0, waiting: null, canSayInterested: true, jobs: [], almost: [{ reason: 'pay', jobs: 1, payUpToPaise: 1_600_000, nearestKm: null }, { reason: 'gender', jobs: 2 }, { reason: 'distance', jobs: 0 }, null] };
    expect(toSuitableJobs(raw, 1).almost).toEqual([{ reason: 'pay', jobs: 1, payUpToPaise: 1_600_000, nearestKm: null }]);
  });

  it('is careful with missing and unknown values', () => {
    expect(toSuitableJobs({ jobs: [{ id: 'x' }, { trade: 'no id' }, null] }, 1)).toEqual({
      page: 1,
      pageSize: 1,
      total: 1,
      waiting: null,
      almost: [],
      canSayInterested: false,
      jobs: [{ id: 'x', trade: '', roleTitle: null, businessKind: null, area: null, salaryMinPaise: null, salaryMaxPaise: null, shift: null, workingHours: null, weeklyOff: null, extras: [], distanceKm: null, interest: 'none', fits: false, notes: [] }],
      otherOpenings: [],
    });
    // A reason the app does not know still means that nothing is listed.
    expect(toSuitableJobs({ waiting: 'new_reason', jobs: [wireJob] }, 1)).toMatchObject({ waiting: 'other', jobs: [] });
    expect(toSuitablePeople({ waiting: 'fee_due', people: [wirePerson] }, 1)).toMatchObject({ waiting: 'fee_due', people: [] });
    expect(toSuitablePeople(undefined, 3)).toEqual({ page: 3, pageSize: 0, total: 0, waiting: null, people: [] });
  });

  it('knows when there is another page', () => {
    expect(nextPage({ page: 1, pageSize: 20, total: 21 }, 20)).toBe(2);
    expect(nextPage({ page: 2, pageSize: 20, total: 21 }, 1)).toBeUndefined();
    expect(nextPage({ page: 1, pageSize: 20, total: 21 }, 0)).toBeUndefined();
    expect(interestQueryKeys.jobs('p-1')).not.toEqual(interestQueryKeys.jobs('p-2'));
  });
});

describe('pretend data', () => {
  it('a job seeker who has not given permission waits, and Interested is refused before the sign-up is finished', async () => {
    const api = mockCustomerApi({ latencyMs: 0 });
    const sent = await api.sendSignInOtp('9876543210');
    await api.verifySignInOtp({ phone: '9876543210', requestId: sent.requestId, code: MOCK_OTP, contactConsent: true });
    const step = await api.sendStepUp('register');
    const { profile } = await api.registerJobSeeker({ fullName: 'Ravi Kumar' } as never, { requestId: step.requestId, code: MOCK_OTP });
    expect((await api.config()).jobsAndPeople).toBe(true);
    expect(await api.suitableJobs(profile.id, 1)).toMatchObject({ waiting: 'consent', canSayInterested: false, jobs: [] });
    await expect(api.sayInterestedInJob(profile.id, 'job-1')).rejects.toMatchObject({ code: 'SIGN_UP_NOT_FINISHED' });
    await expect(api.suitablePeople(profile.id, 'vac-1', 1)).rejects.toBeInstanceOf(ApiError);
  });
});
