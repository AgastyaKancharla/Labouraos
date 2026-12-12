import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { InsurancePanel } from './InsurancePanel';

describe('HR-Person insurance panel', () => {
  it('shows the nominee as Saved until Reveal is pressed, and never an amount', async () => {
    const api = mockApi({
      'GET /hr/people/p1/insurance': { staffId: 'p1', availablePolicies: [{ id: 'pol', insurer: 'Acme', policyNumberLast4: '0001', renewsOn: '2028-01-01' }], cover: [{ id: 'm1', policyId: 'pol', insurer: 'Acme', policyNumberLast4: '0001', coveredFrom: '2026-12-01', coveredTo: null, active: true, nominee: { saved: true }, memberRef: { saved: false, last4: null } }] },
      'POST /hr/people/p1/insurance/reveal': { field: 'nomineeName', value: 'Lakshmi Devi', remainingThisHour: 19 },
    });
    signInAs('hr');
    renderScreen(<InsurancePanel personId="p1" joinedOn="2026-12-01" />, { portal: 'hr', path: '/hr/people/p1' });
    expect(await screen.findByText(/Nominee: Saved/)).toBeInTheDocument();
    expect(screen.queryByText(/₹/)).toBeNull();
    expect(screen.queryByText(/Lakshmi/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reveal nominee' }));
    expect(await screen.findByText(/Nominee: Lakshmi Devi/)).toBeInTheDocument();
    expect(api.calls('POST /hr/people/p1/insurance/reveal')[0]).toMatchObject({ body: { field: 'nomineeName' } });
  });

  it('says there is no group policy yet when the CEO has not added one', async () => {
    mockApi({ 'GET /hr/people/p1/insurance': { staffId: 'p1', availablePolicies: [], cover: [] } });
    signInAs('hr');
    renderScreen(<InsurancePanel personId="p1" joinedOn={null} />, { portal: 'hr', path: '/hr/people/p1' });
    expect(await screen.findByText(/No group policy yet/)).toBeInTheDocument();
  });
});
