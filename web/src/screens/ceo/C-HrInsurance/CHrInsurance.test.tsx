import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import CHrInsurance from './index';

describe('C-HrInsurance', () => {
  it('shows the empty state and adds a policy in paise', async () => {
    const api = mockApi({ 'GET /hr/insurance/policies': { total: 0, rows: [] }, 'POST /hr/insurance/policies': { id: 'p1' } });
    signInAs('ceo');
    renderScreen(<CHrInsurance />, { portal: 'ceo', path: '/ceo/team/insurance' });
    expect(await screen.findByText('No group policy yet.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Insurer'), { target: { value: 'Acme General' } });
    fireEvent.change(screen.getByLabelText(/Policy number/), { target: { value: 'GPA/2027-1' } });
    fireEvent.change(screen.getByLabelText(/Sum insured/), { target: { value: '500000' } });
    fireEvent.change(screen.getByLabelText('Starts on'), { target: { value: '2027-01-01' } });
    fireEvent.change(screen.getByLabelText('Renews on'), { target: { value: '2028-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add policy' }));
    await screen.findByText('No group policy yet.');
    expect(api.calls('POST /hr/insurance/policies')[0]).toMatchObject({ body: { insurer: 'Acme General', policyNumber: 'GPA/2027-1', sumInsuredPaise: 50000000 } });
  });

  it('shows the sum insured to the CEO and the renewal days', async () => {
    mockApi({ 'GET /hr/insurance/policies': { total: 1, rows: [{ id: 'p1', kind: 'group_personal_accident', insurer: 'Acme General', policyNumberLast4: '0001', startsOn: '2027-01-01', renewsOn: '2028-01-01', daysLeft: 20, status: 'active', note: null, enrolled: 4, sumInsuredPaise: 50000000 }] } });
    signInAs('ceo');
    renderScreen(<CHrInsurance />, { portal: 'ceo', path: '/ceo/team/insurance' });
    expect(await screen.findByText('₹5,00,000')).toBeInTheDocument();
    expect(screen.getByText(/20 days/)).toBeInTheDocument();
  });
});

describe('C-HrInsurance replacing a policy', () => {
  it('explains that a new policy ends the current one and asks before adding it', async () => {
    const api = mockApi({
      'GET /hr/insurance/policies': { total: 1, rows: [{ id: 'p1', kind: 'group_personal_accident', insurer: 'Acme General', policyNumberLast4: '0001', startsOn: '2027-01-01', renewsOn: '2028-01-01', daysLeft: 200, status: 'active', note: null, enrolled: 4, sumInsuredPaise: 50000000 }] },
      'POST /hr/insurance/policies': { id: 'p2' },
    });
    signInAs('ceo');
    renderScreen(<CHrInsurance />, { portal: 'ceo', path: '/ceo/team/insurance' });
    expect(await screen.findByText(/Adding a new policy ends the current one/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Insurer'), { target: { value: 'New Co' } });
    fireEvent.change(screen.getByLabelText(/Policy number/), { target: { value: 'GPA/2028-2' } });
    fireEvent.change(screen.getByLabelText(/Sum insured/), { target: { value: '500000' } });
    fireEvent.change(screen.getByLabelText('Starts on'), { target: { value: '2028-01-01' } });
    fireEvent.change(screen.getByLabelText('Renews on'), { target: { value: '2029-01-01' } });
    const original = window.confirm;
    window.confirm = () => false;
    fireEvent.click(screen.getByRole('button', { name: 'Add policy' }));
    expect(api.calls('POST /hr/insurance/policies')).toHaveLength(0);
    window.confirm = () => true;
    fireEvent.click(screen.getByRole('button', { name: 'Add policy' }));
    await screen.findByText(/Adding a new policy ends the current one/);
    expect(api.calls('POST /hr/insurance/policies')).toHaveLength(1);
    window.confirm = original;
  });
});
