import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import type { PaymentsView, ProfileSummary } from '@/api/types';
import { openSecureSheet } from '@/sheet/openSheet';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizProfile, jsProfile, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Q1Payment from '../screens/Q1Payment';
import { mockStepsApi } from '@/verify/mockSteps';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import { V2Provider } from '../store';
import LiveQ1Payment, { paidLine, refundWords } from './LiveQ1Payment';
import { paymentWords } from './paymentWords';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('@/sheet/openSheet', () => ({ openSecureSheet: jest.fn(async () => 'closed') }));

const view = (over: Partial<PaymentsView> = {}): PaymentsView => ({ due: [], paid: [], refunds: [], payoutDetails: null, ...over });
const paidRow = (over: Partial<PaymentsView['paid'][number]> = {}): PaymentsView['paid'][number] => ({
  id: 'pay-1', kind: 'job_seeker_fee', amountPaise: 49_900, paidAt: '2026-12-01T06:00:00Z', method: 'upi', referenceLast4: '4821', receiptUrl: 'https://app.test/r/1', invoiceUrl: null, ...over,
});

async function draw(profile: ProfileSummary, payments: () => Promise<PaymentsView>, profiles: ProfileSummary[] = [profile], activeProfileId = profile.id, over: Parameters<typeof fakeApi>[0] = {}) {
  searchParams.current = profile.kind === 'job_seeker' ? {} : { for: profile.kind };
  const api = fakeApi({ payments, ...over });
  await renderWithApp(<V2Provider><LiveQ1Payment /></V2Provider>, { api, account: account({ profiles }), activeProfileId });
  return api;
}

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected "My payments" (LiveQ1Payment)', () => {
  it('while the server sends codes, the person saves here where a refund goes', async () => {
    const steps = mockStepsApi(0);
    const submit = jest.spyOn(steps, 'submitPayout');
    const config = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const, pinNeedsCode: true });
    const api = fakeApi({ config, payments: jest.fn(async () => view({})), payoutLink: jest.fn(async () => ({ url: 'https://app.test/p/payout/payouttoken0000001' })) });
    searchParams.current = {};
    await renderWithApp(<StepsApiProvider api={steps}><V2Provider><LiveQ1Payment /></V2Provider></StepsApiProvider>, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await fireEvent.press(await screen.findByTestId('payout-open'));
    expect(screen.getByTestId('q1-payout')).toHaveTextContent('Not added yetAdd it here, so a refund can reach you.');
    await fireEvent.changeText(screen.getByTestId('payout-upi'), 'ravi@okaxis');
    await fireEvent.press(screen.getByTestId('payout-send'));
    submit.mockRejectedValueOnce(new ApiError({ status: 400, messages: ['Invalid or expired OTP code'], body: { statusCode: 400, message: 'Invalid or expired OTP code' } }));
    await fireEvent.changeText(await screen.findByTestId('payout-code'), '000000');
    await fireEvent.press(screen.getByTestId('payout-save'));
    await waitFor(() => expect(screen.getByTestId('payout-code').props.value).toBe(''));
    await fireEvent.changeText(screen.getByTestId('payout-code'), '123456');
    await fireEvent.press(screen.getByTestId('payout-save'));
    await waitFor(() => expect(submit).toHaveBeenCalledWith('payouttoken0000001', expect.any(String), '123456', { method: 'upi', upiId: 'ravi@okaxis' }));
    expect(await screen.findByTestId('payout-saved')).toHaveTextContent(/^Saved: ra•••@okaxis/);
    expect(api.payoutLink).toHaveBeenCalledWith(jsProfile.id);
  });

  it('job seeker: what was paid in rupees, with its receipt; the refund and where it goes; no sample value', async () => {
    const api = await draw(jsProfile, async () =>
      view({
        paid: [paidRow()],
        refunds: [{ id: 'rf-1', amountPaise: 49_900, status: 'approved', dueBy: '2026-12-20', paidAt: null, referenceLast4: null }],
        payoutDetails: { type: 'upi', masked: 'ra•••@okaxis' },
      }),
    );
    const row = await screen.findByTestId('q1-paid-pay-1');
    expect(api.payments).toHaveBeenCalledWith('p-js');
    expect(row).toHaveTextContent(/Interview fee.*1 Dec 2026 · UPI · ref\. ending 4821.*₹499/);
    expect(screen.getByTestId('q1-refund-rf-1')).toHaveTextContent(/₹499.*Expected by 20 Dec 2026.*Being sent/);
    expect(screen.getByTestId('q1-payout')).toHaveTextContent(/UPI · ra•••@okaxis/);
    for (const sample of [/LABOURA PRIVATE LIMITED/, /LB-R-2612/, /3,540/, /588/, /Waiting for your bank/]) expect(screen.queryByText(sample)).toBeNull();
    await fireEvent.press(row);
    expect(router.push).toHaveBeenLastCalledWith('/receipt?paymentId=pay-1');
    expect(api.setLastProfile).not.toHaveBeenCalled();
  });

  it('job seeker with another profile open: his own is opened before the receipt', async () => {
    const api = await draw(jsProfile, async () => view({ paid: [paidRow()] }), [bizProfile, jsProfile], bizProfile.id);
    await fireEvent.press(await screen.findByTestId('q1-paid-pay-1'));
    expect(api.setLastProfile).toHaveBeenCalledWith('p-js');
    expect(router.push).toHaveBeenLastCalledWith('/receipt?paymentId=pay-1');
  });

  it('nothing paid yet says so calmly, with no word about a fee, and "When do I pay?" opens the payment page', async () => {
    await draw(jsProfile, async () => view());
    expect(await screen.findByTestId('q1-paid-none')).toHaveTextContent(/Nothing to pay now.*No payments yet\./);
    expect(screen.queryByText(/₹|\bfee\b/i)).toBeNull();
    expect(screen.queryByTestId('q1-company')).toBeNull();
    expect(screen.getByTestId('q1-fee')).toHaveTextContent('When do I pay?');
    await fireEvent.press(screen.getByTestId('q1-fee'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/P1Pay?for=job_seeker');
  });

  it('business owner: amounts with paise, the receipt and the invoice, and what is due without a way to pay it here', async () => {
    const api = await draw(bizProfile, async () =>
      view({
        due: [{ id: 'd-1', kind: 'placement_fee', amountPaise: 265_500, label: 'PAY-00012', payPageToken: 'secret-token' }],
        paid: [paidRow({ id: 'pay-2', kind: 'first_hire', amountPaise: 58_882, invoiceUrl: 'https://app.test/i/2' })],
      }),
    );
    expect(await screen.findByTestId('q1-due-d-1')).toHaveTextContent(/Hiring fee.*Not paid yet.*₹2,655/);
    expect(api.payments).toHaveBeenCalledWith('p-biz');
    expect(screen.getByTestId('q1-pay-off')).toHaveTextContent('Nothing is paid in the app right now, and nothing is charged.');
    expect(screen.queryByText(/PAY-00012|secret-token/)).toBeNull();
    expect(screen.getByTestId('q1-paid-pay-2')).toHaveTextContent(/First hire fee.*₹588\.82/);
    await fireEvent.press(screen.getByTestId('q1-receipt-pay-2'));
    expect(openSecureSheet).toHaveBeenLastCalledWith('https://app.test/r/1');
    await fireEvent.press(screen.getByTestId('q1-invoice-pay-2'));
    expect(openSecureSheet).toHaveBeenLastCalledWith('https://app.test/i/2');
    expect(openSecureSheet).toHaveBeenCalledTimes(2);
    await fireEvent.press(screen.getByTestId('q1-fee'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/P1Pay?for=business');
  });

  it('a business with no first hire payment is not sent to a first hire fee', async () => {
    await draw(bizProfile, async () => view());
    expect(await screen.findByTestId('q1-paid-none')).toBeTruthy();
    expect(screen.queryByTestId('q1-fee')).toBeNull();
    expect(screen.queryByText(/\bfee\b/i)).toBeNull();
  });

  it('the registered company shows beside a payment, only as the server names it', async () => {
    const company = { legalName: 'Test Company Private Limited', cin: 'U00000KA2026PTC000000', registeredOffice: '1 Test Road', gstin: null, grievanceOfficer: { name: null, phone: null, email: null } };
    const config = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, company });
    await draw(jsProfile, async () => view({ paid: [paidRow()] }), [jsProfile], jsProfile.id, { config });
    expect(await screen.findByTestId('q1-company')).toHaveTextContent(/Paying to.*Registered company.*Test Company Private Limited.*CIN U00000KA2026PTC000000 · 1 Test Road/);
  });

  it('what is due opens the page of that payment; with paying switched on it says so, and nothing is asked from here', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    try {
      const due = [
        { id: 'd-1', kind: 'placement_fee', amountPaise: 265_500, label: 'PAY-00012', payPageToken: 'secret-token' },
        { id: 'd-2', kind: 'first_hire', amountPaise: 58_882, label: 'PAY-00013', payPageToken: 'secret-token-2' },
      ];
      const config = async () => ({ googleSignIn: true, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: true, appPayments: true });
      const api = await draw(bizProfile, async () => view({ due }), [bizProfile], bizProfile.id, { config });
      await waitFor(() => expect(screen.getByTestId('q1-due-d-1')).toHaveTextContent(/Not paid yet · Tap to pay by UPI/));
      expect(screen.queryByTestId('q1-pay-off')).toBeNull();
      await fireEvent.press(screen.getByTestId('q1-due-d-1'));
      expect(router.push).toHaveBeenLastCalledWith('/v2/P1Pay?for=business&pay=d-1');
      await fireEvent.press(screen.getByTestId('q1-due-d-2'));
      expect(router.push).toHaveBeenLastCalledWith('/v2/P1Pay?for=business');
      expect(api.payFirstHire).not.toHaveBeenCalled();
    } finally {
      delete process.env.EXPO_PUBLIC_V2;
    }
  });

  it('a manager is told only the owner sees them, and nothing is asked from the server', async () => {
    const api = await draw({ ...bizProfile, businessRole: 'manager' }, async () => view());
    expect(await screen.findByTestId('q1-owner-only')).toHaveTextContent('Only the owner of the business can see its payments.');
    expect(api.payments).not.toHaveBeenCalled();
  });

  it('a partner is sent to Payouts, and no payments are asked', async () => {
    const api = await draw(refProfile, async () => view());
    await fireEvent.press(await screen.findByTestId('q1-payouts'));
    expect(router.replace).toHaveBeenCalledWith('/v2/R4Payouts');
    expect(api.payments).not.toHaveBeenCalled();
  });

  it('payments that cannot be loaded say so, and can be tried again', async () => {
    const payments = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue(view());
    await draw(jsProfile, payments);
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(screen.queryByText('boom')).toBeNull();
    expect(await screen.findByTestId('q1-paid-none')).toBeTruthy();
    await waitFor(() => expect(payments).toHaveBeenCalledTimes(2));
  });

  it('says each state in plain words', () => {
    expect(paymentWords('something_new')).toBe('Payment to Laboura');
    expect(paidLine({ paidAt: '2026-12-01T06:00:00Z', method: 'bank_transfer', referenceLast4: null })).toBe('1 Dec 2026 · bank transfer');
    // The server's code for a UPI transfer is "upi_direct": the person reads UPI.
    expect(paidLine({ paidAt: '2026-12-01T06:00:00Z', method: 'upi_direct', referenceLast4: '4821' })).toBe('1 Dec 2026 · UPI · ref. ending 4821');
    expect(refundWords({ status: 'paid', dueBy: null, paidAt: '2026-12-21T06:00:00Z', referenceLast4: '77AB' })).toEqual({ pill: 'Paid back', tone: 'green', line: 'Paid on 21 Dec 2026 · ref. ending 77AB' });
    expect(refundWords({ status: 'due', dueBy: null, paidAt: null, referenceLast4: null }).line).toBe('Our team is working on it');
  });
});

describe('the switch in Q1Payment', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('every other build still draws the sample, with no providers', async () => {
    await render(<V2Provider><Q1Payment /></V2Provider>);
    expect(screen.getByTestId('q1-check')).toBeTruthy();
  });

  it('the connected build draws the real payments', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><Q1Payment /></V2Provider>, { api: fakeApi({ payments: async () => view() }), account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('q1-paid-none')).toBeTruthy();
    expect(screen.queryByTestId('q1-check')).toBeNull();
  });
});
