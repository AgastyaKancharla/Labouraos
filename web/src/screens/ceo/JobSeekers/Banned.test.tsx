import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import JobSeekersList from './LegacyJobSeekers';

/**
 * Owner, 23 Dec 2026: banned people are in no list; the "Banned (N)" chip on the Job Seekers list shows only them.
 * The CEO (only) can "Remove profile completely", after a confirm dialog with a reason.
 */
const base = {
  id: 'js1', code: 'JS-00001', name: 'Ravi Kumar', phone: '+919845012345', trade: 'Electrician', salaryMinPaise: 1800000, salaryMaxPaise: 2200000, salaryPeriod: 'monthly',
  status: 'active', hits: 0, maxHits: 3, kyc: 'verified', paidAt: null, guaranteeDaysLeft: null, registeredAt: '2026-12-01T06:00:00Z', registeredBy: 'Deepa Nair',
};
const summary = { activeInPool: 1, registeredNotPaid: 0, waitingOnKyc: 0, withinFiveDaysOfRefund: 0, atTwoOfThreeHits: 0, deactivatedThisMonth: 0, banned: 2 };
const bannedRows = [
  { ...base, id: 'b1', code: 'JS-00007', name: 'Sunil Rao', phone: '+919845099999', status: 'banned', ban: { category: 'fraud', bannedAt: '2026-12-10T06:00:00Z', profileRemoved: false } },
  { ...base, id: 'b2', code: 'JS-00008', name: 'Anonymised', phone: '+9100000008', status: 'banned', ban: { category: 'forged_id', bannedAt: '2026-12-11T06:00:00Z', profileRemoved: true } },
];
const listFor = (prefix: string) => ({
  [`GET ${prefix}/job-seekers`]: ({ url }: { url: URL }) =>
    url.searchParams.get('status') === 'banned'
      ? { rows: bannedRows, total: 2, page: 1, pageSize: 25, summary, trades: [] }
      : { rows: [base], total: 1, page: 1, pageSize: 25, summary, trades: [] },
  [`GET ${prefix}/job-seekers/areas`]: { areas: [] },
  'POST /app-signups/labels': {},
});

describe('Job Seekers list: the Banned chip', () => {
  it('shows Banned (N), and the default list has no banned person', async () => {
    signInAs('ceo');
    const api = mockApi(listFor('/ceo'));
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Banned (2)' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText('Sunil Rao')).toBeNull();
    expect(api.calls('GET /ceo/job-seekers')[0].query.get('status')).toBeNull();
  });

  it('the chip shows only banned people: code, trade, ban category and date, no ordinary tiles', async () => {
    signInAs('ceo');
    const api = mockApi(listFor('/ceo'));
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    await userEvent.click(await screen.findByRole('button', { name: 'Banned (2)' }));
    expect(await screen.findByText('JS-00007')).toBeInTheDocument();
    await waitFor(() => expect(api.calls('GET /ceo/job-seekers').at(-1)!.query.get('status')).toBe('banned'));
    expect(screen.getByRole('button', { name: 'Banned (2)' })).toHaveAttribute('aria-pressed', 'true');
    const table = screen.getByRole('table');
    const live = within(table).getByText('JS-00007').closest('tr')!;
    expect(within(live).getByText('Electrician')).toBeInTheDocument();
    expect(within(live).getByText('Fraud')).toBeInTheDocument();
    expect(within(table).getByText('Forged ID')).toBeInTheDocument();
    expect(within(live).getByText('Sunil Rao')).toBeInTheDocument();
    // A removed profile shows no name and no number.
    const gone = within(table).getByText('JS-00008').closest('tr')!;
    expect(within(gone).getByText('Profile removed')).toBeInTheDocument();
    expect(within(gone).queryByText('Anonymised')).toBeNull();
    expect(within(gone).queryByRole('button', { name: /Remove profile completely/ })).toBeNull();
    expect(screen.queryByText('Active in pool')).toBeNull();
    // Click again: back to everyone.
    await userEvent.click(screen.getByRole('button', { name: 'Banned (2)' }));
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
  });

  it('the Manager sees the chip but not the Remove button; the Team Lead sees no chip', async () => {
    signInAs('manager');
    mockApi(listFor('/manager'));
    const { unmount } = renderScreen(<JobSeekersList />, { portal: 'manager', path: '/manager/job-seekers' });
    await userEvent.click(await screen.findByRole('button', { name: 'Banned (2)' }));
    expect(await screen.findByText('JS-00007')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove profile completely/ })).toBeNull();
    unmount();

    signInAs('team_lead');
    mockApi(listFor('/team-lead'));
    renderScreen(<JobSeekersList />, { portal: 'team-lead', path: '/team-lead/job-seekers' });
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Banned/ })).toBeNull();
  });
});

