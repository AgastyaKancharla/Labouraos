import { act, fireEvent, screen } from '@testing-library/react-native';
import type { FirstHireStatus } from '@/api/types';
import { account, bizProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import FirstHire from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const status = (over: Partial<FirstHireStatus> = {}): FirstHireStatus => ({
  businessCode: 'BZ-0318',
  required: true,
  agreementSigned: true,
  agreementVersion: '1.4',
  plan: 'starter',
  planLocked: false,
  firstHireFeePaise: 49_900,
  laterHireFeePercent: 15,
  gstPercent: 0,
  paid: false,
  paidAt: null,
  paidOutside: false,
  payment: null,
  refund: { days: 15, turnDowns: 2, after: null },
  guarantee: { windowDays: 60, freeReplacements: 2, searchDays: 15 },
  firstPlacement: null,
  ...over,
});

/** The ₹499 first hire (owner, 1–2 Dec 2026). */
describe('First hire', () => {
  const signedIn = { account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' };

  it('says the company policy and shows both choices with what each gives', async () => {
    const api = fakeApi({ firstHire: jest.fn(async () => status()) });
    await renderWithApp(<FirstHire />, { api, ...signedIn });
    expect(await screen.findByTestId('first-hire-policy')).toHaveTextContent(/As per company policy, your first hire is ₹499/);
    const starter = screen.getByTestId('first-hire-plan-starter-selected');
    expect(starter).toHaveTextContent(/No replacement, and no refund once the person is given/);
    const guarantee = screen.getByTestId('first-hire-plan-guarantee');
    expect(guarantee).toHaveTextContent(/15% of the first month’s salary/);
    expect(guarantee).toHaveTextContent(/An ID-verified person/);
    expect(guarantee).toHaveTextContent(/Up to 2 free replacements if they leave within 60 days/);
    expect(guarantee).toHaveTextContent(/Pay ₹499 now; it counts toward the fee/);
    expect(screen.getByTestId('first-hire-example')).toHaveTextContent('Example: salary ₹15,000 → ₹2,250 in all (₹499 now + ₹1,751 when you select).');
    // No GST while Laboura is not GST-registered, and no police check offered for now.
    expect(screen.queryByText(/GST/)).toBeNull();
    expect(screen.queryByText(/police/i)).toBeNull();
  });

  it('21 Dec 2026: another business at the same address: the ₹499 waits for our team, 15% can still be chosen and paid', async () => {
    const api = fakeApi({
      firstHire: jest.fn(async () => status({ heldForReview: true })),
      chooseFirstHirePlan: jest.fn(async () => status({ plan: 'guarantee', heldForReview: true })),
    });
    await renderWithApp(<FirstHire />, { api, ...signedIn });
    expect(await screen.findByTestId('first-hire-held')).toHaveTextContent(
      'Another business is registered at this address, so our team checks it before the ₹499 first hire. You can choose 15% with the guarantee now, or wait for our call.',
    );
    expect(screen.queryByTestId('first-hire-pay')).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('first-hire-plan-guarantee')));
    expect(api.chooseFirstHirePlan).toHaveBeenCalledWith('p-biz', 'guarantee');
    expect(await screen.findByTestId('first-hire-pay')).toBeTruthy();
    expect(screen.queryByTestId('first-hire-held')).toBeNull();
  });

  it('choosing 15% asks the server; paying shows the UPI QR', async () => {
    const api = fakeApi({
      firstHire: jest.fn(async () => status()),
      chooseFirstHirePlan: jest.fn(async () => status({ plan: 'guarantee' })),
      payFirstHire: jest.fn(async () =>
        status({ plan: 'guarantee', payment: { code: 'PAY-1', status: 'pending', amountPaise: 49_900, upiUri: 'upi://pay?x', qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"/>' } }),
      ),
    });
    await renderWithApp(<FirstHire />, { api, ...signedIn });
    await act(async () => fireEvent.press(await screen.findByTestId('first-hire-plan-guarantee')));
    expect(api.chooseFirstHirePlan).toHaveBeenCalledWith('p-biz', 'guarantee');
    await screen.findByTestId('first-hire-plan-guarantee-selected');
    await act(async () => fireEvent.press(screen.getByTestId('first-hire-pay')));
    expect(api.payFirstHire).toHaveBeenCalledWith('p-biz');
    expect(await screen.findByTestId('first-hire-qr')).toHaveTextContent(/Scan to pay ₹499/);
  });

  it('before signing, the agreement comes first', async () => {
    const api = fakeApi({ firstHire: jest.fn(async () => status({ agreementSigned: false, required: false })) });
    await renderWithApp(<FirstHire />, { api, ...signedIn });
    expect(await screen.findByTestId('first-hire-sign-first')).toHaveTextContent(/Sign the agreement first, then pay ₹499\./);
    expect(screen.queryByTestId('first-hire-pay')).toBeNull();
  });

  it('once paid: the date, what happens next and the refund promise', async () => {
    const api = fakeApi({ firstHire: jest.fn(async () => status({ paid: true, paidAt: '2026-12-02T06:00:00Z', refund: { days: 15, turnDowns: 2, after: '2026-12-17T06:00:00Z' } })) });
    await renderWithApp(<FirstHire />, { api, ...signedIn });
    const paid = await screen.findByTestId('first-hire-paid');
    expect(paid).toHaveTextContent(/₹499 paid on/);
    expect(paid).toHaveTextContent(/send suitable profiles on WhatsApp/);
    expect(paid).toHaveTextContent(/you get the full ₹499 back/);
  });

  it('a manager can look but not choose or pay', async () => {
    const api = fakeApi({ firstHire: jest.fn(async () => status()) });
    await renderWithApp(<FirstHire />, { api, account: account({ profiles: [{ ...bizProfile, businessRole: 'manager' }] }), activeProfileId: 'p-biz' });
    expect(await screen.findByTestId('first-hire-owner-only')).toBeTruthy();
    expect(screen.queryByTestId('first-hire-pay')).toBeNull();
  });
});
