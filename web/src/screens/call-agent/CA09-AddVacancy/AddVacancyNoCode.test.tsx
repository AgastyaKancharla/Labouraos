import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import AddVacancy from './index';
import { EMPTY_VACANCY, type VacancyForm } from './payload';

/** NO_CODE_PROOF (13 Dec 2026): the owner confirms on the agent's recorded call, with a note. */
const NOW = new Date('2026-11-11T05:30:00Z');
const cook = { id: 't1', name: 'Cook', salaryMinPaise: 1800000, salaryMaxPaise: 3000000, minimumWageLevel: 'unskilled', legalMinimumPaise: 1500000 };
const hotel = { id: 'b1', code: 'BZ-00318', name: 'Sri Sai Hotel', locality: 'HSR Layout', verificationStatus: 'verified', canShowCandidates: true, contactName: 'Shankar', contactRole: 'owner', branches: [] };
const morning = { id: 'sh-1', name: 'Morning', startTime: '07:00', endTime: '15:00', label: 'Morning 07:00–15:00', category: 'day' };
const form: VacancyForm = {
  ...EMPTY_VACANCY,
  business: hotel,
  trade: 'Cook',
  headcount: '2',
  salaryMinPaise: 1800000,
  salaryMaxPaise: 2200000,
  businessShiftId: 'sh-1',
  startsAt: '07:00',
  endsAt: '15:00',
  weeklyOff: 'monday',
  experience: '2',
  startDate: '2026-11-16',
  interviewDate: '2026-11-12',
};
const health = (on: boolean, extra: Record<string, unknown> = {}) => ({ status: 'ok', smsCodes: false, cardPayments: false, noCodeProof: on, ...extra });
const routes = {
  'GET /trades': [cook],
  'GET /businesses/b1/shifts': [morning],
  'POST /vacancies': { id: 'v1', code: 'VC-00071', status: 'awaiting_confirmation' },
};

async function saveVacancy() {
  const user = userEvent.setup();
  signInAs('call_agent');
  sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify(form));
  sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
  renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
  await user.click(await screen.findByRole('button', { name: 'Save vacancy' }));
  await screen.findByText(/Vacancy saved · VC-00071/);
  return user;
}

describe('CA09 vacancy confirmation without a code', () => {
  it('on: shows the call script, needs a note, and saves the recorded-call confirmation', async () => {
    const api = mockApi({ ...routes, 'GET /health': health(true), 'POST /vacancies/v1/confirm': { status: 'open' } });
    const user = await saveVacancy();
    expect(screen.getByRole('heading', { name: 'Confirm on recorded call' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send code to the owner' })).not.toBeInTheDocument();
    expect(screen.getByText(/We have this job for Sri Sai Hotel: 2 Cook, ₹18,000 to ₹22,000 a month/)).toBeInTheDocument();
    // No note: nothing is sent.
    await user.click(screen.getByRole('button', { name: 'Save: they confirmed on the call' }));
    expect(screen.getByText('Write a short note about what they said (at least 5 letters).')).toBeInTheDocument();
    expect(api.calls('POST /vacancies/v1/confirm')).toHaveLength(0);
    // Four letters are too short (the server wants five).
    await user.type(screen.getByLabelText(/Your note about the call/), 'Yes.');
    await user.click(screen.getByRole('button', { name: 'Save: they confirmed on the call' }));
    expect(api.calls('POST /vacancies/v1/confirm')).toHaveLength(0);
    await user.clear(screen.getByLabelText(/Your note about the call/));
    await user.type(screen.getByLabelText(/Your note about the call/), 'Owner said yes, details right');
    await user.click(screen.getByRole('button', { name: 'Save: they confirmed on the call' }));
    await waitFor(() => expect(api.calls('POST /vacancies/v1/confirm')).toHaveLength(1));
    expect(api.calls('POST /vacancies/v1/confirm')[0].body).toEqual({ method: 'recorded_call', note: 'Owner said yes, details right' });
    expect(await screen.findByText(/matching has started/)).toBeInTheDocument();
  });

  it('on: refused without the agent\'s own answered call: the server\'s words are shown, nothing is confirmed', async () => {
    const api = mockApi({
      ...routes,
      'GET /health': health(true),
      'POST /vacancies/v1/confirm': apiError(409, 'Call this business from your Laboura phone first, after the last change.'),
    });
    const user = await saveVacancy();
    await user.type(screen.getByLabelText(/Your note about the call/), 'Owner said yes');
    await user.click(screen.getByRole('button', { name: 'Save: they confirmed on the call' }));
    expect(await screen.findByText('Call this business from your Laboura phone first, after the last change.')).toBeInTheDocument();
    expect(screen.queryByText(/matching has started/)).not.toBeInTheDocument();
    expect(api.calls('POST /vacancies/v1/confirm')).toHaveLength(1);
  });

  it('off: exactly as today, with the code', async () => {
    mockApi({ ...routes, 'GET /health': health(false) });
    await saveVacancy();
    expect(screen.getByRole('button', { name: 'Send code to the owner' })).toBeInTheDocument();
    expect(screen.queryByText('Confirm on recorded call')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save: they confirmed on the call' })).not.toBeInTheDocument();
  });

  it('on, with gates that leave out vacancy: the code stays', async () => {
    mockApi({ ...routes, 'GET /health': health(true, { noCodeGates: ['agent_form'] }) });
    await saveVacancy();
    expect(screen.getByRole('button', { name: 'Send code to the owner' })).toBeInTheDocument();
  });
});
