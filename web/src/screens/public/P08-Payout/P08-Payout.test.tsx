import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen } from '../../../test/utils';
import PayoutPage from './index';

const details = { valid: true, ownerType: 'job_seeker', ownerName: 'Ravi Kumar', maskedPhone: '******4321' };
const render = () => renderScreen(<PayoutPage />, { portal: 'public', path: '/p/payout/ptok', route: '/p/payout/:token' });

describe('P08-Payout (3 Dec, item 28)', () => {
  it('a job seeker gives a UPI ID, confirms with the code, and sees only the masked value', async () => {
    const api = mockApi({
      'GET /payout-accounts/link/ptok': details,
      'POST /payout-accounts/send-otp': { success: true, requestId: 'preq', maskedPhone: '******4321' },
      'POST /payout-accounts/submit': { id: 'pa1', maskedValue: 'ra****@okaxis', status: 'cooling' },
    });
    render();
    expect(await screen.findByText(/Hi Ravi, Laboura has money to pay you/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send code to save' }));
    expect(await screen.findByText(/Fill in your UPI ID/)).toBeInTheDocument();
    expect(api.calls('POST /payout-accounts/send-otp')).toHaveLength(0);
    await userEvent.type(screen.getByLabelText(/Your UPI ID/), 'ravi@okaxis');
    await userEvent.click(screen.getByRole('button', { name: 'Send code to save' }));
    await userEvent.click(screen.getAllByRole('textbox').find((el) => el.getAttribute('inputmode') === 'numeric' && !el.id)!);
    await userEvent.paste('123456');
    expect(await screen.findByText('Saved. We will pay to ra****@okaxis.')).toBeInTheDocument();
    expect(api.calls('POST /payout-accounts/submit')[0]!.body).toEqual({ token: 'ptok', otpRequestId: 'preq', otpCode: '123456', method: 'upi', upiId: 'ravi@okaxis' });
  });

  it('a bank account needs a 9–18 digit number and a valid IFSC', async () => {
    const api = mockApi({
      'GET /payout-accounts/link/ptok': details,
      'POST /payout-accounts/send-otp': { success: true, requestId: 'preq', maskedPhone: '******4321' },
    });
    render();
    await userEvent.click(await screen.findByRole('radio', { name: 'Bank account' }));
    await userEvent.type(screen.getByLabelText('Account number'), '12345');
    await userEvent.type(screen.getByLabelText(/IFSC code/), 'HDFC0001234');
    await userEvent.click(screen.getByRole('button', { name: 'Send code to save' }));
    expect(api.calls('POST /payout-accounts/send-otp')).toHaveLength(0);
    await userEvent.type(screen.getByLabelText('Account number'), '6789012');
    await userEvent.click(screen.getByRole('button', { name: 'Send code to save' }));
    expect(api.calls('POST /payout-accounts/send-otp')).toHaveLength(1);
  });

  it('an expired link explains itself', async () => {
    mockApi({ 'GET /payout-accounts/link/ptok': apiError(400, 'Payout link has expired') });
    render();
    expect(await screen.findByText(/expired|isn't valid|has already been used/i)).toBeInTheDocument();
  });
});

describe('public pages: help number (3 Dec, item 36)', () => {
  it('shows the help number to call or WhatsApp at the foot of the page', async () => {
    mockApi({
      'GET /payout-accounts/link/ptok': details,
      'GET /legal/company': { legalName: 'Laboura', cin: null, registeredOffice: null, gstin: null, grievanceOfficer: { name: null, phone: null, email: null }, grievanceContact: 'to be added after registration', helplinePhone: '+91 74839 19241' },
    });
    render();
    const help = await screen.findByTestId('legal-helpline');
    expect(help).toHaveTextContent('Need help? Call or WhatsApp Laboura: +91 74839 19241');
    expect(help.querySelector('a')).toHaveAttribute('href', 'tel:+917483919241');
  });
});
