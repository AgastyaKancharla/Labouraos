import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import JobSeekersList from '../JobSeekers/LegacyJobSeekers';
import BusinessesList from '../C-Businesses/LegacyBusinesses';

/**
 * Owner, 21 Dec 2026: "in software job seeker profile and business I want filter with areas what we have registered".
 * The Area filter shows the areas that exist with counts, takes one or several, and the lists ask for them with ?areas=.
 */
const summary = { activeInPool: 0, registeredNotPaid: 0, waitingOnKyc: 0, withinFiveDaysOfRefund: 0, atTwoOfThreeHits: 0, deactivatedThisMonth: 0 };
const bizSummary = { active: 0, signedThisMonth: 0, noDocuments: 0, hiredMoreThanOnce: 0, flags: 0, revisitsDueThisWeek: 0, repeatPercent: 0, withPlacements: 0 };
const areas = { areas: [{ name: 'JP Nagar', count: 42 }, { name: 'HSR Layout', count: 7 }] };

describe('Area filter on the lists', () => {
  it('Job seekers: shows each area with its count, sends the ticked areas and drops them on Clear', async () => {
    signInAs('ceo');
    const api = mockApi({
      'GET /ceo/job-seekers': { rows: [], total: 0, page: 1, pageSize: 25, trades: [], summary },
      'GET /ceo/job-seekers/areas': areas,
      'POST /app-signups/labels': {},
    });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    const button = await screen.findByRole('button', { name: /Area.*All areas/ });
    await userEvent.click(button);
    expect(await screen.findByText('(42)')).toBeInTheDocument();
    expect(screen.getByText('(7)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /JP Nagar/ }));
    await waitFor(() => expect(api.calls('GET /ceo/job-seekers').at(-1)!.query.get('areas')).toBe('JP Nagar'));
    await userEvent.click(screen.getByRole('checkbox', { name: /HSR Layout/ }));
    await waitFor(() => expect(api.calls('GET /ceo/job-seekers').at(-1)!.query.get('areas')).toBe('JP Nagar,HSR Layout'));
    expect(screen.getByRole('button', { name: /JP Nagar \+1 more/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(api.calls('GET /ceo/job-seekers').at(-1)!.query.get('areas')).toBeNull());
  });

  it('Team Lead businesses: the choices come from his own endpoint, for the section he is on', async () => {
    signInAs('team_lead');
    const api = mockApi({
      'GET /team-lead/businesses': { rows: [], total: 0, page: 1, pageSize: 25, byType: [], byArea: [], facets: { agents: [], areas: [], types: [] }, summary: bizSummary },
      'GET /team-lead/businesses/areas': areas,
      'POST /app-signups/labels': {},
    });
    renderScreen(<BusinessesList />, { portal: 'team-lead', path: '/team-lead/businesses' });
    await userEvent.click(await screen.findByRole('button', { name: /Area.*All areas/ }));
    await userEvent.click(await screen.findByRole('checkbox', { name: /HSR Layout/ }));
    await waitFor(() => expect(api.calls('GET /team-lead/businesses').at(-1)!.query.get('areas')).toBe('HSR Layout'));
    expect(api.calls('GET /team-lead/businesses').at(-1)!.query.get('section')).toBe('team');
    expect(api.calls('GET /team-lead/businesses/areas')[0].query.get('section')).toBe('team');
    expect(api.calls('GET /ceo/businesses/areas')).toHaveLength(0);
    const panel = screen.getByRole('group', { name: 'Area' });
    expect(within(panel).getByText('(42)')).toBeInTheDocument();
  });
});
