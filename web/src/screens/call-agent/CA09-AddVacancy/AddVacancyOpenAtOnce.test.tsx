import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import AddVacancy from './index';
import { EMPTY_VACANCY, needsOwnerConfirmation, type VacancyForm } from './payload';

/**
 * Owner, 21 Dec 2026 ("The business is not verified, but I want to add vacancies… fix this"): with
 * BUSINESS_QUICK_ONBOARDING on the server opens the vacancy at once, so Save goes to the saved vacancy, never to
 * "Owner confirms the vacancy". The yellow "not verified yet" note on the form is unchanged.
 */
const NOW = new Date('2026-12-21T05:30:00Z');
const cook = { id: 't1', name: 'Cook', salaryMinPaise: 1800000, salaryMaxPaise: 3000000, minimumWageLevel: 'unskilled', legalMinimumPaise: 1500000 };
const lead = { id: 'b1', code: 'BZ-00318', name: 'Sri Sai Hotel', locality: 'HSR Layout', verificationStatus: 'lead', canShowCandidates: false, contactName: 'Shankar', contactRole: 'owner', branches: [] };
const morning = { id: 'sh-1', name: 'Morning', startTime: '07:00', endTime: '15:00', label: 'Morning 07:00–15:00', category: 'day' };
const form: VacancyForm = {
  ...EMPTY_VACANCY,
  business: lead,
  trade: 'Cook',
  headcount: '2',
  salaryMinPaise: 1800000,
  salaryMaxPaise: 2200000,
  businessShiftId: 'sh-1',
  startsAt: '07:00',
  endsAt: '15:00',
  weeklyOff: 'monday',
  experience: '2',
  startDate: '2026-12-28',
};

async function save(answer: Record<string, unknown>, business = lead) {
  const user = userEvent.setup();
  const api = mockApi({
    'GET /trades': [cook],
    'GET /businesses/b1/shifts': [morning],
    'GET /health': { status: 'ok', quickOnboarding: true },
    'POST /vacancies': answer,
  });
  signInAs('call_agent');
  sessionStorage.setItem('laboura.draft.vacancy.staff-ca', JSON.stringify({ ...form, business }));
  sessionStorage.setItem('laboura.draft.open.vacancy.staff-ca', 'draft'); // opened by Resume
  renderScreen(<AddVacancy />, { portal: 'call-agent', path: '/call-agent/vacancies/new', now: NOW });
  // The yellow note for an unverified business stays on the form, as before.
  if (!business.canShowCandidates) expect(await screen.findByText(/This business isn’t verified yet. You can still add the vacancy/)).toBeInTheDocument();
  await user.click(await screen.findByRole('button', { name: 'Save vacancy' }));
  await waitFor(() => expect(api.calls('POST /vacancies')).toHaveLength(1));
  return { user, api };
}

describe('Add a vacancy (CA09) — open at once with quick onboarding', () => {
  it('only a vacancy waiting for the owner needs the confirmation step', () => {
    expect(needsOwnerConfirmation({ status: 'awaiting_confirmation' })).toBe(true);
    expect(needsOwnerConfirmation({})).toBe(true);
    expect(needsOwnerConfirmation({ status: 'open' })).toBe(false);
    expect(needsOwnerConfirmation({ status: 'pending_tl_check' })).toBe(false);
  });

  it('an open vacancy on an unverified business goes to the saved vacancy, not "Owner confirms the vacancy"', async () => {
    const { api } = await save({ id: 'v1', code: 'VC-00071', status: 'open', confirmationMethod: 'agent_form', confirmation: null });
    expect(await screen.findByTestId('vacancy-saved')).toBeInTheDocument();
    expect(screen.getByText(/Vacancy saved · VC-00071 · Sri Sai Hotel/)).toBeInTheDocument();
    expect(screen.getByText(/Open now · matching starts once the business is verified/)).toBeInTheDocument();
    expect(screen.queryByText('Owner confirms the vacancy')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send code to the owner' })).not.toBeInTheDocument();
    expect(screen.queryByText(/needs your own answered call/)).not.toBeInTheDocument();
    expect(api.calls('POST /vacancies/v1/confirmation/send-code')).toHaveLength(0);
  });

  it('a verified business: "matching has started"; "Add another vacancy" opens the form again for the same business', async () => {
    const { user } = await save({ id: 'v1', code: 'VC-00072', status: 'open' }, { ...lead, verificationStatus: 'verified', canShowCandidates: true });
    expect(await screen.findByText(/Open now · matching has started/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add another vacancy for this business' }));
    expect(await screen.findByRole('button', { name: 'Save vacancy' })).toBeInTheDocument();
    expect(screen.getByText(/Sri Sai Hotel/)).toBeInTheDocument();
  });

  it('an unusual vacancy says it waits for the Team Lead\'s check', async () => {
    await save({ id: 'v1', code: 'VC-00073', status: 'pending_tl_check' });
    expect(await screen.findByText(/waits for the Team Lead’s check/)).toBeInTheDocument();
    expect(screen.queryByText('Owner confirms the vacancy')).not.toBeInTheDocument();
  });

  it('flag off (the server answers awaiting_confirmation): the owner confirmation step as before', async () => {
    await save({ id: 'v1', code: 'VC-00074', status: 'awaiting_confirmation' });
    expect(await screen.findByText('Owner confirms the vacancy')).toBeInTheDocument();
    expect(screen.queryByTestId('vacancy-saved')).not.toBeInTheDocument();
  });
});
