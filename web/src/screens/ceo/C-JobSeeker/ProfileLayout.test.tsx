import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { personFixture, timelineFixture } from '../../shared/profiles/job-seeker/fixture';
import { JobSeekerProfile as Page } from '../../shared/profiles/job-seeker/JobSeekerProfile';

/**
 * The one-page profile (owner, 28 Dec 2026): the same boxes for every role, with what a role may not see left out. It is
 * mounted in the CEO and call agent consoles; the Manager and Team Lead pages (LegacyJobSeeker.test.tsx) come later.
 */
const PORTALS = { ceo: 'ceo', manager: 'manager', team_lead: 'team-lead' } as const;

function open(role: keyof typeof PORTALS) {
  const hit = { id: 'h1', reason: 'no_pickup', note: 'two calls', manual: true, recordedAt: '2026-12-27T05:00:00Z', recordedByName: 'Asha', reversedAt: null, reversalReason: null, supersededAt: null, canUndo: true };
  mockApi({
    'GET /profiles/job-seekers/js1': personFixture(role, 'js1', 'JS-00011', 'Ravi Kumar', { hits: { count: 1, maxHits: 3, list: [hit] } }),
    'GET /person-timeline/job-seekers/js1': timelineFixture,
    'GET /matches/job-seekers/js1/vacancies': { jobs: [] },
    'GET /legal/acceptances/job_seeker/js1': { status: { documentKey: 'job_seeker_terms', currentVersion: '1.4', acceptedVersion: '1.4', needsReconsent: false }, acceptances: [] },
    'POST /app-signups/labels': {},
  });
  signInAs(role);
  const portal = PORTALS[role];
  return renderScreen(<Page id="js1" />, { portal, path: `/${portal}/job-seekers/js1`, route: `/${portal}/job-seekers/:id` });
}

const menu = async () => userEvent.click(await screen.findByRole('button', { name: 'More actions' }));

describe('One-page profile: what each role sees', () => {
  it('the CEO sees the columns at the top, and the payment amount, UTR and who confirmed it under Payments', async () => {
    open('ceo');
    expect(await screen.findByTestId('profile-columns')).toBeInTheDocument();
    const payments = screen.getByRole('group', { name: 'Payments' });
    expect(within(payments).getByText(/₹99 · PAY-00031/)).toBeInTheDocument();
    expect(within(payments).getByText(/confirmed by .*UTR …9171/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve refund early' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    await menu();
    expect(screen.getByRole('button', { name: 'Export record' })).toBeInTheDocument();
  }, 20_000);

  it('a Manager sees the same boxes with no rupee figure and no refund', async () => {
    open('manager');
    expect(await screen.findByTestId('profile-columns')).toBeInTheDocument();
    expect(screen.getByTestId('money')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve refund/ })).toBeNull();
    await screen.findByText(/Preferred areas: none/);
    expect(document.body.textContent).not.toContain('₹');
  });

  it('a Team Lead has the tracker and no CEO-only buttons (no export, refund or ban)', async () => {
    open('team_lead');
    expect(await screen.findByTestId('money')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    await menu();
    expect(screen.queryByRole('button', { name: 'Export record' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Approve refund/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Ban/ })).toBeNull();
  });

  it('every role that sees the page can delete (CEO, Manager) or ask (Team Lead) from it', async () => {
    for (const [role, label] of [['ceo', 'Delete profile'], ['manager', 'Delete profile'], ['team_lead', 'Ask to delete']] as const) {
      const view = open(role);
      await menu();
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: label === 'Delete profile' ? 'Ask to delete' : 'Delete profile' })).toBeNull();
      view.unmount();
    }
  }, 20_000);
});
