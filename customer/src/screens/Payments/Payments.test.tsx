import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { PIN_PROOF, type PaymentsView } from '@/api/types';
import { account, bizProfile, jsProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Payments from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const view = (over: Partial<PaymentsView> = {}): PaymentsView => ({
  due: [],
  paid: [{ id: 'pay-1', kind: 'job_seeker_fee', amountPaise: 49_900, paidAt: '2026-12-01T06:00:00Z', method: 'upi', referenceLast4: '4821', receiptUrl: 'https://app.test/r/1', invoiceUrl: null }],
  refunds: [{ id: 'rf-1', amountPaise: 49_900, status: 'approved', dueBy: '2026-12-20', paidAt: null, referenceLast4: null }],
  payoutDetails: { type: 'upi', masked: 'ra•••@okaxis' },
  ...over,
});

describe('Payments (app v3)', () => {
  it('job seeker: paid with receipt, refund with its date, payout details masked, as a tab', async () => {
    await renderWithApp(<Payments />, { api: fakeApi({ payments: async () => view() }), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('payments-paid-pay-1')).toHaveTextContent(/Registration fee/);
    expect(screen.getByTestId('payments-paid-pay-1')).toHaveTextContent(/₹499/);
    expect(screen.getByTestId('payments-paid-pay-1')).toHaveTextContent(/ref. ending 4821/);
    expect(screen.getByTestId('payments-hero')).toHaveTextContent('₹499 paid');
    await fireEvent.press(screen.getByTestId('payments-paid-pay-1'));
    expect(router.push).toHaveBeenCalledWith('/receipt?paymentId=pay-1');
    expect(screen.getByTestId('payments-refund-rf-1')).toHaveTextContent(/Expected by/);
    expect(screen.getByTestId('payments-payout-saved')).toHaveTextContent('UPI · ra•••@okaxis');
    expect(screen.getByTestId('tab-bar-payments')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('payments-payout-change'));
    expect(router.push).toHaveBeenCalledWith('/payout');
  });

  it('21 Dec 2026: after a hit that ended the refund, the top says so (no "or full refund")', async () => {
    const home = runningJsHome({ guarantee: { status: 'running', refundApplies: false, day: 4, totalDays: 30, endsOn: '2026-12-24', hits: 1, maxHits: 3 }, refund: { status: 'not_eligible', dueOn: null, amountPaise: 49_900, upiRef: null } });
    await renderWithApp(<Payments />, { api: fakeApi({ payments: async () => view({ refunds: [] }), home: async () => home }), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('payments-hero-refund-ended')).toHaveTextContent('Your 30 days run until Thu 24 Dec 2026. Your ₹499 refund no longer applies.');
    expect(screen.getByTestId('payments-hero')).not.toHaveTextContent(/or full refund/);
  });

  it('21 Dec 2026: a ₹499 he says he paid shows "Checking your payment", never "Pay now"', async () => {
    await renderWithApp(<Payments />, {
      api: fakeApi({ payments: async () => view({ paid: [], refunds: [], due: [{ id: 'd-js', kind: 'job_seeker_fee', amountPaise: 49_900, label: 'PAY-1', payPageToken: 'ppt', checking: true }] }) }),
      account: account({ profiles: [jsProfile] }),
      activeProfileId: jsProfile.id,
    });
    expect(await screen.findByTestId('payments-checking-d-js')).toHaveTextContent(/Checking your payment/);
    expect(screen.queryByTestId('payments-pay-d-js')).toBeNull();
    await fireEvent.press(screen.getByTestId('payments-see-d-js'));
    expect(router.push).toHaveBeenCalledWith('/verify/registration?profileId=p-js');
  });

  it('business owner: the first hire due opens First hire', async () => {
    await renderWithApp(<Payments />, {
      api: fakeApi({ payments: async () => view({ due: [{ id: 'd-1', kind: 'first_hire', amountPaise: 49_900, label: 'First hire', payPageToken: null }], paid: [], refunds: [] }) }),
      account: account({ profiles: [bizProfile] }),
      activeProfileId: bizProfile.id,
    });
    await fireEvent.press(await screen.findByTestId('payments-pay-d-1'));
    expect(router.push).toHaveBeenCalledWith('/first-hire');
    expect(screen.queryByTestId('tab-bar-payments')).toBeNull();
  });

  it.each([
    ['job seeker', jsProfile],
    ['business owner', bizProfile],
  ])('21 Dec 2026: a change still waiting is cancelled with the PIN (PIN sign-in): %s', async (_who, profile) => {
    const pinConfig = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const });
    let cancelled = false;
    const api = fakeApi({
      config: pinConfig,
      payments: async () =>
        cancelled ? view({ payoutDetails: { type: 'upi', masked: 'ol••@ybl', changeCancellable: false } }) : view({ payoutDetails: { type: 'upi', masked: 'ne••@ybl', activeFrom: '2099-01-01T00:00:00Z', changeCancellable: true } }),
      cancelPayoutChange: jest.fn(async () => {
        cancelled = true;
        return { type: 'upi' as const, masked: 'ol••@ybl' };
      }),
    });
    await renderWithApp(<Payments />, { api, account: account({ profiles: [profile] }), activeProfileId: profile.id });
    await fireEvent.press(await screen.findByTestId('payments-cancel-change'));
    await fireEvent.changeText(await screen.findByTestId('payments-cancel-change-otp-pin'), '4826');
    await fireEvent.press(screen.getByTestId('payments-cancel-change-otp-pin-confirm'));
    expect(await screen.findByTestId('payments-cancel-change-done')).toHaveTextContent(/ol••@ybl/);
    expect(api.cancelPayoutChange).toHaveBeenCalledWith(profile.id, { requestId: PIN_PROOF, code: '4826' });
    expect(api.sendStepUp).not.toHaveBeenCalled();
    expect(await screen.findByTestId('payments-payout-saved')).toHaveTextContent(/ol••@ybl/);
  });
});
