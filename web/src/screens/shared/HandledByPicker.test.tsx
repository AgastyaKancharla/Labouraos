import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import RegisterReferral from '../call-agent/CA15-RegisterReferral';
import { EMPTY_REFERRAL, type ReferralForm } from '../call-agent/CA15-RegisterReferral/payload';

const form: ReferralForm = {
  ...EMPTY_REFERRAL,
  name: 'Raju Kumar',
  mobile: '9945670011',
  individualRole: 'shop_owner',
  place: { area: 'Madiwala', pincode: '560068', latitude: null, longitude: null },
  heardFrom: 'field_visit',
};
const agents = {
  rows: [
    { id: 'ag-1', code: 'CA-0042', name: 'Deepa Nair', role: 'call_agent' },
    { id: 'ag-2', code: 'FA-0007', name: 'Kiran Kumar', role: 'field_agent' },
  ],
};
const routes = (overrides: Record<string, unknown> = {}) => ({
  'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [{ name: 'Madiwala', pincode: '560068', latitude: 12.92, longitude: 77.62 }] },
  'GET /register-for-agent/agents': agents,
  'POST /otp/send': { success: true, requestId: 'otp-r' },
  'POST /otp/verify': { verified: true },
  ...overrides,
});

async function openAndVerify(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Send OTP' }));
  await user.click(await screen.findByLabelText('Digit 1 of 6'));
  await user.paste('123456');
  await screen.findByText('✓ Verified');
}

describe('"Who will handle this?" on the registration forms (21 Dec 2026)', () => {
  it('the CEO cannot save a partner without picking an agent, and nothing is sent', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'POST /referrals': { id: 'ref-1', code: 'RF-00043' } }));
    signInAs('ceo');
    sessionStorage.setItem('laboura.draft.referral.staff-ceo', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.referral.staff-ceo', 'draft');
    renderScreen(<RegisterReferral />, { portal: 'ceo', path: '/ceo/register/referral' });
    expect(await screen.findByTestId('handled-by')).toBeInTheDocument();
    await openAndVerify(user);
    await user.click(screen.getByRole('button', { name: 'Save and create Partner ID' }));
    expect((await screen.findAllByText('Pick who will handle this')).length).toBeGreaterThan(0);
    expect(api.calls('POST /referrals')).toHaveLength(0);
  });

  it('the CEO picks an agent and the save carries forStaffId', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'POST /referrals': { id: 'ref-1', code: 'RF-00043' } }));
    signInAs('ceo');
    sessionStorage.setItem('laboura.draft.referral.staff-ceo', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.referral.staff-ceo', 'draft');
    renderScreen(<RegisterReferral />, { portal: 'ceo', path: '/ceo/register/referral' });
    await screen.findByTestId('handled-by');
    await user.selectOptions(await screen.findByLabelText(/Who will handle this/), 'ag-1');
    await openAndVerify(user);
    await user.click(screen.getByRole('button', { name: 'Save and create Partner ID' }));
    await waitFor(() => expect(api.calls('POST /referrals')).toHaveLength(1));
    expect(api.calls('POST /referrals')[0].body).toMatchObject({ forStaffId: 'ag-1', name: 'Raju Kumar' });
  });

  it("an agent's own form shows no picker and sends no forStaffId", async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'POST /referrals': { id: 'ref-1', code: 'RF-00043' } }));
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.referral.staff-ca', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.referral.staff-ca', 'draft');
    renderScreen(<RegisterReferral />, { portal: 'call-agent', path: '/call-agent/register/referral' });
    await openAndVerify(user);
    expect(screen.queryByTestId('handled-by')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save and create Partner ID' }));
    await waitFor(() => expect(api.calls('POST /referrals')).toHaveLength(1));
    expect(api.calls('POST /referrals')[0].body).not.toHaveProperty('forStaffId');
    expect(api.calls('GET /register-for-agent/agents')).toHaveLength(0);
  });
});
