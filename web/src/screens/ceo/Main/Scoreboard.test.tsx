import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { Scoreboard } from './Scoreboard';

const NOW = new Date('2026-12-21T13:00:00Z'); // 21 Dec, 18:30 IST

const body = (date: string, over: Record<string, unknown> = {}) => ({
  date,
  leads: 12,
  newLeads: 9,
  closed: 3,
  closedDefinition: 'job_seeker_paid_499',
  couldNotClose: 9,
  couldNotCloseReasons: [{ code: 'fee_too_high', label: 'Fee too high', count: 4 }],
  couldNotCloseNoReason: 5,
  businessesOnboarded: 2,
  businessesStaffed: 1,
  revenueTodayPaise: 149700,
  ...over,
});

describe('CEO scoreboard card', () => {
  it('shows the six figures and the reasons, asking for today in IST', async () => {
    const api = mockApi({ 'GET /ceo/scoreboard': body('2026-12-21') });
    signInAs('ceo');
    renderScreen(<Scoreboard />, { now: NOW });
    const leads = await screen.findByTestId('sb-leads');
    expect(within(leads).getByText('12')).toBeInTheDocument();
    expect(within(leads).getByText(/9 new/)).toBeInTheDocument();
    expect(within(screen.getByTestId('sb-closed')).getByText('3')).toBeInTheDocument();
    expect(within(screen.getByTestId('sb-not-closed')).getByText('9')).toBeInTheDocument();
    expect(within(screen.getByTestId('sb-onboarded')).getByText('2')).toBeInTheDocument();
    expect(within(screen.getByTestId('sb-staffed')).getByText('1')).toBeInTheDocument();
    expect(within(screen.getByTestId('sb-revenue')).getByText('₹1,497')).toBeInTheDocument();
    expect(screen.getByTestId('sb-reasons')).toHaveTextContent('Fee too high 4');
    expect(screen.getByTestId('sb-reasons')).toHaveTextContent('No reason recorded 5');
    expect(api.calls('GET /ceo/scoreboard')[0].query.get('date')).toBe('2026-12-21');
  });

  it('Yesterday and the arrows ask for the other day; next is off on today', async () => {
    const api = mockApi({ 'GET /ceo/scoreboard': ({ url }: { url: URL }) => body(url.searchParams.get('date') ?? '') });
    signInAs('ceo');
    renderScreen(<Scoreboard />, { now: NOW });
    await screen.findByTestId('sb-leads');
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Scoreboard: yesterday' }));
    await screen.findByText(/Scoreboard · Yesterday/);
    expect(api.calls('GET /ceo/scoreboard').map((c) => c.query.get('date'))).toContain('2026-12-20');
    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    await screen.findByText(/Scoreboard · 19 Dec/);
    expect(api.calls('GET /ceo/scoreboard').map((c) => c.query.get('date'))).toContain('2026-12-19');
    await userEvent.click(screen.getByRole('button', { name: 'Scoreboard: today' }));
    await screen.findByText(/Scoreboard · Today/);
  });
});
