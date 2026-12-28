import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import JobSeekersList from './LegacyJobSeekers';

/**
 * Owner, 27 Dec 2026 (build 1, "wrong numbers"): a tile for a step that is switched off only shows a number nobody can act on.
 * "ID not checked" belongs to the ID check step; "No-shows 2 of 3" to the automatic hit rule.
 */
const row = {
  id: 'js1', code: 'JS-00001', name: 'Ravi Kumar', phone: '+919845012345', trade: 'Electrician', salaryMinPaise: 1800000, salaryMaxPaise: 2200000, salaryPeriod: 'monthly',
  status: 'active', hits: 0, maxHits: 3, kyc: 'verified', paidAt: null, guaranteeDaysLeft: null, registeredAt: '2026-12-01T06:00:00Z', registeredBy: 'Deepa Nair',
};
const summary = { activeInPool: 1, registeredNotPaid: 0, waitingOnKyc: 14, paidWaitingForId: 2, withinFiveDaysOfRefund: 0, atTwoOfThreeHits: 3, deactivatedThisMonth: 0, banned: 0 };
const routes = (switches: Record<string, boolean>) => ({
  'GET /ceo/job-seekers': { rows: [row], total: 1, page: 1, pageSize: 25, summary, trades: [] },
  'GET /ceo/job-seekers/areas': { areas: [] },
  'POST /app-signups/labels': {},
  'GET /runtime-switches/mine': { outcomeGate: true, inboxScreen: false, floodMode: false, automaticHits: false, idCheck: false, ...switches },
});

describe('Job Seekers list: tiles that follow a switch (27 Dec 2026)', () => {
  it('hides "ID not checked" and "No-shows 2 of 3" while both switches are off, and keeps the rest', async () => {
    signInAs('ceo');
    mockApi(routes({}));
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getAllByText('In pool (paid, free to match)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Registered, not paid').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^[^A-Za-z]*ID not checked/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^[^A-Za-z]*No-shows 2 of 3/ })).toBeNull();
  });

  it('shows each tile, with its number, once its switch is on', async () => {
    signInAs('ceo');
    mockApi(routes({ idCheck: true, automaticHits: true }));
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    const idTile = await screen.findByRole('button', { name: /^[^A-Za-z]*ID not checked/ });
    await waitFor(() => expect(idTile).toHaveTextContent('14'));
    expect(screen.getByRole('button', { name: /^[^A-Za-z]*No-shows 2 of 3/ })).toHaveTextContent('3');
  });
});
