import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import AddVacancy from './index';
import { EMPTY_VACANCY, vacancyBody, type VacancyForm } from './payload';

const NOW = new Date('2026-11-11T05:30:00Z');
const cook = { id: 't1', name: 'Cook', salaryMinPaise: 1800000, salaryMaxPaise: 3000000, minimumWageLevel: 'unskilled', legalMinimumPaise: 2340000 };
const hotel = { id: 'b1', code: 'BZ-00318', name: 'Sri Sai Hotel', locality: 'HSR Layout', verificationStatus: 'verified', canShowCandidates: true, contactName: 'Shankar', contactRole: 'owner', branches: [] };
const morning = { id: 'sh-1', name: 'Morning', startTime: '07:00', endTime: '15:00', label: 'Morning 07:00–15:00', category: 'day' };
const form: VacancyForm = {
  ...EMPTY_VACANCY,
  business: hotel,
  trade: 'Cook',
  roleTitle: 'South Indian cook',
  headcount: '2',
  salaryMinPaise: 1800000,
  salaryMaxPaise: 2200000,
  businessShiftId: 'sh-1',
  startsAt: '07:00',
  endsAt: '15:00',
  weeklyOff: 'monday',
  experience: '2',
  startDate: '2026-11-16',
  extras: ['food', 'overtime'],
  interviewDate: '2026-11-12',
};

