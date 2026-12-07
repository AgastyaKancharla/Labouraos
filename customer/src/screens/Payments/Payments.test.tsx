import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { PaymentsView } from '@/api/types';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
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
});
