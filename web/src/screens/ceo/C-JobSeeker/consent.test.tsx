import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { JobSeekerProfile } from '../../shared/profiles/job-seeker/api';
import { personFixture, timelineFixture } from '../../shared/profiles/job-seeker/fixture';
import { JobSeekerProfile as Page } from '../../shared/profiles/job-seeker/JobSeekerProfile';

/**
 * 17 Nov, item 2: each consent item shows once — "X of Y" with each item Given (time) or Not given.
 * Since 28 Dec 2026 this sits in the one-page profile's "Consent and terms" column.
 */
const NOW = new Date('2026-12-28T06:30:00Z');

function open(role: 'ceo' | 'team_lead', over: (base: JobSeekerProfile) => Partial<JobSeekerProfile> = () => ({}), routes: Record<string, unknown> = {}) {
  const base = personFixture(role, 'js3', 'JS-00301', 'Kavya R');
  const profile = { ...base, ...over(base) };
  const api = mockApi({
    'GET /profiles/job-seekers/js3': profile,
    'GET /person-timeline/job-seekers/js3': timelineFixture,
    'GET /matches/job-seekers/js3/vacancies': { jobs: [] },
    'GET /legal/acceptances/job_seeker/js3': { status: { documentKey: 'job_seeker_terms', currentVersion: '1.4', acceptedVersion: '1.4', needsReconsent: false }, acceptances: [] },
    'GET /areas': { areas: [] },
    'GET /trades': [],
    ...routes,
  });
  signInAs(role);
  const portal = role === 'ceo' ? 'ceo' : 'team-lead';
  renderScreen(<Page id="js3" />, { portal, path: `/${portal}/job-seekers/js3`, route: `/${portal}/job-seekers/:id`, now: NOW });
  return api;
}

describe('One-page profile: consent and registration (17 Nov)', () => {
  it('"4 of 5", each item once with Given (time) or Not given, and the signed copy', async () => {
    const items = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates'].map((purpose) => ({
      purpose,
      given: purpose !== 'call_recording',
      at: purpose !== 'call_recording' ? '2026-12-10T05:12:00Z' : null,
    }));
    open('ceo', (p) => ({ consent: { ...p.consent, items, given: 4, of: 5 } }));
    const list = await screen.findByRole('list', { name: 'Consent items' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent(/Job matching · Given 10 Dec/);
    expect(rows[2]).toHaveTextContent('Call recording · Not given');
    expect(within(screen.getByRole('group', { name: 'Consent and terms' })).getByText('4 of 5')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'View signed copy' }));
    expect(screen.getByRole('button', { name: 'Open the exact text he saw' })).toBeInTheDocument();
  }, 20_000);

  it('rev 211: paid, waiting for ID — the CEO can record "Refund requested (ID not verified)"', async () => {
    const api = open(
      'ceo',
      (p) => ({ header: { ...p.header, status: 'paid_waiting_id', statusLabel: 'Paid, waiting for ID', activeSince: null, promise: null } }),
      { 'POST /job-seekers/js3/refund': { id: 'r1', status: 'approved' } },
    );
    expect((await screen.findAllByText('Paid, waiting for ID')).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(screen.getByRole('button', { name: 'Refund requested (ID not verified)' }));
    const d = await screen.findByRole('dialog');
    await userEvent.click(within(d).getByRole('button', { name: 'Refund requested by the job seeker (ID not verified)' }));
    await waitFor(() => expect(api.calls('POST /job-seekers/js3/refund')[0]?.body).toEqual({ idNotVerified: true }));
  }, 20_000);

  // 3 Dec 2026 (test round): a paid record must be correctable. Since 28 Dec the name is a box in Edit details and saves at once.
  it('a Team Lead can correct the name of a paid job seeker in Edit details', async () => {
    const api = open('team_lead', () => ({}), { 'PATCH /profiles/job-seekers/js3/details': personFixture('team_lead', 'js3', 'JS-00301', 'Kavya Ramesh') });
    await userEvent.click(await screen.findByRole('button', { name: '✎ Edit details' }));
    const form = screen.getByRole('form', { name: 'Edit details' });
    const name = within(form).getByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Kavya  Ramesh');
    await userEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.calls('PATCH /profiles/job-seekers/js3/details')[0]!.body).toMatchObject({ name: expect.stringMatching(/^Kavya\s+Ramesh$/) }));
  }, 20_000);
});
