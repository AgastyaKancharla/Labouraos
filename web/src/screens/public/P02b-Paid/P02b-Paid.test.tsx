import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen } from '../../../test/utils';
import { openStatus, TOKEN, verifiedInThisTab } from '../shared/testData';
import Paid from './index';

const steps = { consent: true, selfie: true, idCheck: true, payment: false };
const render = () => renderScreen(<Paid />, { portal: 'public', path: `/p/register/${TOKEN}/paid`, route: '/p/register/:token/paid' });

describe('P02b-Paid', () => {
  it('says "Paid — confirming" until the bank confirms; a screenshot is never proof; the UPI reference is only a hint', async () => {
    verifiedInThisTab();
    const api = mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus({
        currentStep: 'payment', steps, payPageToken: 'PPT-1',
        payment: { state: 'pending', amountPaise: 49900, upiReference: 'PAY-1-ab', confirmedAt: null, guaranteeEndsAt: null, paymentId: null },
      }),
      'POST /payments/request/PPT-1/utr-hint': { saved: true },
    });
    render();
    expect(await screen.findByText('Paid — confirming.')).toBeInTheDocument();
    expect(screen.queryByText(/Registration complete/)).not.toBeInTheDocument();
    expect(screen.getByText(/A screenshot is never proof/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/12-digit UPI reference/), '123456789012');
    await userEvent.click(screen.getByRole('button', { name: 'Send reference number' }));
    expect(api.calls('POST /payments/request/PPT-1/utr-hint')[0]!.body).toEqual({ utr: '123456789012' });
    expect(await screen.findByText(/We'll match it when the money reaches our bank/)).toBeInTheDocument();
    expect(screen.queryByText(/Registration complete/)).not.toBeInTheDocument();
  });

  it('29 Nov: reopened without the code after paying, ID check left: says payment received, not "confirming"', async () => {
    mockApi({
      [`GET /registration/${TOKEN}/status`]: { otpRequired: true, maskedPhone: '******0001', language: 'en', registrationComplete: false, paymentConfirmed: true },
    });
    render();
    expect(await screen.findByText('Payment received')).toBeInTheDocument();
    expect(screen.getByText(/Only your ID check is left/)).toBeInTheDocument();
    expect(screen.queryByText('Paid — confirming.')).not.toBeInTheDocument();
    expect(screen.queryByText(/Registration complete/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue to the ID check' })).toBeInTheDocument();
  });

  it('refunded or banned, reopened without the code: a neutral closed note, not "confirming" (#204 review)', async () => {
    mockApi({
      [`GET /registration/${TOKEN}/status`]: { otpRequired: true, maskedPhone: '******0001', language: 'en', registrationComplete: false, paymentConfirmed: false, registrationClosed: true },
    });
    render();
    expect(await screen.findByText('This registration is closed. If you need anything, call Laboura.')).toBeInTheDocument();
    expect(screen.queryByText('Paid — confirming.')).not.toBeInTheDocument();
    expect(screen.queryByText(/ban/i)).not.toBeInTheDocument();
  });

  it('once the bank confirms, shows the time, the end of the 30 days and the receipt', async () => {
    verifiedInThisTab();
    mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus({
        currentStep: 'complete', steps: { ...steps, payment: true }, receiptToken: 'rt',
        payment: { state: 'confirmed', amountPaise: 49900, upiReference: null, confirmedAt: '2026-11-09T05:50:00Z', guaranteeEndsAt: '2026-12-09T05:50:00Z', paymentId: 'pay-1' },
      }),
    });
    render();
    expect(await screen.findByText('Registration complete · ₹499 received')).toBeInTheDocument();
    expect(screen.getByText('9 Nov, 11:20 AM')).toBeInTheDocument();
    expect(screen.getByText('9 Dec')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View receipt' })).toHaveAttribute('href', '/payments/pay-1/receipt?token=rt');
  });

  it('paid with the ID check still to do: "only your ID check is left", no 30-day end date yet, and a way to the ID check (rev 211)', async () => {
    verifiedInThisTab();
    mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus({
        currentStep: 'id_check', steps: { consent: true, selfie: true, idCheck: false, payment: true }, receiptToken: 'rt',
        payment: { state: 'confirmed', amountPaise: 49900, upiReference: null, confirmedAt: '2026-11-09T05:50:00Z', guaranteeEndsAt: null, paymentId: 'pay-1' },
      }),
    });
    render();
    expect(await screen.findByText('Payment received · ₹499')).toBeInTheDocument();
    expect(screen.getByText(/Only your ID check is left/)).toBeInTheDocument();
    expect(screen.queryByText(/Registration complete/)).not.toBeInTheDocument();
    expect(screen.queryByText('9 Dec')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue to the ID check' }));
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('owner, 20 Dec 2026: the free registration link ends with "registration successful", no payment asked', async () => {
    verifiedInThisTab();
    mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus({ currentStep: 'complete', steps: { ...steps, payment: false }, paymentOnLink: false, registered: true }),
    });
    render();
    expect(await screen.findByText('Your registration is successful')).toBeInTheDocument();
    expect(screen.getByText(/Our team is now finding a job for you/)).toBeInTheDocument();
    expect(screen.queryByText('Paid — confirming.')).not.toBeInTheDocument();
    expect(screen.queryByText(/₹499/)).not.toBeInTheDocument();
  });

  it('owner, 20 Dec 2026: the same, reopened without the code', async () => {
    mockApi({
      [`GET /registration/${TOKEN}/status`]: { otpRequired: true, maskedPhone: '******0001', language: 'en', registrationComplete: false, paymentConfirmed: false, paymentOnLink: false, registered: true },
    });
    render();
    expect(await screen.findByText('Your registration is successful')).toBeInTheDocument();
    expect(screen.queryByText('Paid — confirming.')).not.toBeInTheDocument();
  });

  it('owner, 21 Dec 2026: with the selfie and ID check off, the free link ends with "Thank you", the payment link comes next', async () => {
    verifiedInThisTab();
    mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus({ currentStep: 'complete', steps: { consent: true, selfie: false, idCheck: false, payment: false }, paymentOnLink: false, selfieIdRequired: false, registered: true }),
    });
    render();
    expect(await screen.findByText("Thank you. You're registered.")).toBeInTheDocument();
    expect(screen.getByText('Our team will send you the payment link on WhatsApp.')).toBeInTheDocument();
    expect(screen.queryByText('Your registration is successful')).not.toBeInTheDocument();
    expect(screen.queryByText(/selfie|ID check/i)).not.toBeInTheDocument();
  });

  it('owner, 21 Dec 2026: the same thank-you when the link is reopened without the code', async () => {
    mockApi({
      [`GET /registration/${TOKEN}/status`]: { otpRequired: true, maskedPhone: '******0001', language: 'en', registrationComplete: false, paymentConfirmed: false, paymentOnLink: false, selfieIdRequired: false, registered: true },
    });
    render();
    expect(await screen.findByText("Thank you. You're registered.")).toBeInTheDocument();
  });

  it('owner, 21 Dec 2026: paid with no ID check: done with the date the 30 days end', async () => {
    verifiedInThisTab();
    mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus({
        currentStep: 'complete', steps: { consent: true, selfie: false, idCheck: false, payment: true }, selfieIdRequired: false, receiptToken: 'rt',
        payment: { state: 'confirmed', amountPaise: 49900, upiReference: null, confirmedAt: '2026-11-09T05:50:00Z', guaranteeEndsAt: '2026-12-09T05:50:00Z', paymentId: 'pay-1' },
      }),
    });
    render();
    expect(await screen.findByText('Registration complete · ₹499 received')).toBeInTheDocument();
    expect(screen.getByText('9 Dec')).toBeInTheDocument();
    expect(screen.queryByText(/ID check is left/)).not.toBeInTheDocument();
  });
});
