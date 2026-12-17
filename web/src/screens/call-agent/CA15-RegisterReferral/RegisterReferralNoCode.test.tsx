import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import RegisterReferral from './index';
import { EMPTY_REFERRAL, type ReferralForm } from './payload';

/** NO_CODE_PROOF (13 Dec 2026): a partner's number is proved by a WhatsApp "Hi"; Save sends the proof kind, not a code. */
const form: ReferralForm = {
  ...EMPTY_REFERRAL,
  name: 'Raju Kumar',
  mobile: '9945670011',
  individualRole: 'shop_owner',
  place: { area: 'Madiwala', pincode: '560068', latitude: null, longitude: null },
  heardFrom: 'field_visit',
};
const HI = { proved: true, method: 'whatsapp_inbound', label: 'Number proved: they messaged us on WhatsApp', provedAt: '2026-12-14T05:12:00Z', reason: null };
const NONE = { proved: false, method: null, label: null, provedAt: null, reason: 'none' };
const base = {
  'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [{ name: 'Madiwala', pincode: '560068', latitude: 12.92, longitude: 77.62 }] },
  'POST /referrals': { id: 'ref-1', code: 'RF-00043', registrationLinkSent: true },
};

describe('CA15 partner form with NO_CODE_PROOF', () => {
  it('on: Save is locked until the number is proved, then sends proofMethod and no otpRequestId', async () => {
    const user = userEvent.setup();
    let hi = false;
    const api = mockApi({
      ...base,
      'GET /health': { status: 'ok', smsCodes: false, cardPayments: false, noCodeProof: true },
      'POST /number-proof/check': () => ({ whatsapp: hi ? HI : NONE, call: NONE }),
    });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.referral.staff-ca', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.referral.staff-ca', 'draft'); // opened by Resume (owner, 17 Dec 2026)
    renderScreen(<RegisterReferral />, { portal: 'call-agent', path: '/call-agent/register/referral' });
    expect(await screen.findByText('Is this their WhatsApp number?')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send OTP' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save and create Partner ID' })).toBeDisabled();
    expect(screen.getByText('Prove the mobile number first: Save unlocks after the proof.')).toBeInTheDocument();
    hi = true;
    await user.click(await screen.findByRole('button', { name: 'Check' }));
    expect(await screen.findByText(/Number proved: WhatsApp message received/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save and create Partner ID' }));
    await waitFor(() => expect(api.calls('POST /referrals')).toHaveLength(1));
    const body = api.calls('POST /referrals')[0].body as Record<string, unknown>;
    expect(body).toMatchObject({ name: 'Raju Kumar', phone: '9945670011', proofMethod: 'whatsapp_inbound', whatsappPhone: '9945670011' });
    expect(body).not.toHaveProperty('otpRequestId');
    expect(api.calls('POST /otp/send')).toHaveLength(0);
  });

  it('off: the OTP flow is untouched', async () => {
    const api = mockApi({
      ...base,
      'GET /health': { status: 'ok', smsCodes: false, cardPayments: false, noCodeProof: false },
      'POST /otp/send': { success: true, requestId: 'otp-r' },
    });
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.referral.staff-ca', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.referral.staff-ca', 'draft'); // opened by Resume (owner, 17 Dec 2026)
    renderScreen(<RegisterReferral />, { portal: 'call-agent', path: '/call-agent/register/referral' });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Send OTP' }));
    await waitFor(() => expect(api.calls('POST /otp/send')).toHaveLength(1));
    expect(screen.queryByText('Is this their WhatsApp number?')).not.toBeInTheDocument();
    expect(api.calls('POST /number-proof/check')).toHaveLength(0);
  });
});
