import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RegistrationHostProvider } from '../_registration/RegistrationHost';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import RegisterJobSeeker from './index';
import { createBody, EMPTY_FORM, hasDriverTrade, profileBody, validate, type JobSeekerForm } from './payload';

const NOW = new Date('2026-11-11T05:30:00Z');
const housekeeping = { id: 't1', name: 'Housekeeping', salaryMinPaise: 1600000, salaryMaxPaise: 2300000, minimumWageLevel: 'unskilled', legalMinimumPaise: 2340000 };
const painter = { id: 't2', name: 'Painter', salaryMinPaise: 1800000, salaryMaxPaise: 2800000, minimumWageLevel: 'skilled', legalMinimumPaise: 2830000 };

const filled: JobSeekerForm = {
  ...EMPTY_FORM,
  name: 'Kavya Reddy',
  mobile: '9845012345',
  dateOfBirth: '1998-03-14',
  gender: 'female',
  heardFrom: 'toll_free_missed_call',
  place: { area: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 },
  travelKm: '8',
  preferredAreas: ['JP Nagar'],
  trades: [
    { trade: 'Housekeeping', other: '', years: '3' },
    { trade: '__other__', other: 'Laundry / ironing', years: '2' },
  ],
  minSalaryPaise: 1300000,
  maxSalaryPaise: 1600000,
  availableFrom: '2026-11-12',
  shift: 'day',
  jobType: 'full_time',
  spoken: ['Kannada', 'Hindi'],
};

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /trades': [housekeeping, painter],
    'GET /screens/call-registration/options': {
      city: 'Bengaluru',
      areas: [
        { name: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 },
        { name: 'JP Nagar', pincode: '560078', latitude: 12.9063, longitude: 77.5857 },
      ],
    },
    'POST /otp/send': { success: true, requestId: 'otp-1' },
    'POST /otp/verify': { verified: true, requestId: 'otp-1' },
    ...overrides,
  };
}

function seedDraft(form: JobSeekerForm) {
  sessionStorage.setItem('laboura.draft.job-seeker.staff-ca', JSON.stringify(form));
  sessionStorage.setItem('laboura.draft.open.job-seeker.staff-ca', 'draft'); // opened by Resume (owner, 17 Dec 2026)
}

async function verifyMobile(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Send OTP' }));
  await screen.findByText('Code sent to ******2345');
  await user.click(screen.getByLabelText('Digit 1 of 6'));
  await user.paste('552901');
  expect(await screen.findByText('✓ Verified')).toBeInTheDocument();
}

