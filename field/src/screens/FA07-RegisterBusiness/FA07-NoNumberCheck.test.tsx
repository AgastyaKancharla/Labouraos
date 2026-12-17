import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { searchParams } from '@/test/expo-router-mock';
import { kiran, renderWithApp } from '@/test/render';
import RegisterBusinessScreen from '.';
import RegisterReferralScreen from '../FA23-RegisterReferral';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/**
 * Owner, 17 Dec 2026: "wherever we are onboarding job seekers, businesses, referral partners, the OTP should be off."
 * With NUMBER_CHECK=off on the server (production) the field forms take the typed mobile as it is: no Send OTP.
 */
const off = { status: 'ok', smsCodes: false, cardPayments: false, noCodeProof: true, noCodeGates: [] as string[], numberCheck: false };

function route(health: unknown) {
  return (url: string) => {
    if (url.endsWith('/health')) return { status: 200, body: health };
    if (url.endsWith('/screens/call-registration/options')) return { status: 200, body: { city: 'Bengaluru', areas: [] } };
    if (url.endsWith('/trades')) return { status: 200, body: [] };
    return undefined;
  };
}

describe('field forms with no number check (NUMBER_CHECK=off, owner 17 Dec 2026)', () => {
  beforeEach(() => {
    searchParams.current = {};
  });

  it('Register a business: the contact mobile has no Send OTP', async () => {
    await renderWithApp(<RegisterBusinessScreen />, { signedInAs: kiran, route: route(off) });
    await fireEvent.changeText(screen.getByTestId('fa07-mobile'), '9900054321');
    await waitFor(() => expect(screen.queryByTestId('fa07-mobile-send')).toBeNull());
  });

  it('Register a business: with the check on, Send OTP is still there', async () => {
    await renderWithApp(<RegisterBusinessScreen />, { signedInAs: kiran, route: route({ ...off, numberCheck: undefined, noCodeProof: undefined }) });
    await fireEvent.changeText(screen.getByTestId('fa07-mobile'), '9900054321');
    expect(await screen.findByTestId('fa07-mobile-send')).toBeTruthy();
  });

  it('Register a referral partner: no Send OTP, and Save is not locked', async () => {
    await renderWithApp(<RegisterReferralScreen />, { signedInAs: kiran, route: route(off) });
    await fireEvent.changeText(screen.getByTestId('fa23-mobile'), '9900054321');
    await waitFor(() => expect(screen.queryByTestId('fa23-send')).toBeNull());
    expect(screen.getByTestId('fa23-save')).not.toBeDisabled();
  });
});
