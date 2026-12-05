import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen } from '../../../test/utils';
import { openStatus, TOKEN, verifiedInThisTab } from '../shared/testData';
import RegistrationOpen from './index';

const locked = { otpRequired: true, maskedPhone: '******2345', language: 'kn', registrationComplete: false };
const render = () => renderScreen(<RegistrationOpen />, { portal: 'public', path: `/p/register/${TOKEN}`, route: '/p/register/:token' });

describe('P00-Open / P02r-Resume', () => {
  it('shows nothing about him before the code, is in English (rev 193), and needs the code typed', async () => {
    const api = mockApi({
      [`GET /registration/${TOKEN}/status`]: locked,
      'POST /consent/send-otp': { requestId: 'req-1', phone: '******2345' },
      [`POST /registration/${TOKEN}/verify-otp`]: openStatus(),
    });
    render();
    // The link was sent when he had Kannada saved: the page is English all the same.
    expect(await screen.findByRole('heading', { name: 'Complete your registration' })).toBeInTheDocument();
    await waitFor(() => expect(document.documentElement.lang).toBe('en'));
    expect(screen.getByText('3. Pay ₹499')).toBeInTheDocument();
    expect(screen.queryByText(/Kavya/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Send code to ******2345' }));
    expect(api.calls('POST /consent/send-otp')[0]!.body).toEqual({ token: TOKEN });
    expect(screen.getByText('Code sent to ******2345')).toBeInTheDocument();
    expect(screen.getByText(/No smartphone\?/)).toBeInTheDocument();
    const continueButton = screen.getByRole('button', { name: 'Continue' });
    expect(continueButton).toBeDisabled();
    expect(screen.getByRole('button', { name: /Send again in/ })).toBeDisabled();

    const boxes = screen.getAllByRole('textbox');
    await userEvent.click(boxes[0]!);
    await userEvent.paste('123456');
    await userEvent.click(continueButton);
    expect(api.calls(`POST /registration/${TOKEN}/verify-otp`)[0]!.body).toEqual({ requestId: 'req-1', code: '123456' });
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
    expect(sessionStorage.getItem(`laboura_reg_otp:${TOKEN}`)).toBe('req-1');
  });

  // 3 Dec (bug 5 of 2 Dec): a terms link said only "already complete" before the code.
  it('a person on older terms is told the terms changed, before the code', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: { ...locked, registrationComplete: true, termsUpdateDue: true } });
    render();
    expect(await screen.findByText(/We have updated our terms/)).toBeInTheDocument();
    expect(screen.queryByText(/already complete/)).not.toBeInTheDocument();
  });

  it('a wrong code says so and keeps him on the page', async () => {
    mockApi({
      [`GET /registration/${TOKEN}/status`]: { ...locked, language: null },
      'POST /consent/send-otp': { requestId: 'req-1', phone: '******2345' },
      [`POST /registration/${TOKEN}/verify-otp`]: apiError(400, 'Wrong or expired code. Check the message or ask for a new code.'),
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Send code to ******2345' }));
    await userEvent.click(screen.getAllByRole('textbox')[0]!);
    await userEvent.paste('000000');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That code is wrong or has run out');
  });

  it('4 Dec 2026: on older terms with the selfie still to do, the updated terms come first (not "Continue to the selfie")', async () => {
    verifiedInThisTab();
    mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus({
        currentStep: 'selfie',
        steps: { consent: true, selfie: false, idCheck: false, payment: false },
        reconsent: { documentKey: 'job_seeker_terms', currentVersion: '1.3', acceptedVersion: '1.2', needsReconsent: true } as never,
      }),
    });
    render();
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue to the selfie' })).not.toBeInTheDocument();
  });

  it('opening the link again shows the finished steps and carries on (P02r)', async () => {
    verifiedInThisTab();
    mockApi({
      [`GET /registration/${TOKEN}/status`]: openStatus({
        currentStep: 'payment',
        steps: { consent: true, selfie: true, idCheck: true, payment: false },
        payment: { state: 'failed', amountPaise: 49900, upiReference: null, confirmedAt: null, guaranteeEndsAt: null, paymentId: null },
      }),
    });
    render();
    expect(await screen.findByRole('heading', { name: 'Welcome back, Kavya' })).toBeInTheDocument();
    expect(screen.getByText('You’ve already done 3 of 4 steps. You won’t be asked again.'.replace(/’/g, "'"))).toBeInTheDocument();
    expect(screen.getAllByText('Done')).toHaveLength(3);
    expect(screen.getByText("Last try didn't go through")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('explains an expired link and offers no retry for it', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: apiError(400, 'Public link has expired') });
    render();
    expect(await screen.findByText(/This link has expired/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('offers a retry when the connection fails', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: apiError(500, 'Internal server error') });
    render();
    expect(await screen.findByText(/Something went wrong on our side/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('explains when the server refuses another code (429)', async () => {
    mockApi({
      [`GET /registration/${TOKEN}/status`]: { ...locked, language: null },
      'POST /consent/send-otp': apiError(429, 'A code was just sent. Wait 30 seconds before asking for another.'),
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Send code to ******2345' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many codes have been asked for');
  });
});