describe('Register a job seeker (CA08)', () => {
  it('29 Nov: Save is never greyed out; without the mobile check it lists what is still needed and sends nothing', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes());
    signInAs('call_agent');
    seedDraft(filled);
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    expect(await screen.findByRole('heading', { name: 'Register a job seeker' })).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save job seeker' });
    expect(save).toBeEnabled();
    await user.click(save);
    expect(await screen.findByText('Still needed: Mobile check by code')).toBeInTheDocument();
    expect(api.calls('POST /job-seekers')).toHaveLength(0);
  });

  it('29 Nov: no best time to call, looking for work since or qualification; the code check sits last, before Save', async () => {
    mockApi(routes());
    signInAs('call_agent');
    seedDraft(filled);
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    expect(await screen.findByRole('heading', { name: 'Register a job seeker' })).toBeInTheDocument();
    for (const gone of ['Best time to call', 'Looking for work since', 'Highest qualification']) expect(screen.queryByLabelText(new RegExp(gone))).toBeNull();
    const check = screen.getByText('Check the mobile number');
    const send = screen.getByRole('button', { name: 'Send OTP' });
    const save = screen.getByRole('button', { name: 'Save job seeker' });
    // The Send OTP button comes after the section title and before Save.
    expect(check.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(send.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/check this number with a code at the end/)).toBeInTheDocument();
  });

  it('29 Nov: a code that ran out asks for a new one and keeps the form', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'POST /job-seekers': apiError(400, 'OTP verification failed or expired') }));
    signInAs('call_agent');
    seedDraft(filled);
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await screen.findByRole('heading', { name: 'Register a job seeker' });
    await verifyMobile(user);
    await user.click(screen.getByRole('button', { name: 'Save job seeker' }));
    expect(await screen.findByText(/The code ran out/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send OTP' })).toBeEnabled();
    expect(screen.getByDisplayValue('Kavya Reddy')).toBeInTheDocument();
    expect(api.calls('POST /job-seekers')).toHaveLength(1);
  });

  it('sends every field the API requires, then the optional extras, and opens the step panel', async () => {
    const user = userEvent.setup();
    const api = mockApi(
      routes({
        'POST /job-seekers': { id: 'js-uuid', code: 'JS-01042' },
        'PATCH /job-seekers/js-uuid/profile': { id: 'js-uuid' },
      }),
    );
    signInAs('call_agent');
    seedDraft(filled);
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    expect(await screen.findByText(/Draft restored/)).toBeInTheDocument();
    await verifyMobile(user);
    expect(await screen.findByText(/Housekeeping in Bengaluru usually earns ₹16,000–₹23,000 a month/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save job seeker' }));

    await waitFor(() => expect(api.calls('POST /job-seekers')).toHaveLength(1));
    expect(api.calls('POST /job-seekers')[0].body).toEqual({
      name: 'Kavya Reddy',
      phone: '9845012345',
      otpRequestId: 'otp-1',
      bestTimeToCall: '09-21',
      dateOfBirth: '1998-03-14',
      gender: 'female',
      heardFrom: 'toll_free_missed_call',
      locality: 'BTM Layout 2nd Stage',
      pincode: '560076',
      latitude: 12.9166,
      longitude: 77.6101,
      travelDistanceKm: 8,
      trades: [
        { trade: 'Housekeeping', yearsExperience: 3 },
        { trade: 'Laundry / ironing', yearsExperience: 2 },
      ],
      availableFrom: '2026-11-12',
      minSalary: 1300000,
      maxSalary: 1600000,
      salaryPeriod: 'monthly',
      shiftPreference: 'day',
      jobType: 'full_time',
      spokenLanguages: ['Kannada', 'Hindi'],
    });
    await waitFor(() => expect(api.calls('PATCH /job-seekers/js-uuid/profile')).toHaveLength(1));
    expect(api.calls('PATCH /job-seekers/js-uuid/profile')[0].body).toMatchObject({
      whatsappPhone: '9845012345',
      preferredLocalities: ['JP Nagar'],
      reason: 'Filled on the registration form',
    });
    // 22 Nov: the "Has" ticks are no longer asked or sent.
    expect(api.calls('PATCH /job-seekers/js-uuid/profile')[0].body).not.toHaveProperty('hasSmartphone');
    expect(api.calls('PATCH /job-seekers/js-uuid/profile')[0].body).not.toHaveProperty('ownVehicle');
    expect(api.calls('PATCH /job-seekers/js-uuid/profile')[0].body).not.toHaveProperty('policeVerified');
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
    expect(sessionStorage.getItem('laboura.draft.job-seeker.staff-ca')).toBeNull();
  });

  it('21 Dec 2026: inside the WhatsApp side panel (a host) a save tells the host and stays; no page change', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const api = mockApi(routes({ 'POST /job-seekers': { id: 'js-uuid', code: 'JS-01042' }, 'PATCH /job-seekers/js-uuid/profile': { id: 'js-uuid' } }));
    signInAs('call_agent');
    seedDraft(filled);
    renderScreen(
      <RegistrationHostProvider value={{ embedded: true, onSaved }}>
        <RegisterJobSeeker />
      </RegistrationHostProvider>,
      { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW },
    );
    expect(await screen.findByText(/Draft restored/)).toBeInTheDocument();
    expect(document.querySelector('.reg.reg--embedded')).not.toBeNull();
    expect(document.querySelector('.lb-topbar__back')).toBeNull();
    await verifyMobile(user);
    await user.click(screen.getByRole('button', { name: 'Save job seeker' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ kind: 'job_seeker', id: 'js-uuid', code: 'JS-01042' }));
    expect(api.calls('POST /job-seekers')).toHaveLength(1);
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
    expect(sessionStorage.getItem('laboura.draft.job-seeker.staff-ca')).toBeNull();
  });

  it('shows "Already registered — open it" when the OTP send finds the number (CA08x)', async () => {
    const user = userEvent.setup();
    mockApi(
      routes({
        'POST /otp/send': { alreadyRegistered: true, type: 'job_seeker', code: 'JS-01042' },
        'GET /screens/call-registration/records/JS-01042': {
          type: 'job_seeker', id: 'js-uuid', code: 'JS-01042', name: 'Kavya Reddy', registeredAt: '2026-11-09T05:00:00Z', registeredBy: 'Deepa Nair',
        },
      }),
    );
    signInAs('call_agent');
    seedDraft(filled);
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await user.click(await screen.findByRole('button', { name: 'Send OTP' }));
    await user.click(await screen.findByRole('button', { name: /Already registered — open it/ }));
    expect(await screen.findByText('This number is already registered')).toBeInTheDocument();
    expect(await screen.findByText(/registered 9 Nov 2026 by Deepa Nair/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Kavya’s record' })).toHaveAttribute('href', '/call-agent/register/job-seeker/js-uuid');
    await user.click(screen.getByRole('button', { name: 'Use a different number' }));
    expect(screen.queryByRole('button', { name: 'Send OTP' })).toBeNull();
    expect(screen.getByText('Type the mobile number in section 1 first.')).toBeInTheDocument();
  });

  it('opens the existing record when the save itself answers 409 with existingJobSeekerCode', async () => {
    const user = userEvent.setup();
    mockApi(
      routes({
        'POST /job-seekers': {
          status: 409,
          body: { statusCode: 409, message: 'Already registered — open it.', details: { existingJobSeekerCode: 'JS-01042' } },
        },
        'GET /screens/call-registration/records/JS-01042': apiError(403, 'no'),
      }),
    );
    signInAs('call_agent');
    seedDraft(filled);
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await verifyMobile(user);
    await user.click(screen.getByRole('button', { name: 'Save job seeker' }));
    expect(await screen.findByText('This number is already registered')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Already registered — open it/ })).toHaveAttribute('href', '/call-agent/register/job-seeker/JS-01042');
  });

  it('warns above the trade’s usual range and never stops Save (CA08w; owner, 28 Dec 2026)', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'POST /job-seekers': { id: 'js-2', code: 'JS-01043' }, 'PATCH /job-seekers/js-2/profile': {} }));
    signInAs('call_agent');
    seedDraft({ ...filled, trades: [{ trade: 'Painter', other: '', years: '5' }], minSalaryPaise: 3000000, maxSalaryPaise: 4000000 });
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await verifyMobile(user);
    const warning = await screen.findByText('⚠ Above the usual range.');
    const box = warning.closest('.warn') as HTMLElement;
    expect(within(box).getByText(/any offer of ₹28,000 or more as suitable/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save job seeker' }));
    await waitFor(() => expect(api.calls('POST /job-seekers')).toHaveLength(1));
  });

  it('26 Dec 2026: the minimum / maximum tip sits directly under the two salary fields and above the trade pay tip', async () => {
    const withTip = { ...painter, fresherMinPaise: 1500000, fresherMaxPaise: 2000000, experiencedMinPaise: 2200000, experiencedMaxPaise: 3200000, experiencedFromYears: 2, payTip: null };
    mockApi(routes({ 'GET /trades': [housekeeping, withTip] }));
    signInAs('call_agent');
    seedDraft({ ...filled, trades: [{ trade: 'Painter', other: '', years: '5' }] });
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    const salaryTip = await screen.findByTestId('salary-tip');
    const tradeTip = await screen.findByTestId('pay-tip');
    const after = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const min = screen.getByLabelText(/Expected salary — minimum/);
    const max = screen.getByLabelText(/Expected salary — maximum/);
    const per = screen.getByLabelText(/^Per/);
    expect(after(min, max)).toBe(true);
    expect(after(max, salaryTip)).toBe(true);
    expect(after(salaryTip, tradeTip)).toBe(true);
    expect(after(tradeTip, per)).toBe(true);
    expect(within(salaryTip).getByTestId('salary-tip-example')).toHaveTextContent('Example for Painter: someone who says ₹22,000 and ₹22,000');
  });

  it('marks missing required fields instead of sending', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes());
    signInAs('call_agent');
    seedDraft({ ...EMPTY_FORM, mobile: '9845012345' });
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await verifyMobile(user);
    await user.click(screen.getByRole('button', { name: 'Save job seeker' }));
    expect(await screen.findByText(/^Still needed: Full name, Date of birth/)).toBeInTheDocument();
    // Owner, 28 Dec 2026: each missing field is red and says "Needed", the count is by Save, the cursor goes to the first.
    const name = screen.getByLabelText(/Full name/);
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription(/Needed/);
    expect(screen.getByTestId('fields-needed')).toHaveTextContent(/^\d+ fields needed$/);
    await waitFor(() => expect(name).toHaveFocus());
    expect(api.calls('POST /job-seekers')).toHaveLength(0);
  });
});

