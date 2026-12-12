import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import CHrJoiners from './index';

const row = { id: 'j1', candidateId: null, name: 'Asha K', role: 'call_agent', teamLeadId: null, email: null, joinedOn: '2026-12-14', status: 'login_created', payApproved: true, staffId: 's1', paySet: true, probationPaise: 1200000, confirmedPaise: 1800000, createdAt: '2026-12-14T00:00:00Z' };

describe('C-HrJoiners confirmed pay', () => {
  it('shows who is confirmed and sets the confirmed pay for the suggested month', async () => {
    const api = mockApi({
      'GET /hr/joiners': { rows: [row] },
      'GET /hr/joiners/confirmed-pay-due': { total: 1, rows: [{ ...row, confirmedOn: '2027-01-13', suggestedMonth: '2027-01' }] },
      'POST /hr/joiners/j1/apply-confirmed-pay': { id: 'j1', staffId: 's1', appliedMonth: '2027-01' },
    });
    signInAs('ceo');
    renderScreen(<CHrJoiners />, { portal: 'ceo', path: '/ceo/team/joiners' });
    expect(await screen.findByText('Confirmed, set the confirmed pay')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Set confirmed pay for Asha K' }));
    await screen.findByText('Confirmed, set the confirmed pay');
    expect(api.calls('POST /hr/joiners/j1/apply-confirmed-pay')[0]).toMatchObject({ body: { effectiveFromMonth: '2027-01' } });
  });
});
