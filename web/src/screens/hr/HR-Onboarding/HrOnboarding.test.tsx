import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrOnboarding from './index';

const row = (over: Record<string, unknown>) => ({ id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', status: 'pending_invite', joinedOn: '2026-12-01', lastWorkingOn: null, required: 11, done: 4, open: 7, late: 1, lateKeys: ['esi_enrolment'], next: { label: 'ESI enrolment', dueOn: '2026-12-11', late: true }, ...over });

describe('HR-Onboarding', () => {
  it('lists the joiners with open steps and the late ones marked, then switches to the leavers', async () => {
    const api = mockApi({
      'GET /hr/checklists': ({ url }: { url: URL }) =>
        url.searchParams.get('list') === 'exit'
          ? { list: 'exit', total: 1, rows: [row({ id: 'p2', code: 'FA-0003', name: 'Ravi Kumar', role: 'field_agent', status: 'deactivated', lastWorkingOn: '2026-12-15', required: 7, done: 2, open: 5, late: 0, lateKeys: [], next: { label: 'Final pay paid', dueOn: '2026-12-17', late: false } })] }
          : { list: 'onboarding', total: 1, rows: [row({})] },
    });
    signInAs('hr');
    renderScreen(<HrOnboarding />, { portal: 'hr', path: '/hr/onboarding' });
    expect(await screen.findByText('Deepa Nair')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Onboarding and exit steps' })).toBeInTheDocument();
    expect(screen.getByText(/4 of 11 · 1 late/)).toBeInTheDocument();
    expect(screen.getByText(/ESI enrolment \(due 2026-12-11\)/)).toBeInTheDocument();
    expect(screen.queryByText(/salary|₹/i)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Leavers' }));
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('2026-12-15')).toBeInTheDocument();
    await waitFor(() => expect(api.calls('GET /hr/checklists').some((c) => c.query.get('list') === 'exit')).toBe(true));
  });
});
