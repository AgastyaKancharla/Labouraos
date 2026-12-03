import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen } from '../../../test/utils';
import PayoutPage from './index';

const render = () => renderScreen(<PayoutPage />, { portal: 'public', path: '/p/payout/ptok', route: '/p/payout/:token' });
const details = { valid: true, ownerType: 'job_seeker', ownerName: 'Ravi Kumar', maskedPhone: '******4057' };

/** WhatsApp deep check item 28 (3 Dec 2026): the payout_details_link opens a page, not raw data. */
describe('P08-Payout', () => {
  it('asks for a UPI ID, sends the code only once it is valid, and saving by code shows only the masked value', async () => {
    const api = mockApi({
      'GET /payout-accounts/link/ptok': details,
      'POST /payout-accounts/send-otp': { requestId: 'preq', otpRequestId: 'preq', phone: '******4057' },
      'POST /payout-accounts/submit': { success: true, maskedValue: 'ra****@okaxis', status: 'cooling' },
    });
    render();
    expect(await screen.findByRole('heading', { name: 'Where should we send your money?' })).toBeInTheDocument();
    expect(screen.getByText('Hello Ravi Kumar.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send code to save' }));
    expect(await screen.findByText('Enter your UPI ID or bank account first.')).toBeInTheDocument();
    expect(api.calls('POST /payout-accounts/send-otp')).toHaveLength(0);
    await userEvent.type(screen.getByLabelText('UPI ID (like name@okaxis)'), 'ravi@okaxis');
    await userEvent.click(screen.getByRole('button', { name: 'Send code to save' }));
    await userEvent.click(screen.getAllByRole('textbox').find((el) => el.getAttribute('inputmode') === 'numeric')!);
    await userEvent.paste('112233');
    expect(await screen.findByText('Details saved')).toBeInTheDocument();
    expect(screen.getByText('ra****@okaxis')).toBeInTheDocument();
    expect(api.calls('POST /payout-accounts/submit')[0]!.body).toEqual({ token: 'ptok', otpRequestId: 'preq', otpCode: '112233', method: 'upi', upiId: 'ravi@okaxis' });
  });

  it('takes a bank account and IFSC instead', async () => {
    const api = mockApi({
      'GET /payout-accounts/link/ptok': details,
      'POST /payout-accounts/send-otp': { requestId: 'preq', otpRequestId: 'preq', phone: '******4057' },
      'POST /payout-accounts/submit': { success: true, maskedValue: 'XXXX4321', status: 'flagged' },
    });
    render();
    await userEvent.click(await screen.findByRole('radio', { name: 'Bank account' }));
    await userEvent.type(screen.getByLabelText('Bank account number'), '123456784321');
    await userEvent.type(screen.getByLabelText('IFSC (like HDFC0001234)'), 'hdfc0001234');
    await userEvent.click(screen.getByRole('button', { name: 'Send code to save' }));
    // The code box is the last numeric box (the account number is numeric too).
    await userEvent.click(screen.getAllByRole('textbox').filter((el) => el.getAttribute('inputmode') === 'numeric').pop()!);
    await userEvent.paste('445566');
    expect(await screen.findByText(/match the name we have/)).toBeInTheDocument();
    expect(api.calls('POST /payout-accounts/submit')[0]!.body).toMatchObject({ method: 'bank', accountNumber: '123456784321', ifsc: 'HDFC0001234' });
  });
});
