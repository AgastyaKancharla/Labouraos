import { screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import { kiran, renderWithApp } from '@/test/render';
import { placement, routeTable } from '@/test/selling-fixtures';
import PaidScreen from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
beforeEach(() => (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'pl-1' }));

describe('FA15q Paid: details shared', () => {
  it('waits for the bank — nothing is shared before payment is confirmed', async () => {
    const { route } = routeTable({ '/screens/field-selling/placements/pl-1': placement() });
    await renderWithApp(<PaidScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('waiting-bank'));
    expect(screen.getByTestId('waiting-bank')).toHaveTextContent(/Waiting for the bank · ₹10,030.*screenshot is not proof/);
    expect(screen.getAllByText('After payment').length).toBe(4);
  });

  it('once the bank confirms: details shared, joining date told, invoice, joining calls; next role', async () => {
    const { route } = routeTable({
      '/screens/field-selling/placements/pl-1': placement({ status: 'confirmed', paidAt: '2026-11-11T07:01:00Z', paymentConfirmedAt: '2026-11-11T07:01:00Z', invoiceCode: 'INV-1' }),
    });
    await renderWithApp(<PaidScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('paid'));
    expect(screen.getByTestId('paid')).toHaveTextContent('Payment received · ₹10,030confirmed by the bank 12:31 PM');
    expect(screen.getByText('Manjunath’s full details shared with Shankar')).toBeTruthy();
    expect(screen.getByText('Manjunath told: joining Mon 16 Nov, address, contact')).toBeTruthy();
    expect(screen.getByTestId('next-role')).toHaveTextContent('Kitchen helper next');
  });

  it('4 Dec 2026: a ₹499 first hire covered by the earlier ₹499 says so — no "confirmed by the bank", no invoice step', async () => {
    const { route } = routeTable({
      '/screens/field-selling/placements/pl-1': placement({ status: 'confirmed', paidAt: '2026-12-04T18:25:00Z', paymentConfirmedAt: '2026-12-04T18:25:00Z', totalPaise: 49900, coveredByFirstHire: true, noGuarantee: true }),
    });
    await renderWithApp(<PaidScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('paid'));
    expect(screen.getByTestId('paid')).toHaveTextContent(/Covered by the ₹499 first hire/);
    expect(screen.getByTestId('paid')).not.toHaveTextContent(/confirmed by the bank/);
    expect(screen.queryByText(/GST invoice/)).toBeNull();
    // No message went to the owner for a covered hire: the details are on the owner's fee page.
    expect(screen.getByText('On the owner’s fee page')).toBeTruthy();
  });
});