describe('job seeker payload', () => {
  it('lists every missing required field', () => {
    expect(validate(EMPTY_FORM)).toEqual(
      expect.arrayContaining(['name', 'dateOfBirth', 'area', 'trade', 'minSalary']),
    );
    expect(validate(EMPTY_FORM)).not.toEqual(expect.arrayContaining(['bestTime']));
    expect(validate(filled)).toEqual([]);
    expect(validate({ ...filled, minSalaryPaise: 2000000, maxSalaryPaise: 1000000 })).toContain('salaryOrder');
    expect(validate({ ...filled, trades: [{ trade: 'Housekeeping', other: '', years: '1' }, { trade: 'Housekeeping', other: '', years: '2' }] })).toContain('duplicateTrade');
  });

  it('links a referral partner and sets how they heard to referral partner', () => {
    const body = createBody({ ...filled, referredBy: { id: 'ref-1', code: 'RF-00042', name: 'Raju' } }, 'otp-1');
    expect(body).toMatchObject({ referredById: 'ref-1', heardFrom: 'referral_partner' });
  });

  it('sends current salary instead of last salary when working now', () => {
    expect(profileBody({ ...filled, workingNow: 'yes', lastSalaryPaise: 1200000 })).toMatchObject({ currentlyWorking: true, currentSalaryPaise: 1200000 });
    expect(profileBody({ ...filled, workingNow: 'no', lastSalaryPaise: 1200000 })).toMatchObject({ lastSalaryPaise: 1200000 });
    // 29 Nov: the qualification is no longer asked, so an old draft's value is not sent.
    expect(profileBody({ ...filled, qualification: 'graduate' } as JobSeekerForm)).not.toHaveProperty('educationLevel');
  });

  it('28 Dec: "He has" asks two-wheeler, smartphone and licence of anyone, and sends what was ticked', () => {
    expect(hasDriverTrade(filled)).toBe(false);
    expect(profileBody({ ...filled, licence: 'lmv', ownVehicle: true, smartphone: true })).toMatchObject({ drivingLicenceType: 'lmv', ownVehicle: true, hasSmartphone: true });
    expect(profileBody(filled)).not.toHaveProperty('ownVehicle');
    expect(profileBody(filled)).not.toHaveProperty('drivingLicenceType');
  });

  it('28 Dec: a km per work place, anywhere in the city and the needs are sent; a removed place keeps no km', () => {
    expect(profileBody({ ...filled, preferredAreaKm: { 'JP Nagar': 5, Gone: 3 }, anywhere: true, accommodation: true, jobNeeds: ['food', 'pf_esi'] })).toMatchObject({
      preferredAreaKm: { 'JP Nagar': 5 },
      anywhereInCity: true,
      needsAccommodation: true,
      jobNeeds: ['accommodation', 'food', 'pf_esi'],
    });
    for (const key of ['preferredAreaKm', 'anywhereInCity', 'jobNeeds']) expect(profileBody(filled)).not.toHaveProperty(key);
  });

  it('28 Dec: the work place card has its own km, the map draws each circle and lists the areas covered', async () => {
    const user = userEvent.setup();
    seedDraft(filled);
    mockApi(routes());
    signInAs('call_agent');
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    const work = within(await screen.findByRole('group', { name: 'Work place 1' }));
    await screen.findByTestId('travel-map');
    expect(screen.getByTestId('ring-home')).toHaveAttribute('data-km', '8');
    expect(screen.getByTestId('ring-work')).toHaveAttribute('data-km', '8');
    await user.click(work.getByLabelText('3 km'));
    expect(screen.getByTestId('ring-work')).toHaveAttribute('data-km', '3');
    expect(within(screen.getByTestId('covered')).getByText('Covered: 2 of our areas')).toBeInTheDocument();
    expect(within(screen.getByTestId('covered')).getByText('🔴 home 8 km · 🟣 JP Nagar 3 km')).toBeInTheDocument();
  });

  it('28 Dec: only name, mobile, date of birth, area, trade and the lowest pay are required', () => {
    const bare: JobSeekerForm = { ...EMPTY_FORM, name: 'A', mobile: '9845012345', dateOfBirth: '1998-03-14', place: { area: 'JP Nagar', pincode: '', latitude: null, longitude: null }, trades: [{ trade: 'Painter', other: '', years: '' }], minSalaryPaise: 1500000 };
    expect(validate(bare)).toEqual([]);
    const body = createBody(bare, 'otp-1') as Record<string, unknown>;
    expect(body.maxSalary).toBe(1500000);
    for (const key of ['gender', 'heardFrom', 'pincode', 'travelDistanceKm', 'availableFrom', 'shiftPreference', 'jobType']) expect(body).not.toHaveProperty(key);
    expect(validate(EMPTY_FORM)).toEqual(['name', 'dateOfBirth', 'area', 'trade', 'minSalary']);
  });
});

