import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrJoiners from './index';
import CHrJoiners from '../../ceo/C-HrJoiners';

const row = (over: Record<string, unknown> = {}) => ({ id: 'j1', candidateId: null, name: 'Ravi Kumar', role: 'call_agent', teamLeadId: 't1', email: null, joinedOn: '2026-12-14', status: 'approved', payApproved: true, staffId: null, paySet: false, createdAt: '2026-12-10T00:00:00Z', ...over });

describe('Create login screens', () => {
  it('HR sees the pay is set but no amount, and makes the login once, seeing the temporary password', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/joiners': { rows: [row()] },
      'GET /hr/people': { total: 1, rows: [{ id: 't1', code: 'TL-1', name: 'Team Lead One', role: 'team_lead', status: 'active', isIntern: false, joinedOn: null, joiningFile: { required: 0, done: 0 } }] },
      'POST /hr/joiners/j1/create-login': { staff: { id: 's1', code: 'CA-9', name: 'Ravi Kumar', role: 'call_agent' }, tempPassword: 'Temp-Pass-123', tempPasswordExpiresAt: '2026-12-12T00:00:00Z', payPending: false },
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    expect(await screen.findByText('Set by the CEO')).toBeInTheDocument();
    expect(screen.queryByText(/₹/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Create login for Ravi Kumar' }));
    expect(await screen.findByTestId('temp-password')).toHaveTextContent('Temp-Pass-123');
    expect(api.calls('POST /hr/joiners/j1/create-login')).toHaveLength(1);
  });

  it('HR asks for a login with the chosen role and joining date', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/joiners': { rows: [] },
      'GET /hr/people': { total: 1, rows: [{ id: 't1', code: 'TL-1', name: 'Team Lead One', role: 'team_lead', status: 'active', isIntern: false, joinedOn: null, joiningFile: { required: 0, done: 0 } }] },
      'POST /hr/joiners': row({ status: 'requested', payApproved: false }),
    });
    renderScreen(<HrJoiners />, { portal: 'hr', path: '/hr/joiners' });
    await userEvent.type(await screen.findByLabelText('Name'), 'Sita Devi');
    await userEvent.type(screen.getByLabelText('Joining date'), '2026-12-20');
    await userEvent.click(screen.getByRole('button', { name: 'Send to the CEO' }));
    expect(api.calls('POST /hr/joiners')[0]?.body).toMatchObject({ name: 'Sita Devi', role: 'call_agent', joinedOn: '2026-12-20' });
  });

  it('the CEO sees both pays and an approve button on a waiting request', async () => {
    signInAs('ceo');
    mockApi({ 'GET /hr/joiners': { rows: [row({ id: 'j2', status: 'requested', payApproved: false }), row({ id: 'j3', name: 'Done Person', status: 'login_created', probationPaise: 1200000, confirmedPaise: 1800000, paySet: true })] } });
    renderScreen(<CHrJoiners />, { portal: 'ceo', path: '/ceo/team/joiners' });
    expect(await screen.findByText('₹12,000')).toBeInTheDocument();
    expect(screen.getByText('₹18,000')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve Ravi Kumar' })).toBeInTheDocument();
  });
});
