import type { ApiClient } from './client';
import { ApiError } from './errors';
import { MOCK_OTP, mockCustomerApi } from './mock';
import { liveBusinessPartnerApi, toEarnings, toReferrals, toStaff, toTeam, toVacancyView, vacancyEditBody } from './v3b';

function fakeClient(answers: Record<string, unknown>) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const reply = (method: string) => async (path: string, body?: unknown) => {
    calls.push({ method, path, ...(body !== undefined ? { body } : {}) });
    const key = `${method} ${path}`;
    if (!(key in answers)) throw new Error(`unexpected ${key}`);
    return answers[key];
  };
  const client = {
    request: jest.fn(),
    get: jest.fn((path: string) => reply('GET')(path)),
    post: jest.fn((path: string, body?: unknown) => reply('POST')(path, body)),
    put: jest.fn(),
    patch: jest.fn((path: string, body?: unknown) => reply('PATCH')(path, body)),
    delete: jest.fn((path: string) => reply('DELETE')(path)),
  } as unknown as ApiClient;
  return { client, calls };
}

const vacancyWire = {
  id: 'v1',
  code: 'VC-00018',
  trade: 'Housekeeping',
  openings: 2,
  filled: 1,
  experience: 1,
  salaryMinPaise: 1_700_000,
  salaryMaxPaise: 1_900_000,
  salaryPeriod: 'monthly',
  shift: { id: 'sh1', name: 'General', startTime: '09:00', endTime: '18:00' },
  startDate: '2026-12-04T00:00:00.000Z',
  status: 'awaiting_confirmation',
  canEdit: true,
  canClose: true,
  pipeline: [{ candidate: { firstName: 'Ravi', age: 27, years: 3, languages: ['Kannada'] }, shownAt: '2026-12-01T05:00:00Z', stage: 'interview_booked', interview: { id: 'iv1', startsAt: '2026-12-08T06:30:00Z', state: 'upcoming' } }],
  interviews: { upcoming: [{ id: 'iv1', startsAt: '2026-12-08T06:30:00Z', state: 'upcoming', candidate: { firstName: 'Ravi' } }], past: [] },
};

