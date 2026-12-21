import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { account, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { earningsAnswer } from '@/test/v3bFixtures';
import Earnings from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('Earnings (v3, 6 Dec 2026)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('big numbers, one line per person, where the money goes and Change UPI ID', async () => {
    const api = fakeApi({ earnings: jest.fn(async () => earningsAnswer()) });
    await renderWithApp(<Earnings />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('earn-due')).toHaveTextContent(/₹150/);
    expect(screen.getByTestId('earn-paid')).toHaveTextContent(/₹300/);
    expect(screen.getByTestId('earn-line-0')).toHaveTextContent(/Suma joined a job.*₹150/);
    expect(screen.getByTestId('earn-line-0')).toHaveTextContent(/UPI ref …4821/);
    expect(screen.getByTestId('earn-line-1')).toHaveTextContent(/Due/);
    expect(screen.getByTestId('earn-payout-masked')).toHaveTextContent('te••@okaxis');
    expect(screen.getByTestId('earn-payout')).toHaveTextContent(/48 hours/);
    expect(screen.queryByTestId('earn-tax')).toBeNull();
    await fireEvent.press(screen.getByTestId('earn-change'));
    expect(router.push).toHaveBeenCalledWith('/payout');
  });

  it('the tax note names the real ₹20,000 limit; no UPI yet says to add one', async () => {
    const api = fakeApi({ earnings: jest.fn(async () => earningsAnswer({ paidThisYearPaise: 1_650_000, payoutDetails: null, changePendingUntil: '2026-12-08T05:00:00Z' })) });
    await renderWithApp(<Earnings />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('earn-tax')).toHaveTextContent(/earned ₹16,500 this year.*crosses ₹20,000/);
    expect(screen.getByTestId('earn-payout-missing')).toBeTruthy();
    expect(screen.getByTestId('earn-change')).toHaveTextContent('Add UPI ID');
    expect(screen.getByTestId('earn-change-pending')).toBeTruthy();
  });

  it('a payout the bank refused stays with its amount: "Payment failed — check your UPI details" (21 Dec 2026)', async () => {
    const api = fakeApi({
      earnings: jest.fn(async () =>
        earningsAnswer({
          duePaise: 0,
          failedPaise: 15_000,
          lines: [{ firstName: 'Imran', joinedOn: '2026-12-04', amountPaise: 15_000, status: 'failed', paidAt: null, referenceLast4: null }],
        }),
      ),
    });
    await renderWithApp(<Earnings />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('earn-failed')).toHaveTextContent(/Payment failed — check your UPI details\. ₹150 could not be paid/);
    expect(screen.getByTestId('earn-line-0')).toHaveTextContent(/Imran joined a job.*Payment failed.*₹150/);
    expect(screen.getByTestId('earn-due')).toHaveTextContent(/₹0/);
  });

  it('no failed payout: no failure banner', async () => {
    const api = fakeApi({ earnings: jest.fn(async () => earningsAnswer()) });
    await renderWithApp(<Earnings />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('earn-due')).toBeTruthy();
    expect(screen.queryByTestId('earn-failed')).toBeNull();
  });

  it('partner test (21 Dec 2026): a change in its 48-hour wait is cancelled with the PIN or a code; the earlier UPI ID is used again', async () => {
    let cancelled = false;
    const api = fakeApi({
      earnings: jest.fn(async () =>
        cancelled
          ? earningsAnswer({ payoutDetails: { type: 'upi', masked: 'pr••@okaxis' }, changePendingUntil: null, changeCancellable: false })
          : earningsAnswer({ payoutDetails: { type: 'upi', masked: 'th••@ybl' }, changePendingUntil: '2026-12-23T10:00:00Z', changeCancellable: true }),
      ),
      cancelPayoutChange: jest.fn(async () => {
        cancelled = true;
        return { type: 'upi' as const, masked: 'pr••@okaxis' };
      }),
    });
    await renderWithApp(<Earnings />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('earn-change-pending')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('earn-cancel-change'));
    expect(screen.getByTestId('earn-cancel-change-confirm')).toHaveTextContent(/Did you not make this change\?/);
    expect(api.cancelPayoutChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('earn-cancel-change-otp-send'));
    expect(api.sendStepUp).toHaveBeenCalledWith('payout_details', undefined);
    await fireEvent.changeText(await screen.findByTestId('earn-cancel-change-otp-code'), '135790');
    expect(await screen.findByTestId('earn-cancel-change-done')).toHaveTextContent(/Change cancelled\. We send your money to pr••@okaxis again\./);
    expect(api.cancelPayoutChange).toHaveBeenCalledWith('p-ref', { requestId: 'step-1', code: '135790' });
    expect(await screen.findByTestId('earn-payout-masked')).toHaveTextContent('pr••@okaxis');
    expect(screen.queryByTestId('earn-change-pending')).toBeNull();
  });

  it('"Keep the change" closes the box', async () => {
    const api = fakeApi({ earnings: jest.fn(async () => earningsAnswer({ changePendingUntil: '2026-12-23T10:00:00Z', changeCancellable: true })) });
    await renderWithApp(<Earnings />, { api, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    await fireEvent.press(await screen.findByTestId('earn-cancel-change'));
    await fireEvent.press(screen.getByTestId('earn-cancel-change-keep'));
    expect(screen.getByTestId('earn-cancel-change')).toBeTruthy();
  });

  it('nothing to cancel: no "Cancel this change" button', async () => {
    const plain = fakeApi({ earnings: jest.fn(async () => earningsAnswer()) });
    await renderWithApp(<Earnings />, { api: plain, account: account({ profiles: [refProfile] }), activeProfileId: 'p-ref' });
    expect(await screen.findByTestId('earn-due')).toBeTruthy();
    expect(screen.queryByTestId('earn-cancel-change')).toBeNull();
  });
});
