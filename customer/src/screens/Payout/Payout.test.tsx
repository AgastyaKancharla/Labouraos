import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { account, bizProfile, jsProfile, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { mockStepsApi } from '@/verify/mockSteps';
import type { StepsApi } from '@/verify/stepsApi';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import type { ProfileSummary } from '@/api/types';
import PayoutScreen from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const TOKEN = 'payouttoken0000001';

function spiedSteps(): jest.Mocked<StepsApi> {
  const steps = mockStepsApi(0);
  for (const key of Object.keys(steps) as (keyof StepsApi)[]) jest.spyOn(steps, key);
  return steps as jest.Mocked<StepsApi>;
}

async function renderPayout(profile: ProfileSummary, steps: StepsApi = spiedSteps()) {
  const api = fakeApi({ payoutLink: jest.fn(async () => ({ url: `https://app.test/p/payout/${TOKEN}` })) });
  const view = await renderWithApp(
    <StepsApiProvider api={steps}>
      <PayoutScreen />
    </StepsApiProvider>,
    { api, account: account({ profiles: [profile] }), activeProfileId: profile.id },
  );
  return { ...view, steps };
}

/** 3 Dec 2026 (launch list item 28): where Laboura sends a job seeker's or business owner's money. */
describe('Payout details in the app', () => {
  it('a job seeker adds a UPI ID; the code is sent only once it is valid, and only the masked value is shown after', async () => {
    const steps = spiedSteps();
    const { api } = await renderPayout(jsProfile, steps);
    expect(await screen.findByTestId('payout-form')).toBeTruthy();
    expect(api.payoutLink).toHaveBeenCalledWith('p-js');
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
    expect(await screen.findByTestId('payout-form')).toBeTruthy();
    expect(screen.getByTestId('payout-partner-rule')).toHaveTextContent(/48 hours/);
    expect(first.api.payoutLink).toHaveBeenCalledWith('p-ref');
    first.unmount();
    const branch = await renderPayout({ ...bizProfile, businessRole: 'manager', branchName: 'Jayanagar' } as ProfileSummary);
    expect(await screen.findByTestId('payout-owner-only')).toBeTruthy();
    expect(branch.api.payoutLink).not.toHaveBeenCalled();
  });
});