describe('v3 business and partner API (live)', () => {
  const profilePath = (p: string) => `/me/profiles/${p}`;

  it('reads hiring, a vacancy, staff, team, referrals and earnings at the contract paths', async () => {
    const { client, calls } = fakeClient({
      'GET /me/profiles/p1/hiring': { vacancies: [{ id: 'v1', code: 'VC-00018', trade: 'Housekeeping', openings: 2, filled: 1, salaryMinPaise: 1_700_000, status: 'open', counts: { shown: 4, interviews: 2, selected: 1, joined: 1 } }], interviewsToday: 1, staffUnderGuarantee: 2 },
      'GET /me/profiles/p1/vacancies/v1': vacancyWire,
      'GET /me/profiles/p1/staff': [{ placementId: 'pl1', firstName: 'Ravi', trade: 'Cook', guarantee: { plan: 'guarantee', day: 9, of: 60, replacementsLeft: 2 }, canReportLeft: true }],
      'GET /me/profiles/p1/team': [{ profileId: 'p1', firstName: 'Murugan', role: 'owner', isMe: true }],
      'GET /me/profiles/p2/referrals': [{ id: 'r1', firstName: 'Suma', kind: 'job_seeker', stage: 'joined', earning: { amountPaise: 15_000, status: 'paid', referenceLast4: '4821' } }],
      'GET /me/profiles/p2/earnings': { duePaise: 0, approvedPaise: 15_000, paidThisYearPaise: 30_000, lines: [], payoutDetails: { type: 'upi', masked: 'su••@ybl' } },
    });
    const api = liveBusinessPartnerApi({ api: client, profilePath, verifyStepUp: jest.fn() });
    const hiring = await api.hiring('p1');
    expect(hiring.vacancies[0]).toMatchObject({ code: 'VC-00018', status: 'open', counts: { shown: 4, joined: 1 }, salaryPeriod: 'monthly' });
    expect(hiring.staffUnderGuarantee).toBe(2);
    const view = await api.vacancyView('p1', 'v1');
    expect(view).toMatchObject({ status: 'awaiting_otp', experienceYears: 1, shiftName: 'General', shiftStart: '09:00', startDate: '2026-12-04' });
    expect(view.pipeline[0]).toMatchObject({ key: 'iv1', stage: 'interview_booked', candidate: { firstName: 'Ravi', years: 3 } });
    expect(view.upcoming[0].candidate.firstName).toBe('Ravi');
    expect((await api.staff('p1'))[0].guarantee).toMatchObject({ plan: 'guarantee', day: 9, replacementsLeft: 2 });
    expect((await api.team('p1'))[0]).toMatchObject({ isMe: true, role: 'owner' });
    expect((await api.referrals('p2'))[0].earning).toMatchObject({ status: 'paid', referenceLast4: '4821' });
    expect((await api.earnings('p2')).payoutDetails).toEqual({ type: 'upi', masked: 'su••@ybl' });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toHaveLength(6);
  });

  it('edits, confirms (step-up first), closes and removes a team member with the contract bodies', async () => {
    const { client, calls } = fakeClient({
      'PATCH /me/profiles/p1/vacancies/v1': vacancyWire,
      'POST /me/profiles/p1/vacancies/v1/confirm': { ...vacancyWire, status: 'open' },
      'POST /me/profiles/p1/vacancies/v1/close': { ...vacancyWire, status: 'closed' },
      'DELETE /me/profiles/p1/team/p9': undefined,
    });
    const verifyStepUp = jest.fn(async () => undefined);
    const api = liveBusinessPartnerApi({ api: client, profilePath, verifyStepUp });
    await api.editVacancy('p1', 'v1', { openings: 3, experienceYears: 2, salaryMaxPaise: null });
    expect(calls[0].body).toEqual({ openings: 3, experienceYears: 2, salaryMaxPaise: null });
    const confirmed = await api.confirmVacancyEdit('p1', 'v1', { otp: { requestId: 'r1', code: '123456' }, ownerToldMinimumWage: false });
    expect(verifyStepUp).toHaveBeenCalledWith('confirm_vacancy', 'r1', '123456');
    expect(calls[1].body).toEqual({ ownerToldMinimumWage: false });
    expect(confirmed.status).toBe('open');
    await api.confirmVacancyEdit('p1', 'v1', { otp: null, ownerToldMinimumWage: true });
    expect(verifyStepUp).toHaveBeenCalledTimes(1);
    const closed = await api.closeVacancy('p1', 'v1', { reason: 'filled_elsewhere', note: '  found my cousin ' });
    expect(calls[3].body).toEqual({ reason: 'filled_elsewhere', note: 'found my cousin' });
    expect(closed.status).toBe('closed');
    await api.removeTeamMember('p1', 'p9');
    expect(calls[4]).toEqual({ method: 'DELETE', path: '/me/profiles/p1/team/p9' });
  });

  it('maps unknown stages and statuses to safe ones', () => {
    expect(toVacancyView({ id: 'x', pipeline: [{ stage: 'weird', candidate: {} }] }).pipeline[0].stage).toBe('shown');
    expect(toReferrals([{ id: 'r', stage: 'weird', kind: 'other' }])[0]).toMatchObject({ stage: 'registered', kind: 'job_seeker' });
    expect(toEarnings({ payoutDetails: { masked: 5 } }).payoutDetails).toBeNull();
    expect(vacancyEditBody({})).toEqual({});
  });

  it('reads the server answers as #293 sends them (staff and members wrapped, canConfirm, an ended guarantee)', () => {
    expect(toTeam({ members: [{ profileId: 'a', firstName: 'Ravi', role: 'manager', isMe: false, canRemove: true }] })[0]).toMatchObject({ profileId: 'a', canRemove: true });
    expect(toTeam({ members: [{ profileId: 'b', role: 'owner', isMe: false }] })[0].canRemove).toBe(false);
    expect(toStaff({ staff: [{ placementId: 'p', guarantee: { plan: 'guarantee', day: 61, of: 60, ended: true } }] })[0].guarantee).toBeNull();
    expect(toStaff({ staff: [{ placementId: 'p', guarantee: { plan: 'guarantee', day: 5, of: 60, ended: false } }] })[0].guarantee).toMatchObject({ day: 5 });
    // Only the vacancy's contact person confirms; an older answer without the flag falls back to canEdit.
    expect(toVacancyView({ id: 'x', canEdit: true, canConfirm: false }).canConfirm).toBe(false);
    expect(toVacancyView({ id: 'x', canEdit: true }).canConfirm).toBe(true);
  });
});

