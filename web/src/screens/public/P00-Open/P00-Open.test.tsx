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
    // "No smartphone?" is a small tap (7 Dec): the line opens when he taps it.
    await userEvent.click(screen.getByRole('button', { name: 'No smartphone?' }));
    expect(screen.getByText(/Open this link on a family member/)).toBeInTheDocument();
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

  // 7 Dec (owner): a returning person sees which steps are done BEFORE the code, and after the code goes
  // straight to the step where he stopped (no second summary page).
  it('opening the link again shows the finished steps before the code, then goes straight to the step he stopped at', async () => {
    const api = mockApi({
      [`GET /registration/${TOKEN}/status`]: { ...locked, progress: { consent: true, selfie: true, payment: false, idCheck: true } },
      'POST /consent/send-otp': { requestId: 'req-1', phone: '******2345' },
      [`POST /registration/${TOKEN}/verify-otp`]: openStatus({
        currentStep: 'payment',
        steps: { consent: true, selfie: true, idCheck: true, payment: false },
      }),
    });
    render();
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByText("3 of 4 steps done. You won't be asked again.")).toBeInTheDocument();
    expect(screen.getAllByText('Done')).toHaveLength(3);
    expect(screen.getAllByText('To do')).toHaveLength(1);
    expect(screen.queryByText(/come back to this link/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Kavya/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send code to ******2345' }));
    await userEvent.click(screen.getAllByRole('textbox')[0]!);
    await userEvent.paste('123456');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(api.calls(`POST /registration/${TOKEN}/verify-otp`)).toHaveLength(1);
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Welcome back, Kavya' })).not.toBeInTheDocument();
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

  it('owner, 20 Dec 2026: the free registration link shows 3 steps and no payment', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: { ...locked, paymentOnLink: false, progress: { consent: true, selfie: false, payment: false, idCheck: false } } });
    render();
    expect(await screen.findByText("1 of 3 steps done. You won't be asked again.")).toBeInTheDocument();
    expect(screen.getByText('3. Check your ID')).toBeInTheDocument();
    expect(screen.queryByText('3. Pay ₹499')).not.toBeInTheDocument();
    expect(screen.queryByText(/₹499/)).not.toBeInTheDocument();
  });

  it('owner, 21 Dec 2026: the free link with the selfie and ID check off shows one step', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: { ...locked, paymentOnLink: false, selfieIdRequired: false } });
    render();
    expect(await screen.findByText('1. Your permission')).toBeInTheDocument();
    expect(screen.getByText('1 short step. Free: no payment.')).toBeInTheDocument();
    expect(screen.queryByText(/selfie/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Check your ID/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pay ₹499/)).not.toBeInTheDocument();
  });

  it('owner, 21 Dec 2026: the payment link with them off shows two steps: permission, then ₹499', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: { ...locked, selfieIdRequired: false } });
    render();
    expect(await screen.findByText('1. Your permission')).toBeInTheDocument();
    expect(screen.getByText('2. Pay ₹499')).toBeInTheDocument();
    expect(screen.getByText('2 short steps.')).toBeInTheDocument();
    expect(screen.queryByText(/selfie/i)).not.toBeInTheDocument();
  });

  it('owner, 21 Dec 2026: a returning person sees the two steps with their done flags', async () => {
    mockApi({ [`GET /registration/${TOKEN}/status`]: { ...locked, selfieIdRequired: false, progress: { consent: true, selfie: false, payment: false, idCheck: false } } });
    render();
    expect(await screen.findByText('1 of 2 steps done. You won\'t be asked again.')).toBeInTheDocument();
  });
});
