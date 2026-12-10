import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TEST_STAFF, mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrGrievances from './index';

const hr = TEST_STAFF.hr;
const raiser = { id: 'a1', code: 'CA-0042', name: 'Deepa Nair', role: 'call_agent' };
const row = {
  id: 'g1',
  raisedBy: raiser,
  about: { id: 'a2', code: 'CA-0043', name: 'Kiran Kumar', role: 'call_agent' },
  category: 'colleague_conduct',
  categoryLabel: 'A colleague',
  summary: 'Keeps taking my follow-ups',
  owner: { id: hr.id, code: hr.code, name: hr.name, role: 'hr' },
  dueAt: '2027-01-12T04:00:00.000Z',
  overdue: false,
  status: 'open',
  outcome: null,
  outcomeNote: null,
  closedAt: null,
  createdAt: '2026-12-28T04:00:00.000Z',
};
const categories = [{ key: 'colleague_conduct', label: 'A colleague' }, { key: 'workload', label: 'Workload or targets' }];
const outcomes = ['resolved', 'upheld', 'not_upheld', 'withdrawn'];
const people = { total: 2, rows: [
  { id: 'a1', code: 'CA-0042', name: 'Deepa Nair', role: 'call_agent', status: 'active', isIntern: false, joinedOn: null, joiningFile: { required: 1, done: 1 } },
  { id: 'a2', code: 'CA-0043', name: 'Kiran Kumar', role: 'call_agent', status: 'active', isIntern: false, joinedOn: null, joiningFile: { required: 1, done: 1 } },
] };

describe('HR-Grievances', () => {
  it('lists complaints with their owner, status and due date', async () => {
    mockApi({ 'GET /hr/grievances': { total: 1, rows: [row, { ...row, id: 'g2', overdue: true, status: 'in_progress' }], categories, outcomes } });
    signInAs('hr');
    renderScreen(<HrGrievances />, { portal: 'hr', path: '/hr/grievances' });
    const table = await screen.findByRole('table', { name: 'Grievances' });
    expect(await within(table).findAllByText('Meera Joshi')).toHaveLength(2);
    expect(within(table).getByText('Open')).toBeInTheDocument();
    expect(within(table).getByText(/Being handled · late/)).toBeInTheDocument();
    expect(screen.queryByText(/₹|salary|phone/i)).toBeNull();
  });

  it('records a complaint without choosing an owner: the server routes it', async () => {
    const api = mockApi({ 'GET /hr/grievances': { total: 0, rows: [], categories, outcomes }, 'GET /hr/people': people, 'POST /hr/grievances': { id: 'g9', routed: true } });
    signInAs('hr');
    renderScreen(<HrGrievances />, { portal: 'hr', path: '/hr/grievances' });
    await userEvent.click(await screen.findByRole('button', { name: 'Record a complaint' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText(/owner/i)).toBeNull();
    await userEvent.selectOptions(await within(dialog).findByLabelText('Raised by'), 'a1');
    await userEvent.selectOptions(within(dialog).getByLabelText(/About \(if a person\)/), 'a2');
    await userEvent.selectOptions(within(dialog).getByLabelText('Kind of complaint'), 'colleague_conduct');
    await userEvent.type(within(dialog).getByLabelText('What happened'), 'Keeps taking my follow-ups');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record it' }));
    await screen.findByText('Recorded and passed to the right person');
    expect(api.calls('POST /hr/grievances')[0].body).toEqual({ raisedByStaffId: 'a1', aboutStaffId: 'a2', category: 'colleague_conduct', summary: 'Keeps taking my follow-ups' });
  });

  it('lets the owner start and close it with an outcome from the list', async () => {
    const api = mockApi({
      'GET /hr/grievances': { total: 1, rows: [row], categories, outcomes },
      'POST /hr/grievances/g1/start': { ...row, status: 'in_progress' },
      'POST /hr/grievances/g1/close': { ...row, status: 'closed', outcome: 'resolved' },
    });
    signInAs('hr');
    renderScreen(<HrGrievances />, { portal: 'hr', path: '/hr/grievances' });
    await userEvent.click(await screen.findByRole('button', { name: 'Deepa Nair' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Start work' }));
    await screen.findByText('Saved');
    await userEvent.click(screen.getByRole('button', { name: 'Close with an outcome' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText('Outcome'), 'resolved');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close it' }));
    await waitFor(() => expect(api.calls('POST /hr/grievances/g1/close')).toHaveLength(1));
    expect(api.calls('POST /hr/grievances/g1/close')[0].body).toEqual({ outcome: 'resolved' });
  });

  it('offers no work buttons to someone who does not own the complaint', async () => {
    mockApi({ 'GET /hr/grievances': { total: 1, rows: [{ ...row, owner: { id: 'someone-else', code: 'HR-0002', name: 'Anil Rao', role: 'hr' } }], categories, outcomes } });
    signInAs('hr');
    renderScreen(<HrGrievances />, { portal: 'hr', path: '/hr/grievances' });
    await userEvent.click(await screen.findByRole('button', { name: 'Deepa Nair' }));
    expect(await screen.findByText(/Only the owner \(Anil Rao\) works on this complaint/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start work' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close with an outcome' })).toBeNull();
  });
});