describe('Remove profile completely (CEO only)', () => {
  const open = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Banned (2)' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove profile completely, JS-00007' }));
  };

  it('asks first in plain words, needs a reason, then removes and says so', async () => {
    signInAs('ceo');
    const api = mockApi({
      ...listFor('/ceo'),
      'POST /permanent-bans/job_seeker/b1/remove-profile': { removed: true, alreadyRemoved: false, code: 'JS-00007', message: 'removed' },
    });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    await open();
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('This wipes the name, number and ID of JS-00007 for good. Payments and receipts stay. They still cannot register again. This cannot be undone.'),
    ).toBeInTheDocument();
    const go = within(dialog).getByRole('button', { name: 'Remove for good' });
    expect(go).toBeDisabled();
    expect(api.calls('POST /permanent-bans/job_seeker/b1/remove-profile')).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText(/Why are you removing it/), 'Asked by the family');
    expect(go).toBeEnabled();
    await userEvent.click(go);
    await waitFor(() => expect(api.calls('POST /permanent-bans/job_seeker/b1/remove-profile')).toHaveLength(1));
    expect(api.calls('POST /permanent-bans/job_seeker/b1/remove-profile')[0].body).toEqual({ confirm: true, reason: 'Asked by the family' });
    expect(await screen.findByText(/JS-00007: profile removed\. Payments and receipts stay\./)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('Cancel sends nothing; "already removed" and errors are said plainly', async () => {
    signInAs('ceo');
    const api = mockApi({
      ...listFor('/ceo'),
      'POST /permanent-bans/job_seeker/b1/remove-profile': { removed: false, alreadyRemoved: true, code: 'JS-00007', message: 'already' },
    });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    await open();
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.calls('POST /permanent-bans/job_seeker/b1/remove-profile')).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Remove profile completely, JS-00007' }));
    await userEvent.type(within(await screen.findByRole('dialog')).getByLabelText(/Why are you removing it/), 'Second try');
    await userEvent.click(screen.getByRole('button', { name: 'Remove for good' }));
    expect(await screen.findByText('JS-00007: this profile was already removed.')).toBeInTheDocument();
  });

  it('shows the server’s refusal', async () => {
    signInAs('ceo');
    mockApi({
      ...listFor('/ceo'),
      'POST /permanent-bans/job_seeker/b1/remove-profile': apiError(409, 'Only a permanently banned profile can be removed this way'),
    });
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    await open();
    await userEvent.type(within(await screen.findByRole('dialog')).getByLabelText(/Why are you removing it/), 'Wrong person');
    await userEvent.click(screen.getByRole('button', { name: 'Remove for good' }));
    expect(await screen.findByText('Only a permanently banned profile can be removed this way')).toBeInTheDocument();
  });
});

describe('Job Seekers list: Delete profile menu (26 Dec 2026)', () => {
  it('the CEO has a More menu on a row with Delete profile; banned rows are untouched', async () => {
    signInAs('ceo');
    mockApi(listFor('/ceo'));
    renderScreen(<JobSeekersList />, { portal: 'ceo', path: '/ceo/job-seekers' });
    await screen.findByText('Ravi Kumar');
    const menu = screen.getByTestId('delete-menu-JS-00001');
    await userEvent.click(within(menu).getByRole('button', { name: /More/ }));
    expect(within(menu).getByRole('menuitem', { name: 'Delete profile' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Banned (2)' }));
    await screen.findByText('JS-00007');
    expect(screen.queryByTestId('delete-menu-JS-00007')).toBeNull();
  });
});