describe('Where he lives and will work: Google area search and preferred work areas (owner, 21 Dec 2026)', () => {
  const areas = [
    { name: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 },
    { name: 'JP Nagar', pincode: '560078', latitude: 12.9063, longitude: 77.5857 },
    { name: 'Banashankari', pincode: '560070', latitude: 12.9255, longitude: 77.5468 },
    { name: 'Jayanagar', pincode: '560041', latitude: 12.925, longitude: 77.5938 },
    { name: 'Koramangala', pincode: '560034', latitude: 12.9352, longitude: 77.6245 },
  ];
  const withAreas = (overrides: Record<string, unknown> = {}) =>
    routes({ 'GET /screens/call-registration/options': { city: 'Bengaluru', areas }, ...overrides });
  const suggestion = (name: string) => ({ enabled: true, suggestions: [{ placeId: 'ChIJabcdefghij12345', name, secondary: 'Bengaluru' }] });
  const details = (pincode: string | null, latitude: number, longitude: number) => ({
    placeId: 'ChIJabcdefghij12345', formattedAddress: 'x', latitude, longitude,
    address: { shopNumber: null, street: null, area: null, pincode, displayName: 'x' }, mapsLink: 'https://www.google.com/maps/search/?api=1&query=1,1',
  });
  const open = async (form: JobSeekerForm) => {
    signInAs('call_agent');
    seedDraft(form);
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await screen.findByRole('heading', { name: 'Register a job seeker' });
  };

  it('is not shown without the /health flag', async () => {
    mockApi(withAreas({ 'GET /health': { status: 'ok' } }));
    await open(filled);
    expect(screen.queryByLabelText('Find the place on Google')).toBeNull();
    expect(screen.queryByTestId('google-preferred-search')).toBeNull();
  });

  it('a pick for the home area fills the nearest known area, the PIN code and the map pin, and asks Google for areas', async () => {
    const user = userEvent.setup();
    const api = mockApi(withAreas({
      'GET /health': { status: 'ok', googlePlaces: true },
      'POST /maps-link/places/autocomplete': suggestion('Jayanagar 4th Block'),
      'POST /maps-link/places/details': details('560011', 12.9255, 77.5938),
      'POST /job-seekers': { id: 'js-uuid', code: 'JS-01042' },
      'PATCH /job-seekers/js-uuid/profile': { id: 'js-uuid' },
    }));
    await open({ ...filled, place: { area: '', pincode: '', latitude: null, longitude: null } });
    await user.type(await screen.findByLabelText('Find the place on Google'), 'jayanagar');
    await user.click(await screen.findByRole('button', { name: /Jayanagar 4th Block/ }));
    expect((api.calls('POST /maps-link/places/autocomplete').at(-1)?.body as { kind?: string }).kind).toBe('area');
    expect(await screen.findByText('Filled from Google — check and correct')).toBeInTheDocument();
    await verifyMobile(user);
    await user.click(screen.getByRole('button', { name: 'Save job seeker' }));
    await waitFor(() => expect(api.calls('POST /job-seekers')).toHaveLength(1));
    expect(api.calls('POST /job-seekers')[0].body).toMatchObject({ locality: 'Jayanagar', pincode: '560011', latitude: 12.9255, longitude: 77.5938 });
  });

  it('a pick that is not near any area of ours still fills the PIN code and pin, and asks him to pick the area', async () => {
    const user = userEvent.setup();
    mockApi(withAreas({
      'GET /health': { status: 'ok', googlePlaces: true },
      'POST /maps-link/places/autocomplete': suggestion('Hosur Road'),
      'POST /maps-link/places/details': details('560100', 12.85, 77.66),
    }));
    await open({ ...filled, place: { area: '', pincode: '', latitude: null, longitude: null } });
    await user.type(await screen.findByLabelText('Find the place on Google'), 'hosur');
    await user.click(await screen.findByRole('button', { name: /Hosur Road/ }));
    expect(await screen.findByText(/not in our area list yet/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('560100')).toBeInTheDocument();
  });

  it('a failed Google search never blocks: a small note, and the area list still works', async () => {
    const user = userEvent.setup();
    mockApi(withAreas({
      'GET /health': { status: 'ok', googlePlaces: true },
      'POST /maps-link/places/autocomplete': { status: 500, body: { statusCode: 500, message: 'x' } },
    }));
    await open(filled);
    await user.type(await screen.findByLabelText('Find the place on Google'), 'jayanagar');
    expect(await screen.findByText('Google search is not answering. Type the details below.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save job seeker' })).toBeEnabled();
  });

  it('preferred work areas: a Google pick adds the area by its list name, at most 3, and saving sends them', async () => {
    const user = userEvent.setup();
    const api = mockApi(withAreas({
      'GET /health': { status: 'ok', googlePlaces: true },
      'POST /maps-link/places/autocomplete': suggestion('Banashankari'),
      'POST /maps-link/places/details': details('560070', 12.9255, 77.5468),
      'POST /job-seekers': { id: 'js-uuid', code: 'JS-01042' },
      'PATCH /job-seekers/js-uuid/profile': { id: 'js-uuid' },
    }));
    await open({ ...filled, preferredAreas: ['JP Nagar', 'Jayanagar'] });
    const search = within(await screen.findByTestId('google-preferred-search'));
    await user.type(search.getByLabelText('Find a work area on Google'), 'banash');
    await user.click(await search.findByRole('button', { name: /Banashankari/ }));
    expect(await screen.findByText('Added to the preferred work areas')).toBeInTheDocument();
    // A fourth is refused with a note; nothing more is added.
    await user.type(search.getByLabelText('Find a work area on Google'), 'banash');
    await user.click(await search.findByRole('button', { name: /Banashankari/ }));
    await verifyMobile(user);
    await user.click(screen.getByRole('button', { name: 'Save job seeker' }));
    await waitFor(() => expect(api.calls('PATCH /job-seekers/js-uuid/profile')).toHaveLength(1));
    expect(api.calls('PATCH /job-seekers/js-uuid/profile')[0].body).toMatchObject({ preferredLocalities: ['JP Nagar', 'Jayanagar', 'Banashankari'] });
  });

  it('with 3 preferred areas the list picker offers no more, and one more from Google says why not', async () => {
    const user = userEvent.setup();
    mockApi(withAreas({
      'GET /health': { status: 'ok', googlePlaces: true },
      'POST /maps-link/places/autocomplete': suggestion('Koramangala'),
      'POST /maps-link/places/details': details('560034', 12.9352, 77.6245),
    }));
    await open({ ...filled, preferredAreas: ['JP Nagar', 'Jayanagar', 'Banashankari'] });
    expect(screen.queryByPlaceholderText('Add area')).toBeNull();
    const search = within(await screen.findByTestId('google-preferred-search'));
    await user.type(search.getByLabelText('Find a work area on Google'), 'koramangala');
    await user.click(await search.findByRole('button', { name: /Koramangala/ }));
    expect(await screen.findByText('He already has 3 preferred work areas. Remove one first.')).toBeInTheDocument();
    expect(screen.queryByText('Koramangala', { selector: '.reg-chip' })).toBeNull();
  });

  it('the form sends at most 3 preferred areas even from an older draft', () => {
    expect(profileBody({ ...filled, preferredAreas: ['A', 'B', 'C', 'D', 'E'] })).toMatchObject({ preferredLocalities: ['A', 'B', 'C'] });
    expect(profileBody({ ...filled, preferredAreas: [] })).not.toHaveProperty('preferredLocalities');
  });
});
