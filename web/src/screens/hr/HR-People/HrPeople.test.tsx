import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrPeople from './index';

const rows = [
  { id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', status: 'active', isIntern: false, joinedOn: '2026-08-01', joiningFile: { required: 14, done: 14 } },
  { id: 'p2', code: 'FA-0003', name: 'Kiran Kumar', role: 'field_agent', status: 'pending_invite', isIntern: false, joinedOn: null, joiningFile: { required: 16, done: 3 } },
];

describe('HR-People', () => {
  it('lists people with the joining-file count and no salary or phone', async () => {
    const api = mockApi({ 'GET /hr/people': { total: 2, rows } });
    signInAs('hr');
    renderScreen(<HrPeople />, { portal: 'hr', path: '/hr/people' });
    await screen.findByRole('link', { name: 'Deepa Nair' });
    const table = screen.getByRole('table', { name: 'People' });
    expect(within(table).getByText('14 of 14')).toBeInTheDocument();
    expect(within(table).getByText('3 of 16')).toBeInTheDocument();
    expect(within(table).getByText('Not signed in yet')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Deepa Nair' })).toHaveAttribute('href', '/hr/people/p1');
    expect(screen.queryByText(/₹|salary|phone/i)).toBeNull();
    expect(api.calls('GET /hr/people')).toHaveLength(1);
  });

  it('opens the person when HR taps anywhere on the row, not only the name', async () => {
    mockApi({ 'GET /hr/people': { total: 2, rows } });
    signInAs('hr');
    renderScreen(<HrPeople />, { portal: 'hr', path: '/hr/people' });
    await screen.findByRole('link', { name: 'Kiran Kumar' });
    await userEvent.click(within(screen.getByRole('table', { name: 'People' })).getByText('3 of 16'));
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('sends the name and role filters to the server', async () => {
    const api = mockApi({ 'GET /hr/people': { total: 0, rows: [] } });
    signInAs('hr');
    renderScreen(<HrPeople />, { portal: 'hr', path: '/hr/people' });
    await userEvent.type(await screen.findByLabelText('Name or code'), 'Deepa');
    await userEvent.selectOptions(screen.getByLabelText('Role'), 'call_agent');
    await screen.findByText('No one matches');
    const last = api.calls('GET /hr/people').at(-1);
    expect(last?.query.get('q')).toBe('Deepa');
    expect(last?.query.get('role')).toBe('call_agent');
  });
});