describe('Add a vacancy (CA09)', () => {
  it('29 Nov: when usual pay is below the legal minimum, the hint names only the legal minimum', async () => {
    mockApi({
      'GET /trades': [{ ...cook, hintMinPaise: 2340000, hintMaxPaise: 2340000 }],
      'GET /businesses/b1/shifts': [morning],
    });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    expect(await screen.findByText(/Cook: the legal minimum is ₹23,400 a month/)).toBeInTheDocument();
    expect(screen.queryByText(/usually earns/)).not.toBeInTheDocument();
  });

  it('needs the legal minimum wage tick, saves, then the owner confirms with the code read out', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /trades': [cook],
      'GET /businesses/b1/shifts': [morning],
      'POST /vacancies': { id: 'v1', code: 'VC-00071', status: 'awaiting_confirmation' },
      'POST /vacancies/v1/confirmation/send-code': { otpRequestId: 'otp-v', sentToLast4: '4321', contactName: 'Shankar Rao' },
      'POST /vacancies/v1/confirm': { status: 'open' },
    });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    expect(await screen.findByText('Below the legal minimum wage.')).toBeInTheDocument();
    // Rev 193: the legal minimum shown is the one for the chosen business's zone.
    expect(api.calls('GET /trades').some((c) => c.query.get('businessId') === 'b1')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Save vacancy' }));
    expect(screen.getByText('Tick this after telling the owner.')).toBeInTheDocument();
    // 29 Nov: the tick is far above Save, so Save itself says what is missing.
    expect(screen.getByText('Still needed: Owner told about the legal minimum wage')).toBeInTheDocument();
    expect(api.calls('POST /vacancies')).toHaveLength(0);
    await user.click(screen.getByLabelText('Owner told about the legal minimum wage'));
    await user.click(screen.getByRole('button', { name: 'Save vacancy' }));
    await waitFor(() => expect(api.calls('POST /vacancies')).toHaveLength(1));
    expect(api.calls('POST /vacancies')[0].body).toMatchObject({
      businessId: 'b1', tradeSkill: 'Cook', headcount: 2, salaryMinPaise: 1800000, salaryMaxPaise: 2200000, salaryPeriod: 'monthly',
      ownerToldMinimumWage: true, businessShiftId: 'sh-1', workingHours: '07:00–15:00', weeklyOff: 'monday', experienceRequiredYears: 2,
      startDate: '2026-11-16', extras: ['food', 'overtime'], interviewType: 'walk_in', walkInDate: '2026-11-12',
    });
    expect(await screen.findByText(/Vacancy saved · VC-00071 · Sri Sai Hotel/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send code to the owner' }));
    expect(await screen.findByText(/sent to Shankar Rao \(\*\*\*\*\*\*4321\)/)).toBeInTheDocument();
    await user.click(screen.getByLabelText('Digit 1 of 6'));
    await user.paste('123456');
    await waitFor(() => expect(api.calls('POST /vacancies/v1/confirm')[0]?.body).toEqual({ otpRequestId: 'otp-v', code: '123456', method: 'code_on_call' }));
    expect(await screen.findByText(/Confirmed by Shankar Rao/)).toBeInTheDocument();
    // 30 Nov: "matching has started" only for a business that can be shown candidates.
    expect(screen.getByText(/Confirmed by Shankar Rao · matching has started/)).toBeInTheDocument();
  });

  it('1 Dec: below the legal minimum, the owner must agree on the call before the code confirms', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /trades': [cook],
      'GET /businesses/b1/shifts': [morning],
      'POST /vacancies': { id: 'v1', code: 'VC-00071', status: 'awaiting_confirmation', belowLegalMinimum: true },
      'POST /vacancies/v1/confirmation/send-code': { otpRequestId: 'otp-v', sentToLast4: '4321', contactName: 'Shankar Rao' },
      'POST /vacancies/v1/confirm': { status: 'open' },
    });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    await user.click(await screen.findByLabelText('Owner told about the legal minimum wage'));
    await user.click(screen.getByRole('button', { name: 'Save vacancy' }));
    await user.click(await screen.findByRole('button', { name: 'Send code to the owner' }));
    await screen.findByText(/sent to Shankar Rao/);
    // 28 Dec: ticked once on the form, so it comes ticked; unticked, the code does not confirm.
    const accept = screen.getByLabelText(/The owner said on this call that he understands/);
    expect(accept).toBeChecked();
    await user.click(accept);
    await user.click(screen.getByLabelText('Digit 1 of 6'));
    await user.paste('123456');
    expect(await screen.findByText(/Tick the box first: the owner must agree/)).toBeInTheDocument();
    expect(api.calls('POST /vacancies/v1/confirm')).toHaveLength(0);
    await user.click(screen.getByLabelText(/The owner said on this call that he understands/));
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(api.calls('POST /vacancies/v1/confirm')[0]?.body).toEqual({ otpRequestId: 'otp-v', code: '123456', method: 'code_on_call', acceptBelowMinimum: true }));
  });

  it('can send the owner a confirmation link instead', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /trades': [cook],
      'GET /businesses/b1/shifts': [morning],
      'POST /vacancies': { id: 'v1', code: 'VC-00071' },
      'POST /vacancies/v1/confirmation-link': { success: true, expiresAt: '2026-11-13T05:30:00Z', sentToLast4: '4321' },
    });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...form, salaryMinPaise: 2500000, salaryMaxPaise: 2800000 }));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    await user.click(await screen.findByRole('button', { name: 'Save vacancy' }));
    // Rev 211: the link goes with "Send on WhatsApp" (SMS as backup) or "Send by SMS".
    expect(await screen.findByText('Send a link instead')).toBeInTheDocument();
    await user.click(within(screen.getByTestId('vacancy-link-buttons')).getByRole('button', { name: 'Send by SMS' }));
    await waitFor(() => expect(api.calls('POST /vacancies/v1/confirmation-link')).toHaveLength(1));
    expect(api.calls('POST /vacancies/v1/confirmation-link')[0]!.body).toEqual({ channel: 'sms' });
    expect(await screen.findByText(/Confirmation link sent to \*\*\*\*\*\*4321/)).toBeInTheDocument();
  });

  it('finishes a staff-needed draft and submits it for the owner’s confirmation', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /trades': [cook],
      'GET /vacancies/v9': {
        id: 'v9', code: 'VC-00090', tradeSkill: 'Cook', headcount: 2, salaryMinPaise: 2500000, salaryMaxPaise: 2800000, salaryPeriod: 'monthly', shift: 'day',
        startDate: '2026-11-16T00:00:00.000Z', status: 'draft',
        business: { id: 'b1', code: 'BZ-00318', name: 'Annapoorna Mess', locality: 'BTM', verificationStatus: 'lead', inPersonOnboardedAt: null },
      },
      'GET /businesses/b1/shifts': [morning],
      'PATCH /vacancies/v9': {},
      'POST /vacancies/v9/submit-for-confirmation': { id: 'v9', code: 'VC-00090' },
    });
    signInAs('call_agent');
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new?draft=v9', now: NOW });
    expect(await screen.findByRole('heading', { name: 'Finish the vacancy' })).toBeInTheDocument();
    expect(await screen.findByText(/Annapoorna Mess · BTM · not verified yet/)).toBeInTheDocument();
    // The draft's old shift word shows until a business shift is picked; picking one fills the working hours.
    await user.click(await screen.findByTestId('vacancy-more-toggle'));
    expect(await screen.findByText('Shift written earlier: day')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: morning.label }));
    expect(screen.getByLabelText(/^Starts/)).toHaveValue('07:00');
    expect(screen.getByLabelText(/^Ends/)).toHaveValue('15:00');
    await user.selectOptions(screen.getByLabelText(/Weekly off/), 'sunday');
    await user.click(screen.getByRole('button', { name: 'Save vacancy' }));
    await waitFor(() => expect(api.calls('POST /vacancies/v9/submit-for-confirmation')).toHaveLength(1));
    expect(api.calls('PATCH /vacancies/v9')[0].body).toMatchObject({ businessShiftId: 'sh-1', workingHours: '07:00–15:00', weeklyOff: 'sunday', startDate: '2026-11-16T00:00:00.000Z' });
    expect(await screen.findByText(/Vacancy saved · VC-00090/)).toBeInTheDocument();
  });

  // 20 Dec: "timings are not working". Real cause: the typed Starts / Ends only went into the workingHours text, while the
  // vacancy's stored shift times came from the picked business shift, so the two disagreed (and picking another shift kept the old
  // typed times). These two tests failed on the old form.
  it('20 Dec bug: times typed that differ from the picked shift are the times saved (the shift is found or added from them)', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /trades': [cook],
      'GET /businesses/b1/shifts': [morning],
      'POST /businesses/b1/shifts': { ...morning, id: 'sh-new', name: '07:00 AM – 4:00 PM', endTime: '16:00', label: '7:00 AM–4:00 PM' },
      'POST /vacancies': { id: 'v1', code: 'VC-00071', status: 'awaiting_confirmation' },
    });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...form, businessShiftId: 'sh-1', endsAt: '16:00', salaryMinPaise: 2500000, salaryMaxPaise: 2800000 }));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    await user.click(await screen.findByRole('button', { name: 'Save vacancy' }));
    await waitFor(() => expect(api.calls('POST /vacancies')).toHaveLength(1));
    expect(api.calls('POST /businesses/b1/shifts')[0]?.body).toEqual({ startTime: '07:00', endTime: '16:00' });
    expect(api.calls('POST /vacancies')[0].body).toMatchObject({ businessShiftId: 'sh-new', workingHours: '07:00–16:00' });
  });

  it('20 Dec bug: tapping another shift replaces the typed times (they used to stay)', async () => {
    const user = userEvent.setup();
    const night = { id: 'sh-2', name: 'Night', startTime: '22:00', endTime: '06:00', label: 'Night 10:00 PM–6:00 AM', category: 'night' };
    mockApi({ 'GET /trades': [cook], 'GET /businesses/b1/shifts': [morning, night] });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...form, businessShiftId: '', startsAt: '', endsAt: '' }));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    await user.click(await screen.findByTestId('vacancy-more-toggle'));
    await user.click(await screen.findByRole('button', { name: morning.label }));
    expect(screen.getByLabelText(/^Starts/)).toHaveValue('07:00');
    await user.click(screen.getByRole('button', { name: night.label }));
    expect(screen.getByLabelText(/^Starts/)).toHaveValue('22:00');
    expect(screen.getByLabelText(/^Ends/)).toHaveValue('06:00');
    expect(screen.getByRole('button', { name: night.label })).toHaveAttribute('aria-pressed', 'true');
  });

  it('typed times that already are one of the business\'s shifts reuse it: no new shift is added', async () => {
    const user = userEvent.setup();
    const api = mockApi({ 'GET /trades': [cook], 'GET /businesses/b1/shifts': [morning], 'POST /vacancies': { id: 'v1', code: 'VC-00071' } });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...form, businessShiftId: '', salaryMinPaise: 2500000, salaryMaxPaise: 2800000 }));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    await user.click(await screen.findByRole('button', { name: 'Save vacancy' }));
    await waitFor(() => expect(api.calls('POST /vacancies')).toHaveLength(1));
    expect(api.calls('POST /businesses/b1/shifts')).toHaveLength(0);
    expect(api.calls('POST /vacancies')[0].body).toMatchObject({ businessShiftId: 'sh-1', workingHours: '07:00–15:00' });
  });

  it('a business with no shifts yet: the agent only types Starts and Ends, and Save adds the shift', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /trades': [cook],
      'GET /businesses/b1/shifts': [],
      'POST /businesses/b1/shifts': { ...morning, id: 'sh-9', name: 'x', startTime: '22:00', endTime: '06:00', label: '10:00 PM–6:00 AM', category: 'night' },
      'POST /vacancies': { id: 'v1', code: 'VC-00071', status: 'awaiting_confirmation' },
    });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...form, businessShiftId: '', startsAt: '', endsAt: '', salaryMinPaise: 2500000, salaryMaxPaise: 2800000 }));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    expect(screen.queryByRole('button', { name: 'Save shift' })).not.toBeInTheDocument();
    await user.click(await screen.findByTestId('vacancy-more-toggle'));
    await user.type(await screen.findByLabelText(/^Starts/), '22:00');
    await user.type(screen.getByLabelText(/^Ends/), '06:00');
    await user.click(screen.getByRole('button', { name: 'Save vacancy' }));
    await waitFor(() => expect(api.calls('POST /vacancies')).toHaveLength(1));
    expect(api.calls('POST /businesses/b1/shifts')[0]?.body).toEqual({ startTime: '22:00', endTime: '06:00' });
    expect(api.calls('POST /vacancies')[0].body).toMatchObject({ businessShiftId: 'sh-9', workingHours: '22:00–06:00' });
  });

  it('asks only the job; the rest is closed under "More details" and takes defaults', async () => {
    const user = userEvent.setup();
    const api = mockApi({ 'GET /trades': [cook], 'GET /businesses/b1/shifts': [morning], 'POST /vacancies': { id: 'v1', code: 'VC-00071' } });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...EMPTY_VACANCY, business: hotel, trade: 'Cook', salaryMinPaise: 2500000, salaryMaxPaise: 2800000 }));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    expect(await screen.findByLabelText(/Openings/)).toBeInTheDocument();
    for (const label of [/^Starts/, /Weekly off/, /Job title/, /Job description/]) expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save vacancy' }));
    await waitFor(() => expect(api.calls('POST /vacancies')).toHaveLength(1));
    const body = api.calls('POST /vacancies')[0].body as Record<string, unknown>;
    expect(body).toMatchObject({ weeklyOff: 'rotational', interviewType: 'walk_in', headcount: 1, startDate: '2026-11-11' });
    expect(body).not.toHaveProperty('businessShiftId');
    expect(body).not.toHaveProperty('workingHours');
    expect(api.calls('POST /businesses/b1/shifts')).toHaveLength(0);
  });

  it('chips save the gender, job gives and pay per day', async () => {
    const user = userEvent.setup();
    const api = mockApi({ 'GET /trades': [cook], 'GET /businesses/b1/shifts': [morning], 'POST /vacancies': { id: 'v1', code: 'VC-00071' } });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...form, extras: [], salaryMinPaise: 100000, salaryMaxPaise: 120000 }));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    await user.click(await screen.findByRole('button', { name: 'Day' }));
    await user.click(screen.getByRole('button', { name: 'More details (optional)' }));
    await user.click(screen.getByRole('button', { name: 'Female' }));
    await user.type(screen.getByLabelText(/Written reason/), 'Ladies hostel kitchen');
    await user.click(screen.getByRole('button', { name: /Food/ }));
    const tick = screen.queryByLabelText('Owner told about the legal minimum wage');
    if (tick) await user.click(tick);
    await user.click(screen.getByRole('button', { name: 'Save vacancy' }));
    await waitFor(() => expect(api.calls('POST /vacancies')).toHaveLength(1));
    expect(api.calls('POST /vacancies')[0].body).toMatchObject({ genderRequirement: 'female', genderReason: 'Ladies hostel kitchen', salaryPeriod: 'daily', extras: ['food'] });
  });

  it('saves with only the top fields: walk-in, no interview day, experience 0, start date today (IST)', async () => {
    const user = userEvent.setup();
    const api = mockApi({ 'GET /trades': [cook], 'GET /businesses/b1/shifts': [morning], 'POST /vacancies': { id: 'v1', code: 'VC-00071' } });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...form, experience: '', startDate: '', interviewDate: '', salaryMinPaise: 2500000, salaryMaxPaise: 2800000 }));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    await user.click(await screen.findByRole('button', { name: 'Save vacancy' }));
    await waitFor(() => expect(api.calls('POST /vacancies')).toHaveLength(1));
    const body = api.calls('POST /vacancies')[0].body as Record<string, unknown>;
    expect(body).toMatchObject({ interviewType: 'walk_in', experienceRequiredYears: 0, startDate: '2026-11-11', businessShiftId: 'sh-1' });
    expect(body).not.toHaveProperty('walkInDate');
  });

  it('nothing extra blocks: a half-filled fixed time saves as walk-in, a start alone is kept in words', async () => {
    const user = userEvent.setup();
    const api = mockApi({ 'GET /trades': [cook], 'GET /businesses/b1/shifts': [morning], 'POST /vacancies': { id: 'v1', code: 'VC-00071' } });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...form, interviewType: 'scheduled', interviewDate: '', endsAt: '', weeklyOff: '', salaryMinPaise: 2500000, salaryMaxPaise: 2800000 }));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    await user.click(await screen.findByRole('button', { name: 'Save vacancy' }));
    await waitFor(() => expect(api.calls('POST /vacancies')).toHaveLength(1));
    const body = api.calls('POST /vacancies')[0].body as Record<string, unknown>;
    expect(body).toMatchObject({ interviewType: 'walk_in', workingHours: 'From 7:00 AM', weeklyOff: 'rotational' });
    expect(body).not.toHaveProperty('interviewSlots');
    expect(body).not.toHaveProperty('businessShiftId');
    expect(api.calls('POST /businesses/b1/shifts')).toHaveLength(0);
  });

  it('the legal minimum warning names the business\'s zone, not Bengaluru, outside Zone 1', async () => {
    mockApi({ 'GET /trades': [{ ...cook, zone: 2, legalMinimumPaise: 2340000 }], 'GET /businesses/b1/shifts': [morning] });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    expect(await screen.findByText(/The legal minimum for this trade in this area \(Zone 2\) is about ₹23,400 a month/)).toBeInTheDocument();
    expect(screen.queryByText(/Bengaluru’s legal minimum/)).not.toBeInTheDocument();
  });

  // BUG-CA-01 (live QA, 2 Dec): a max salary below the min only said
  // "Fill this in.", same as every other empty field, with no clear reason.
  it('a maximum salary below the minimum shows the clear message, not "Fill this in."', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /trades': [cook], 'GET /businesses/b1/shifts': [morning] });
    signInAs('call_agent');
    // Both filled, max below min: vacancyErrors() reports 'salaryOrder', not 'salaryMin'.
    sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...form, salaryMinPaise: 2500000, salaryMaxPaise: 2000000 }));
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    await user.click(await screen.findByRole('button', { name: 'Save vacancy' }));
    expect(await screen.findByText('The maximum can’t be lower than the minimum.')).toBeInTheDocument();
    expect(screen.queryByText('Fill this in.')).not.toBeInTheDocument();
    // The "Still needed" summary names the same clear problem, like the job seeker form.
    expect(screen.getByText('Still needed: The maximum can’t be lower than the minimum')).toBeInTheDocument();
  });

  // BUG-CA-01: with another field also missing, the summary must read as a
  // plain comma list — never "…the minimum., Weekly off" (a stray "., ").
  it('the "Still needed" summary has no stray "., " when the salary order error sits beside another missing field', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /trades': [cook], 'GET /businesses/b1/shifts': [morning] });
    signInAs('call_agent');
    sessionStorage.setItem(
      'laboura.draft.vacancy.staff-ca',
      JSON.stringify({ ...form, salaryMinPaise: 2500000, salaryMaxPaise: 2000000, trade: '' }),
    );
    sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
    renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
    await user.click(await screen.findByRole('button', { name: 'Save vacancy' }));
    const summary = await screen.findByText(/^Still needed:/);
    expect(summary.textContent).toBe('Still needed: Trade (from the CEO’s list), The maximum can’t be lower than the minimum');
    expect(summary.textContent).not.toMatch(/\.\s*,/);
  });

  it('books a fixed-time interview as one slot in IST', () => {
    const body = vacancyBody({ ...form, interviewType: 'scheduled', slotStart: '11:00', slotEnd: '13:00' }, 'Cook');
    expect(body).toMatchObject({ interviewType: 'scheduled', interviewSlots: [{ startsAt: '2026-11-12T05:30:00.000Z', endsAt: '2026-11-12T07:30:00.000Z' }] });
    expect(body).not.toHaveProperty('walkInDate');
  });
});
