import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import { kiran, renderWithApp } from '@/test/render';
import { routeTable, seekerStatus as status } from '@/test/selling-fixtures';
import SeekerProgress from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('FA10c Following the registration', () => {
  it('stuck at payment: resend continues from Payment, or a payment-only link goes to another number', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'js-uuid' });
    const { route, calls } = routeTable({
      '/screens/call-registration/job-seekers/js-uuid': status({
        stage: 'in_progress', nextStep: 'payment', registrationLinkExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        steps: { phone: { state: 'done' }, consent: { state: 'done' }, selfie: { state: 'done' }, idCheck: { state: 'done' }, payment: { state: 'stuck', reason: 'UPI failed twice' } },
        consent: { requiredGiven: 5, requiredTotal: 5, promotions: false },
      }),
      'POST /job-seekers/js-uuid/payment-only-link': { expiresAt: '' },
    });
    await renderWithApp(<SeekerProgress />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('seeker-banner'));
    expect(screen.getByTestId('seeker-banner')).toHaveTextContent('✓ Link sent · valid 48 hours');
    expect(screen.getByTestId('step-payment')).toHaveTextContent(/Stuck: UPI failed twice/);
    expect(screen.getByTestId('step-consent')).toHaveTextContent(/All 5 of 5 required given · offers and news: No/);
    expect(screen.getByTestId('send-link')).toHaveTextContent(/^Resend link — continues from PaymentSend on WhatsAppSend by SMS$/);
    await fireEvent.press(screen.getByTestId('other-payer'));
    await fireEvent.changeText(screen.getByTestId('payer-mobile'), '9900011122');
    await fireEvent.press(screen.getByTestId('send-payment-link-whatsapp'));
    await waitFor(() => expect(calls).toContainEqual({ method: 'POST', path: '/job-seekers/js-uuid/payment-only-link', body: { phone: '9900011122', channel: 'whatsapp' } }));
  });

  // 4 Dec 2026 (design §3): the field agent can explain a partly verified Aadhaar to him.
  it('a partly verified Aadhaar: the status on the ID step, why (both names), the likely cause and what to tell him', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'js-uuid' });
    const partlyVerified = {
      status: 'Aadhaar partly verified · waiting for Team Lead',
      reason: 'The Aadhaar is genuine (checked with UIDAI) and he is 18 or over. But the name on it, Manoj Kumar Shetty, is different from the name registered, Manoj Shety. A Team Lead will compare the photo and details today.',
      hint: 'Looks like a spelling difference',
      tellHim: "Your Aadhaar is fine. Our team is checking that the name is yours, because it is written differently. We'll call you once it's done. If your name is spelt differently, we'll use the name on your Aadhaar.",
    };
    const { route } = routeTable({
      '/screens/call-registration/job-seekers/js-uuid': status({
        stage: 'paid_waiting_id', nextStep: 'id_check', registrationLinkExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        steps: { phone: { state: 'done' }, consent: { state: 'done' }, selfie: { state: 'done' }, payment: { state: 'done' }, idCheck: { state: 'in_progress', reason: partlyVerified.status, partlyVerified } },
        consent: { requiredGiven: 5, requiredTotal: 5, promotions: false },
      }),
    });
    await renderWithApp(<SeekerProgress />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('partly-verified'));
    expect(screen.getByTestId('step-idCheck')).toHaveTextContent(/Aadhaar partly verified · waiting for Team Lead/);
    expect(screen.getByTestId('step-idCheck')).not.toHaveTextContent(/Photo of his ID card/);
    expect(screen.getByTestId('partly-verified-status')).toHaveTextContent(/the name on it, Manoj Kumar Shetty, is different from the name registered, Manoj Shety/);
    expect(screen.getByTestId('partly-verified-hint')).toHaveTextContent('Likely cause: Looks like a spelling difference');
    expect(screen.getByTestId('partly-verified-tell')).toHaveTextContent(/^What to tell them: “Your Aadhaar is fine\./);
    expect(screen.queryByTestId('partly-verified-another-id')).toBeNull();
  });

  it('3 Dec: before sending, says the link goes on WhatsApp with SMS as backup', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'js-uuid' });
    const { route } = routeTable({
      '/screens/call-registration/job-seekers/js-uuid': status({ stage: 'registered', nextStep: 'consent', registrationLinkExpiresAt: null }),
    });
    await renderWithApp(<SeekerProgress />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByText(/One link on WhatsApp, with SMS as backup, valid 48 hours\./));
    await fireEvent.press(screen.getByTestId('preview'));
    expect(screen.getByTestId('preview-card')).toHaveTextContent(/^One link, on WhatsApp with SMS as backup\./);
    expect(screen.queryByText(/One SMS/)).toBeNull();
  });
});