describe('v3 business and partner pretend data', () => {
  async function signedInBusiness() {
    const api = mockCustomerApi({ latencyMs: 0 });
    const sent = await api.sendSignInOtp('9876500001');
    await api.verifySignInOtp({ phone: '9876500001', requestId: sent.requestId, code: MOCK_OTP, contactConsent: true });
    const otp = await api.sendStepUp('register');
    const reg = await api.registerBusiness(
      { contactName: 'Murugan', contactRole: 'owner', boardName: 'Test Tiffins', legalName: '', businessType: 'restaurant', employeeBand: '1-5', yearsBand: null, openingTime: null, closingTime: null, shopNumber: '1', street: 'Main', landmark: '', area: 'JP Nagar', pincode: '560078', pin: null, documents: {}, noDocuments: true, staffNeeded: [], billingEmail: '', heardFrom: 'laboura_app' } as never,
      { requestId: otp.requestId, code: MOCK_OTP },
    );
    return { api, profileId: reg.profile.id };
  }

  it('a business sees its pipeline, edits a vacancy, confirms it with the code and closes it', async () => {
    const { api, profileId } = await signedInBusiness();
    const hiring = await api.hiring(profileId);
    expect(hiring.vacancies.length).toBeGreaterThan(0);
    const id = hiring.vacancies[0].id;
    const view = await api.vacancyView(profileId, id);
    expect(view.pipeline.map((p) => p.stage)).toEqual(expect.arrayContaining(['joined', 'interview_booked', 'shown']));
    const edited = await api.editVacancy(profileId, id, { openings: 3 });
    expect(edited).toMatchObject({ openings: 3, status: 'awaiting_otp' });
    await expect(api.confirmVacancyEdit(profileId, id, { otp: { requestId: 'x', code: '000000' }, ownerToldMinimumWage: false })).rejects.toBeInstanceOf(ApiError);
    const confirmed = await api.confirmVacancyEdit(profileId, id, { otp: { requestId: 'x', code: MOCK_OTP }, ownerToldMinimumWage: false });
    expect(confirmed.status).toBe('open');
    // Below the legal minimum: the owner ticks that he knows it, then the same code confirms.
    await api.editVacancy(profileId, id, { salaryMinPaise: 1_500_000 });
    await expect(api.confirmVacancyEdit(profileId, id, { otp: { requestId: 'x', code: MOCK_OTP }, ownerToldMinimumWage: false })).rejects.toMatchObject({ code: 'BELOW_MINIMUM_WAGE_TICK_REQUIRED' });
    expect((await api.confirmVacancyEdit(profileId, id, { otp: null, ownerToldMinimumWage: true })).status).toBe('open');
    const closed = await api.closeVacancy(profileId, id, { reason: 'not_needed' });
    expect(closed).toMatchObject({ status: 'closed', canEdit: false, upcoming: [] });
    await expect(api.editVacancy(profileId, id, { openings: 1 })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('staff with the guarantee, and the owner removes a manager but never himself', async () => {
    const { api, profileId } = await signedInBusiness();
    const staff = await api.staff(profileId);
    expect(staff.find((s) => s.guarantee?.plan === 'guarantee')?.guarantee?.of).toBe(60);
    const team = await api.team(profileId);
    const me = team.find((m) => m.isMe)!;
    await expect(api.removeTeamMember(profileId, me.profileId)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await api.removeTeamMember(profileId, 'p-team-2');
    expect((await api.team(profileId)).map((m) => m.profileId)).not.toContain('p-team-2');
  });

  it('a partner sees people at every step and his earnings', async () => {
    const api = mockCustomerApi({ latencyMs: 0 });
    const sent = await api.sendSignInOtp('9876500002');
    await api.verifySignInOtp({ phone: '9876500002', requestId: sent.requestId, code: MOCK_OTP, contactConsent: true });
    const otp = await api.sendStepUp('register');
    const reg = await api.registerReferralPartner({ name: 'Test Partner', partnerType: 'individual', area: 'JP Nagar', pincode: '560078', pin: null, messageLanguage: 'en', whatsappPhone: null } as never, { requestId: otp.requestId, code: MOCK_OTP });
    const refs = await api.referrals(reg.profile.id);
    expect(refs.map((r) => r.stage)).toEqual(expect.arrayContaining(['joined', 'interview', 'registered', 'lead_sent', 'not_joined']));
    const earnings = await api.earnings(reg.profile.id);
    expect(earnings.paidThisYearPaise).toBe(15_000);
    await expect(api.hiring(reg.profile.id)).rejects.toMatchObject({ code: 'PROFILE_KIND_MISMATCH' });
  });
});
