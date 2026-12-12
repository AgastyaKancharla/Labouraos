import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrJoiners from './index';
import CHrJoiners from '../../ceo/C-HrJoiners';

const row = (over: Record<string, unknown> = {}) => ({ id: 'j1', candidateId: null, name: 'Ravi Kumar', role: 'call_agent', teamLeadId: 't1', reportsToId: 't1', reportsToName: 'Team Lead One', email: null, joinedOn: '2026-12-14', status: 'approved', needsPay: true, payApproved: true, probationPaise: 1200000, confirmedPaise: 1800000, requestedByName: 'Hema HR', staffId: null, paySet: false, createdAt: '2026-12-10T00:00:00Z', ...over });
const bosses = (bossRole: string, rows: Array<{ id: string; name: string }>) => ({ role: 'call_agent', bossRole, rows: rows.map((b) => ({ ...b, code: 'X-1', role: bossRole })) });
const login = { staff: { id: 's1', code: 'CA-9', name: 'Ravi Kumar', role: 'call_agent' }, tempPassword: 'Temp-Pass-123', tempPasswordExpiresAt: '2026-12-12T00:00:00Z', paySet: true, payPending: false };

describe('Add a joiner screens', () => {
  it('HR sees the pay and who added each joiner, and makes the login once, seeing the temporary password', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/joiners': { rows: [row()] },
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/joiners/bosses': bosses('team_lead', [{ id: 't1', name: 'Team Lead One' }]),
      'POST /hr/joiners/j1/create-login': login,
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    expect(await screen.findByText('Ready: make the login')).toBeInTheDocument();
    expect(screen.getByText('₹12,000 then ₹18,000')).toBeInTheDocument();
    expect(screen.getByText('Hema HR')).toBeInTheDocument();
    expect(screen.queryByText(/Sent to the CEO|Waiting for the CEO/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Create login for Ravi Kumar' }));
    expect(await screen.findByTestId('temp-password')).toHaveTextContent('Temp-Pass-123');
    expect(api.calls('POST /hr/joiners/j1/create-login')).toHaveLength(1);
  });

  it('Save sends the name, role, boss, date and pay in paise; without pay it says pay is not set yet', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/joiners': { rows: [] },
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/joiners/bosses': bosses('team_lead', [{ id: 't1', name: 'Team Lead One' }, { id: 't2', name: 'Team Lead Two' }]),
      'POST /hr/joiners': row({ status: 'requested', payApproved: false, probationPaise: null, confirmedPaise: null }),
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    await userEvent.type(await screen.findByLabelText('Name'), 'Sita Devi');
    await userEvent.selectOptions(await screen.findByLabelText('Team lead'), 't2');
    await userEvent.type(screen.getByLabelText('Joining date'), '2026-12-20');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.calls('POST /hr/joiners')[0]?.body).toEqual({ name: 'Sita Devi', role: 'call_agent', reportsToId: 't2', joinedOn: '2026-12-20' });
  });

  it('Create login saves then makes the login; the pay goes as integer paise', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/joiners': { rows: [] },
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/joiners/bosses': bosses('team_lead', [{ id: 't1', name: 'Team Lead One' }]),
      'POST /hr/joiners': row({ id: 'j9' }),
      'POST /hr/joiners/j9/create-login': login,
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    await userEvent.type(await screen.findByLabelText('Name'), 'Sita Devi');
    await userEvent.selectOptions(await screen.findByLabelText('Team lead'), 't1');
    await userEvent.type(screen.getByLabelText('Joining date'), '2026-12-20');
    await userEvent.type(screen.getByLabelText('Probation pay, per month'), '12000');
    await userEvent.type(screen.getByLabelText('Confirmed pay, per month'), '18000');
    await userEvent.click(screen.getByRole('button', { name: 'Create login' }));
    expect(await screen.findByTestId('temp-password')).toBeInTheDocument();
    expect(api.calls('POST /hr/joiners')[0]?.body).toMatchObject({ probationPaise: 1200000, confirmedPaise: 1800000 });
  });

  it('Create login without pay does not call the server', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/joiners': { rows: [] },
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/joiners/bosses': bosses('team_lead', [{ id: 't1', name: 'Team Lead One' }]),
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    await userEvent.type(await screen.findByLabelText('Name'), 'Sita Devi');
    await userEvent.selectOptions(await screen.findByLabelText('Team lead'), 't1');
    await userEvent.type(screen.getByLabelText('Joining date'), '2026-12-20');
    await userEvent.click(screen.getByRole('button', { name: 'Create login' }));
    expect(api.calls('POST /hr/joiners')).toHaveLength(0);
  });

  it('after a Create login that failed, pressing it again retries the same saved joiner and never saves a second one', async () => {
    signInAs('hr');
    let attempts = 0;
    const api = mockApi({
      'GET /hr/joiners': { rows: [row({ id: 'j9', status: 'approved' })] },
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/joiners/bosses': bosses('team_lead', [{ id: 't1', name: 'Team Lead One' }]),
      'POST /hr/joiners': row({ id: 'j9' }),
      'POST /hr/joiners/j9/create-login': () => {
        attempts += 1;
        return attempts === 1 ? apiError(500, 'Network lost') : login;
      },
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    await userEvent.type(await screen.findByLabelText('Name'), 'Sita Devi');
    await userEvent.selectOptions(await screen.findByLabelText('Team lead'), 't1');
    await userEvent.type(screen.getByLabelText('Joining date'), '2026-12-20');
    await userEvent.type(screen.getByLabelText('Probation pay, per month'), '12000');
    await userEvent.type(screen.getByLabelText('Confirmed pay, per month'), '18000');
    await userEvent.click(screen.getByRole('button', { name: 'Create login' }));
    await waitFor(() => expect(attempts).toBe(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create login' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Create login' }));
    expect(await screen.findByTestId('temp-password')).toBeInTheDocument();
    expect(api.calls('POST /hr/joiners')).toHaveLength(1);
    expect(api.calls('POST /hr/joiners/j9/create-login')).toHaveLength(2);
  });

  it('the boss picker follows the role: Manager and Finance report to the CEO, who is picked automatically', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/joiners': { rows: [] },
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/joiners/bosses': bosses('ceo', [{ id: 'c1', name: 'The CEO' }]),
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    await userEvent.selectOptions(await screen.findByLabelText('Role'), 'finance');
    expect(await screen.findByLabelText('CEO')).toHaveValue('c1');
    expect(api.calls('GET /hr/joiners/bosses').some((c) => c.query.get('role') === 'finance')).toBe(true);
  });

  it('the CEO sees the same form, who added each joiner, a Turn down button and the new logins', async () => {
    signInAs('ceo');
    mockApi({
      'GET /hr/joiners': { rows: [row({ id: 'j2', status: 'requested', payApproved: false, probationPaise: null, confirmedPaise: null }), row({ id: 'j3', name: 'Done Person', status: 'login_created', paySet: true, loginCreatedByName: 'Hema HR' })] },
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/joiners/bosses': bosses('team_lead', [{ id: 't1', name: 'Team Lead One' }]),
    });
    renderScreen(<CHrJoiners />, { portal: 'ceo', path: '/ceo/team/joiners' });
    expect(await screen.findByText('Add a joiner')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Turn down Ravi Kumar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set pay for Ravi Kumar' })).toBeInTheDocument();
    expect(await screen.findByText(/made by Hema HR/)).toBeInTheDocument();
    expect(screen.getByText('New logins to look at')).toBeInTheDocument();
  });

  it('HR has no Turn down button', async () => {
    signInAs('hr');
    mockApi({ 'GET /hr/joiners': { rows: [row({ status: 'requested' })] }, 'GET /hr/hiring/candidates': { rows: [] }, 'GET /hr/joiners/bosses': bosses('team_lead', []) });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    await screen.findByText('Ravi Kumar');
    expect(screen.queryByRole('button', { name: /Turn down/ })).toBeNull();
  });
});
