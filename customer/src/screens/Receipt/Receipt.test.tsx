import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { PaymentsView } from '@/api/types';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Receipt from '../../../app/(app)/receipt';
import { rupeesExact, rupeesInWords } from './receipt';

jest.mock('expo-router', () => ({
  ...require('@/test/expo-router-mock'),
  useLocalSearchParams: () => ({ paymentId: 'pay-1' }),
}));

const view: PaymentsView = {
  due: [],
  paid: [{ id: 'pay-1', kind: 'job_seeker_fee', amountPaise: 49_900, paidAt: '2026-12-03T18:35:00Z', method: 'upi', referenceLast4: '3041', receiptUrl: null, invoiceUrl: null, code: 'PAY-00013' }],
  refunds: [],
  payoutDetails: null,
};

describe('Receipt (7 Dec 2026)', () => {
  it('writes amounts in Indian words', () => {
    expect(rupeesInWords(49_900)).toBe('Rupees Four Hundred Ninety-Nine only');
    expect(rupeesInWords(1_250_000)).toBe('Rupees Twelve Thousand Five Hundred only');
    expect(rupeesExact(49_900)).toBe('₹499.00');
  });

  it('shows only what the payment record holds and makes a PDF', async () => {
    await renderWithApp(<Receipt />, {
      api: fakeApi({ payments: async () => view, profileDetails: async () => ({ profileId: jsProfile.id, kind: 'job_seeker', code: 'JS-1234', canEdit: true, values: { name: 'Ravi Kumar' }, locked: {} }) as never }),
      account: account({ profiles: [jsProfile] }),
      activeProfileId: jsProfile.id,
    });
    expect(await screen.findByTestId('receipt-amount')).toHaveTextContent('₹499.00');
    expect(screen.getByText('Laboura Private Limited')).toBeTruthy();
    expect(screen.getByTestId('receipt-no')).toHaveTextContent(/PAY-00013/);
    expect(screen.getByTestId('receipt-from')).toHaveTextContent(/Ravi Kumar/);
    expect(screen.getByTestId('receipt-method')).toHaveTextContent(/UPI/);
    expect(screen.getByTestId('receipt-ref')).toHaveTextContent(/3041/);
    expect(screen.getByTestId('receipt-gst')).toHaveTextContent(/Not charged/);
    await fireEvent.press(screen.getByTestId('receipt-download'));
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalled());
    const html = (Print.printToFileAsync as jest.Mock).mock.calls.pop()?.[0].html as string;
    expect(html).toContain('Laboura Private Limited');
    expect(html).toContain('₹499.00');
  });

  it('paid interviews on: an interview fee with GST inside it, and nothing of the old promise', async () => {
    const paid = [{ ...view.paid[0]!, method: 'upi_direct' }];
    await renderWithApp(<Receipt />, {
      api: fakeApi({ payments: async () => ({ ...view, paid }), config: async () => ({ ...(await fakeApi({}).config()), appInterviews: true }) }),
      account: account({ profiles: [jsProfile] }),
      activeProfileId: jsProfile.id,
    });
    await waitFor(() => expect(screen.getByTestId('receipt-for')).toHaveTextContent(/Interview fee, for up to 3 interviews/));
    expect(screen.getByTestId('receipt-method')).toHaveTextContent(/UPI$/);
    expect(screen.getByTestId('receipt-gst')).toHaveTextContent(/Included in the fee/);
    expect(screen.queryByText(/30-day|Registration fee|registration fee/)).toBeNull();
    await fireEvent.press(screen.getByTestId('receipt-download'));
    await waitFor(() => expect(Print.printToFileAsync).toHaveBeenCalled());
    const html = (Print.printToFileAsync as jest.Mock).mock.calls.pop()?.[0].html as string;
    expect(html).toContain('Interview fee, for up to 3 interviews');
    expect(html).not.toMatch(/30-day|egistration fee|UPI_DIRECT/);
  });

  it('says so when the payment is not in the list', async () => {
    await renderWithApp(<Receipt />, { api: fakeApi({ payments: async () => ({ ...view, paid: [] }) }), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('receipt-not-found')).toBeTruthy();
  });
});
