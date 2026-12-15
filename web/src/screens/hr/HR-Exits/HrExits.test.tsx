import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrExits from './index';

const exit = (over: Record<string, unknown> = {}) => ({
  id: 'x1',
  staff: { id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', status: 'active' },
  reasonCategory: 'resignation',
  resignedOn: '2026-12-01',
  noticeDays: 30,
  lastWorkingDay: '2026-12-15',
  noticeOutcome: 'served',
  status: 'in_progress',
  interview: null,
  rehireMark: null,
  settledOn: null,
  closedOn: null,
  settlement: { status: 'prepared', dueOn: '2026-12-17', late: false },
  lettersDueOn: '2026-12-25',
  checklist: { required: 7, done: 2, late: 0 },
  checklistPath: '/hr/people/p1/checklist/exit',
  ...over,
});

describe('HR-Exits', () => {
  it('lists exits with the settlement as a status and a due date, never an amount', async () => {
    mockApi({
      'GET /hr/exits': { total: 1, rows: [exit()] },
      'GET /hr/people': { total: 0, rows: [] },
    });
    signInAs('hr');
    renderScreen(<HrExits />, { portal: 'hr', path: '/hr/exits' });
    expect(await screen.findByText('Deepa Nair')).toBeInTheDocument();
    expect(screen.getByText(/Prepared · due 2026-12-17/)).toBeInTheDocument();
    expect(screen.getByText('2 of 7')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/₹|paise/i);
  });

  it('starts "Who is leaving" empty, offers new joiners too, and keeps Start off until a person is picked', async () => {
    const person = (id: string, name: string, status: string) => ({ id, code: `CA-${id}`, name, role: 'call_agent', status, isIntern: false, joinedOn: null, joiningFile: { required: 1, done: 1 } });
    const api = mockApi({
      'GET /hr/exits': { total: 0, rows: [] },
      'GET /hr/people': { total: 3, rows: [person('1', 'Asha Working', 'active'), person('2', 'Zed Joiner', 'pending_invite'), person('3', 'Old Left', 'deactivated')] },
      'POST /hr/exits': { id: 'x9' },
    });
    signInAs('hr');
    renderScreen(<HrExits />, { portal: 'hr', path: '/hr/exits' });
    await userEvent.click(await screen.findByRole('button', { name: 'Start an exit' }));
    const dialog = await screen.findByRole('dialog');
    const who = within(dialog).getByLabelText(/Who is leaving/) as HTMLSelectElement;
    expect(who.value).toBe('');
    expect(within(who).getByRole('option', { name: 'Choose…' })).toBeInTheDocument();
    expect(within(who).getByRole('option', { name: /Zed Joiner.*Not signed in yet/ })).toBeInTheDocument();
    expect(within(who).queryByRole('option', { name: /Old Left/ })).toBeNull();
    const start = within(dialog).getByRole('button', { name: 'Start the exit' });
    // Everything else filled in: still off while nobody is chosen.
    await userEvent.selectOptions(within(dialog).getByLabelText(/Why/), 'resignation');
    await userEvent.type(within(dialog).getByLabelText(/Last working day/), '2026-12-20');
    expect(start).toBeDisabled();
    await userEvent.selectOptions(who, '2');
    expect(start).toBeEnabled();
    expect(api.calls('POST /hr/exits')).toHaveLength(0);
  });

  it('opens one exit: the interview and the rehire mark are saved, and closing waits for the final pay', async () => {
    const api = mockApi({
      'GET /hr/exits': { total: 1, rows: [exit()] },
      'GET /hr/people': { total: 0, rows: [] },
      'GET /hr/exits/x1': { ...exit(), interviewQuestions: [{ key: 'manager_support', label: 'My boss supported me' }, { key: 'workload', label: 'My workload and targets were fair' }] },
      'PUT /hr/exits/x1': ({ body }: { body: unknown }) => ({ ...exit(), ...(body as object) }),
    });
    signInAs('hr');
    renderScreen(<HrExits />, { portal: 'hr', path: '/hr/exits' });
    await userEvent.click(await screen.findByRole('button', { name: 'Open the exit of Deepa Nair' }));
    expect(await screen.findByText('My boss supported me')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close the exit' })).toBeDisabled();
    expect(screen.getByText(/To close: the final pay must be paid and the rehire mark set/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('My boss supported me'), '4');
    await userEvent.selectOptions(screen.getByLabelText('Rehire mark'), 'review');
    await userEvent.click(screen.getByRole('button', { name: 'Save interview and rehire mark' }));
    await within(document.body).findByText('Saved');
    const put = api.calls('PUT /hr/exits/x1')[0];
    expect(put.body).toEqual({ interview: { answers: { manager_support: 4 }, comment: null }, rehireMark: 'review' });
  });

  it('a paid settlement with a rehire mark can be closed', async () => {
    mockApi({
      'GET /hr/exits': { total: 1, rows: [exit({ settlement: { status: 'paid', dueOn: '2026-12-17', late: false }, rehireMark: 'eligible', status: 'settled' })] },
      'GET /hr/people': { total: 0, rows: [] },
      'GET /hr/exits/x1': { ...exit({ settlement: { status: 'paid', dueOn: '2026-12-17', late: false }, rehireMark: 'eligible', status: 'settled' }), interviewQuestions: [] },
    });
    signInAs('hr');
    renderScreen(<HrExits />, { portal: 'hr', path: '/hr/exits' });
    await userEvent.click(await screen.findByRole('button', { name: 'Open the exit of Deepa Nair' }));
    expect(await screen.findByRole('button', { name: 'Close the exit' })).toBeEnabled();
  });
});
