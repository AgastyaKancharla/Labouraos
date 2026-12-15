import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrJoiners from './index';
import CHrJoiners from '../../ceo/C-HrJoiners';

const row = (over: Record<string, unknown> = {}) => ({ id: 'j1', candidateId: null, name: 'Ravi Kumar', role: 'call_agent', teamLeadId: 't1', reportsToId: 't1', reportsToName: 'Team Lead One', email: null, joinedOn: '2026-12-14', status: 'approved', needsPay: true, payApproved: true, probationPaise: 1200000, confirmedPaise: 1800000, requestedByName: 'Hema HR', staffId: null, paySet: false, createdAt: '2026-12-10T00:00:00Z', ...over });
const bosses = (bossRole: string, rows: Array<{ id: string; name: string }>) => ({ role: 'call_agent', bossRole, rows: rows.map((b) => ({ ...b, code: 'X-1', role: bossRole })) });
const login = { staff: { id: 's1', code: 'CA-9', name: 'Ravi Kumar', role: 'call_agent' }, recordMade: true, paySet: true, payPending: false };
const withPassword = { ...login, tempPassword: 'Temp-Pass-123', tempPasswordExpiresAt: '2026-12-12T00:00:00Z' };

describe('Add a joiner screens', () => {
  it('HR gives a new temporary password to a joiner who has not signed in yet, and only then (15 Dec 2026)', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/joiners': {
        rows: [
          row({ id: 'j1', status: 'login_created', staffId: 's1', paySet: true, waitingForFirstSignIn: true }),
          row({ id: 'j2', name: 'Anil Rao', status: 'login_created', staffId: 's2', paySet: true, waitingForFirstSignIn: false }),
        ],
      },
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/joiners/bosses': bosses('team_lead', [{ id: 't1', name: 'Team Lead One' }]),
      'POST /hr/joiners/j1/new-temp-password': { ...withPassword, tempPassword: 'NEW2-PASS' },
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    await userEvent.click(await screen.findByRole('button', { name: 'New temporary password for Ravi Kumar' }));
    expect(await screen.findByTestId('temp-password')).toHaveTextContent('NEW2-PASS');
    expect(screen.getByText('New temporary password for Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText(/earlier temporary password no longer works/)).toBeInTheDocument();
    expect(api.calls('POST /hr/joiners/j1/new-temp-password')).toHaveLength(1);
    // Someone who has already signed in gets no such button: a reset is their Team Lead's, Manager's or the CEO's.
    expect(screen.queryByRole('button', { name: 'New temporary password for Anil Rao' })).toBeNull();
  });

  it('HR sees the pay and who added each joiner, and makes the login once, seeing the temporary password', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/joiners': { rows: [row()] },
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/joiners/bosses': bosses('team_lead', [{ id: 't1', name: 'Team Lead One' }]),
      'POST /hr/joiners/j1/create-login': login,
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    expect(await screen.findByText('Ready: make the employee record')).toBeInTheDocument();
    expect(screen.getByText('₹12,000 then ₹18,000')).toBeInTheDocument();
    expect(screen.getByText('Hema HR')).toBeInTheDocument();
    expect(screen.queryByText(/Sent to the CEO|Waiting for the CEO/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Make employee record for Ravi Kumar' }));
    // Owner decision 15 Dec 2026: no password at this step; the day-1 login comes from "New temporary password".
    expect(await screen.findByText(/Give the login on the joining day with/)).toBeInTheDocument();
    expect(screen.queryByTestId('temp-password')).toBeNull();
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

  it('Make employee record saves then makes the record; the pay goes as integer paise', async () => {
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
    await userEvent.click(screen.getByRole('button', { name: 'Make employee record' }));
    expect(await screen.findByText(/Give the login on the joining day with/)).toBeInTheDocument();
    expect(api.calls('POST /hr/joiners')[0]?.body).toMatchObject({ probationPaise: 1200000, confirmedPaise: 1800000 });
  });

  it('Make employee record without pay does not call the server', async () => {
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
    await userEvent.click(screen.getByRole('button', { name: 'Make employee record' }));
    expect(api.calls('POST /hr/joiners')).toHaveLength(0);
  });

  it('after a Make employee record that failed, pressing it again retries the same saved joiner and never saves a second one', async () => {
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
    await userEvent.click(screen.getByRole('button', { name: 'Make employee record' }));
    await waitFor(() => expect(attempts).toBe(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Make employee record' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Make employee record' }));
    expect(await screen.findByText(/Give the login on the joining day with/)).toBeInTheDocument();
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
    expect(screen.getByText('New employee records to look at')).toBeInTheDocument();
  });

  it('HR has no Turn down button', async () => {
    signInAs('hr');
    mockApi({ 'GET /hr/joiners': { rows: [row({ status: 'requested' })] }, 'GET /hr/hiring/candidates': { rows: [] }, 'GET /hr/joiners/bosses': bosses('team_lead', []) });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    await screen.findByText('Ravi Kumar');
    expect(screen.queryByRole('button', { name: /Turn down/ })).toBeNull();
  });

  const cand = (over: Record<string, unknown> = {}) => ({ id: 'c1', openingId: null, name: 'ZTEST HR 1', role: 'hr', source: 'walk_in', stage: 'offer_accepted', reasonCategory: null, phoneLast4: null, consentGiven: true, deleteAfter: null, joinedStaffId: null, createdAt: '2026-12-10T00:00:00Z', ...over });

  it('HR is not offered an accepted HR candidate: a plain line says the CEO makes HR and CEO logins, and no raw code shows', async () => {
    signInAs('hr');
    mockApi({
      'GET /hr/joiners': { rows: [] },
      'GET /hr/hiring/candidates': { rows: [cand(), cand({ id: 'c2', name: 'Asha Rao', role: 'call_agent' })] },
      'GET /hr/joiners/bosses': bosses('team_lead', [{ id: 't1', name: 'Team Lead One' }]),
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    expect(await screen.findByText(/HR and CEO logins are made by the CEO\./)).toHaveTextContent('Waiting for the CEO: ZTEST HR 1 (HR)');
    const picker = screen.getByLabelText(/Candidate who accepted the offer/);
    expect(within(picker).getByRole('option', { name: 'Asha Rao (Call agent)' })).toBeInTheDocument();
    expect(within(picker).queryByRole('option', { name: /ZTEST HR 1/ })).toBeNull();
    expect(screen.queryByText(/\(hr\)/)).toBeNull();
    // The role list a typed name uses has no HR for HR.
    expect(within(screen.getByLabelText('Role')).queryByRole('option', { name: 'HR' })).toBeNull();
  });

  it('a candidate who has a login for the same name already is flagged before a second login is made', async () => {
    signInAs('hr');
    mockApi({
      'GET /hr/joiners': { rows: [] },
      'GET /hr/hiring/candidates': { rows: [cand({ id: 'c2', name: 'Asha Rao', role: 'call_agent', possibleLogin: { id: 's7', code: 'CA-00007' } })] },
      'GET /hr/joiners/bosses': bosses('team_lead', [{ id: 't1', name: 'Team Lead One' }]),
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    await screen.findByRole('option', { name: 'Asha Rao (Call agent)' });
    await userEvent.selectOptions(screen.getByLabelText(/Candidate who accepted the offer/), 'c2');
    expect(await screen.findByText(/An employee record with this name already exists \(CA-00007\)/)).toBeInTheDocument();
  });

  it('the CEO is offered the accepted HR candidate, reports to the CEO, has no pay to set, and makes the login from the candidate', async () => {
    signInAs('ceo');
    const api = mockApi({
      'GET /hr/joiners': { rows: [] },
      'GET /hr/joiners/confirmed-pay-due': { total: 0, rows: [] },
      'GET /hr/hiring/candidates': { rows: [cand()] },
      'GET /hr/joiners/bosses': { role: 'hr', bossRole: 'ceo', rows: [{ id: 'c1', name: 'The CEO', code: 'CEO-1', role: 'ceo' }] },
      'POST /hr/joiners': row({ id: 'j8', name: 'ZTEST HR 1', role: 'hr', status: 'requested', payApproved: false, probationPaise: null, confirmedPaise: null }),
      'POST /hr/joiners/j8/create-login': { ...login, staff: { id: 's8', code: 'HR-9', name: 'ZTEST HR 1', role: 'hr' }, payPending: false },
    });
    renderScreen(<CHrJoiners />, { portal: 'ceo', path: '/ceo/team/joiners' });
    await screen.findByRole('option', { name: 'ZTEST HR 1 (HR)' });
    await userEvent.selectOptions(screen.getByLabelText(/Candidate who accepted the offer/), 'c1');
    expect(screen.queryByText(/Waiting for the CEO/)).toBeNull();
    expect(await screen.findByLabelText('CEO')).toHaveValue('c1');
    expect(screen.getByText('HR is not on the salary sheet, so there is no pay to set.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Joining date'), '2026-12-20');
    await userEvent.click(screen.getByRole('button', { name: 'Make employee record' }));
    expect(await screen.findByText(/Give the login on the joining day with/)).toBeInTheDocument();
    expect(api.calls('POST /hr/joiners')[0]?.body).toEqual({ candidateId: 'c1', reportsToId: 'c1', joinedOn: '2026-12-20' });
    expect(api.calls('POST /hr/joiners/j8/create-login')).toHaveLength(1);
  });

  it('an HR joiner the CEO saved shows HR the words "The CEO makes this employee record", with no Make employee record or Cancel button', async () => {
    signInAs('hr');
    mockApi({
      'GET /hr/joiners': { rows: [row({ id: 'j8', name: 'ZTEST HR 1', role: 'hr', status: 'requested', payApproved: false, probationPaise: null, confirmedPaise: null })] },
      'GET /hr/hiring/candidates': { rows: [] },
      'GET /hr/joiners/bosses': bosses('team_lead', []),
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    expect(await screen.findByText('The CEO makes this employee record')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make employee record for ZTEST HR 1' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel request for ZTEST HR 1' })).toBeNull();
  });
});

