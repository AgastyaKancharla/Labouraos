import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { account, bizProfile, jsProfile, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { mockStepsApi } from '@/verify/mockSteps';
import type { StepsApi } from '@/verify/stepsApi';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import type { CustomerApi } from '@/api/customerApi';
import { PIN_PROOF, type ProfileSummary } from '@/api/types';
import { ApiError } from '@/api/errors';
import PayoutScreen from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const TOKEN = 'payouttoken0000001';

function spiedSteps(): jest.Mocked<StepsApi> {
  const steps = mockStepsApi(0);
  for (const key of Object.keys(steps) as (keyof StepsApi)[]) jest.spyOn(steps, key);
  return steps as jest.Mocked<StepsApi>;
}

const pinConfig = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const });

async function renderPayout(profile: ProfileSummary, steps: StepsApi = spiedSteps(), extra: Partial<CustomerApi> = {}) {
  const api = fakeApi({ payoutLink: jest.fn(async () => ({ url: `https://app.test/p/payout/${TOKEN}` })), ...extra });
  const view = await renderWithApp(
    <StepsApiProvider api={steps}>
      <PayoutScreen />
    </StepsApiProvider>,
    { api, account: account({ profiles: [profile] }), activeProfileId: profile.id },
  );
  return { ...view, steps };
}

/** Partner test (21 Dec 2026): the fresh code (code sign-in) that opens the page. */
async function confirmWithCode() {
  await fireEvent.press(await screen.findByTestId('payout-stepup-send'));
  await fireEvent.changeText(await screen.findByTestId('payout-stepup-code'), '246810');
}

/** 3 Dec 2026 (launch list item 28): where Laboura sends a job seeker's or business owner's money. */
describe('Payout details in the app', () => {
  it('a job seeker adds a UPI ID; the code is sent only once it is valid, and only the masked value is shown after', async () => {
    const steps = spiedSteps();
    const { api } = await renderPayout(jsProfile, steps);
    await confirmWithCode();
    expect(await screen.findByTestId('payout-form')).toBeTruthy();
    expect(api.sendStepUp).toHaveBeenCalledWith('payout_details', undefined);
    expect(api.payoutLink).toHaveBeenCalledWith('p-js', { requestId: 'step-1', code: '246810' });
    await fireEvent.press(screen.getByTestId('payout-otp-send'));
    expect(await screen.findByText('Enter your UPI ID or bank account first.')).toBeTruthy();
    expect(steps.sendPayoutOtp).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('payout-upi-id'), ' ravi@okaxis ');
    await fireEvent.press(screen.getByTestId('payout-otp-send'));
    await fireEvent.changeText(await screen.findByTestId('payout-otp-code'), '123456');
    await waitFor(() => expect(steps.submitPayout).toHaveBeenCalledWith(TOKEN, expect.stringMatching(/^otp-/), '123456', { method: 'upi', upiId: 'ravi@okaxis' }));
    expect(await screen.findByTestId('payout-done')).toHaveTextContent(/ra•••@okaxis/);
    expect(screen.queryByText('ravi@okaxis')).toBeNull();
  });

  it('a business owner can give a bank account and IFSC instead', async () => {
    const { steps } = await renderPayout(bizProfile);
    await confirmWithCode();
    await screen.findByTestId('payout-form');
    await fireEvent.press(screen.getByText('Bank account'));
    await fireEvent.changeText(screen.getByTestId('payout-account'), '1234 5678 4321');
    await fireEvent.changeText(screen.getByTestId('payout-ifsc'), 'hdfc0001234');
    await fireEvent.press(screen.getByTestId('payout-otp-send'));
    await fireEvent.changeText(await screen.findByTestId('payout-otp-code'), '654321');
    await waitFor(() => expect(steps.submitPayout).toHaveBeenCalledWith(TOKEN, expect.any(String), '654321', { method: 'bank', accountNumber: '123456784321', ifsc: 'HDFC0001234' }));
  });

  it('6 Dec (v3): a partner changes his UPI ID here, told about the 48-hour wait; a branch manager cannot add the business refund details', async () => {
    const first = await renderPayout(refProfile);
    await confirmWithCode();
    expect(await screen.findByTestId('payout-form')).toBeTruthy();
    expect(screen.getByTestId('payout-partner-rule')).toHaveTextContent(/48 hours/);
    expect(first.api.payoutLink).toHaveBeenCalledWith('p-ref', expect.objectContaining({ code: '246810' }));
    first.unmount();
    const branch = await renderPayout({ ...bizProfile, businessRole: 'manager', branchName: 'Jayanagar' } as ProfileSummary);
    expect(await screen.findByTestId('payout-owner-only')).toBeTruthy();
    expect(branch.api.payoutLink).not.toHaveBeenCalled();
  });

  describe('partner test (21 Dec 2026): someone holding his unlocked phone', () => {
    it('sees no page and gets no link until the code is given', async () => {
      const { api } = await renderPayout(refProfile);
      expect(await screen.findByTestId('payout-confirm')).toHaveTextContent(/confirm it is you/i);
      expect(screen.queryByTestId('payout-form')).toBeNull();
      expect(api.payoutLink).not.toHaveBeenCalled();
    });

    it('PIN sign-in: the PIN opens the page (no code is sent); a wrong PIN shows the error and no page', async () => {
      let calls = 0;
      const payoutLink = jest.fn(async () => {
        calls += 1;
        if (calls === 1) throw new ApiError({ status: 400, messages: ['Wrong PIN'], body: { code: 'PIN_INVALID' } });
        return { url: `https://app.test/p/payout/${TOKEN}` };
      });
      const { api } = await renderPayout(refProfile, spiedSteps(), { config: pinConfig, payoutLink });
      await fireEvent.changeText(await screen.findByTestId('payout-stepup-pin'), '1111');
      await fireEvent.press(screen.getByTestId('payout-stepup-pin-confirm'));
      expect(await screen.findByTestId('payout-stepup-error')).toBeTruthy();
      expect(screen.queryByTestId('payout-form')).toBeNull();
      await fireEvent.changeText(screen.getByTestId('payout-stepup-pin'), '4826');
      await fireEvent.press(screen.getByTestId('payout-stepup-pin-confirm'));
      expect(await screen.findByTestId('payout-form')).toBeTruthy();
      expect(payoutLink).toHaveBeenLastCalledWith('p-ref', { requestId: PIN_PROOF, code: '4826' });
      expect(api.sendStepUp).not.toHaveBeenCalled();
    });

    it('a page that fails to open asks for the PIN or code again (the server used it up)', async () => {
      const steps = spiedSteps();
      steps.payoutDetails.mockRejectedValueOnce(new Error('offline'));
      await renderPayout(refProfile, steps);
      await confirmWithCode();
      await fireEvent.press(await screen.findByTestId('payout-retry'));
      expect(await screen.findByTestId('payout-confirm')).toBeTruthy();
    });
  });
});
