import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import VacancyDetail from '.';

const detail = (over: Record<string, unknown> = {}) => ({
  id: 'v1', code: 'VC-00020', status: 'open', business: { id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall', locality: 'JP Nagar' },
  trade: 'Cook', role: 'Cook', description: null, headcount: 2, filled: 0, salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly',
  belowLegalMinimum: false, ownerToldMinimumWage: false, shift: 'day', workingHours: null, weeklyOff: null, extras: [], locality: 'JP Nagar',
  confirmedAt: '2026-12-02T06:00:00Z', confirmationMethod: 'owner_otp', confirmedByName: null, capturedBy: null, replacementFor: null, openDays: 1,
  tiles: { matching: 1, shown: 0, interviews: 0, openDays: 1 }, candidates: [], placements: [], history: [],
  ...over,
});

const routes = (over: Record<string, unknown> = {}) => ({
  'GET /login-codes/pending': [],
  'GET /review-flags': [],
  'GET /refunds/due': [],
  'GET /vacancies/v1/shortlist': { total: 0, matches: [] },
  'GET /ceo/vacancies/v1': detail(over),
});

const ceo = { portal: 'ceo' as const, path: '/ceo/vacancies/v1', route: '/ceo/vacancies/:id' };

describe('CEO: change an onboarded vacancy (owner, 28 Dec 2026)', () => {
  it('saves only what changed, says the owner must confirm again and reads the vacancy again', async () => {
    const api = mockApi({ ...routes(), 'PATCH /vacancies/v1': { id: 'v1', ownerMustConfirmAgain: true } });
    signInAs('ceo');
    renderScreen(<VacancyDetail />, ceo);
    await userEvent.click(await screen.findByRole('button', { name: 'Change this vacancy' }));
    const form = screen.getByTestId('vb-edit');
    const upTo = within(form).getByLabelText('Salary up to (₹)');
    await userEvent.clear(upTo);
    await userEvent.type(upTo, '20000');
    await userEvent.type(within(form).getByLabelText('Why it changed'), 'Owner raised the pay');
    const reads = api.calls('GET /ceo/vacancies/v1').length;
    await userEvent.click(within(form).getByRole('button', { name: 'Save change' }));
    await waitFor(() => expect(api.calls('PATCH /vacancies/v1')[0]?.body).toEqual({ salaryMaxPaise: 2000000, reason: 'Owner raised the pay' }));
    expect(await screen.findByTestId('vb-edit-saved')).toHaveTextContent('The owner must confirm the new details again by OTP');
    await waitFor(() => expect(api.calls('GET /ceo/vacancies/v1').length).toBeGreaterThan(reads));
    expect(screen.queryByTestId('vb-edit')).not.toBeInTheDocument();
  });

  it('says "Saved." when the vacancy stays confirmed', async () => {
    mockApi({ ...routes(), 'PATCH /vacancies/v1': { id: 'v1' } });
    signInAs('ceo');
    renderScreen(<VacancyDetail />, ceo);
    await userEvent.click(await screen.findByRole('button', { name: 'Change this vacancy' }));
    const openings = screen.getByLabelText('Openings');
    await userEvent.clear(openings);
    await userEvent.type(openings, '3');
    await userEvent.type(screen.getByLabelText('Why it changed'), 'One more cook');
    await userEvent.click(screen.getByRole('button', { name: 'Save change' }));
    expect(await screen.findByTestId('vb-edit-saved')).toHaveTextContent(/^Saved\.$/);
  });

  it('a closed vacancy has no button', async () => {
    mockApi(routes({ status: 'cancelled' }));
    signInAs('ceo');
    renderScreen(<VacancyDetail />, ceo);
    expect(await screen.findByText(/2 people needed/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change this vacancy' })).not.toBeInTheDocument();
  });

  it('the Manager and Team Lead, who share this page, do not get the button', async () => {
    for (const [role, portal, root] of [['manager', 'manager', '/manager'], ['team_lead', 'team-lead', '/team-lead']] as const) {
      mockApi({ ...routes(), [`GET ${root}/vacancies/v1`]: detail() });
      signInAs(role);
      const { unmount } = renderScreen(<VacancyDetail />, { portal, path: `${root}/vacancies/v1`, route: `${root}/vacancies/:id` });
      expect(await screen.findByText(/2 people needed/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Change this vacancy' })).not.toBeInTheDocument();
      unmount();
    }
  });
});
