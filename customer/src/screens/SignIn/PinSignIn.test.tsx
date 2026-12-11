import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ApiError } from '@/api/errors';
import { PIN_PROOF } from '@/api/types';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import ChangePhone from '../ChangePhone';
import DeleteAccount from '../DeleteAccount';
import SignInPhone from '../SignInPhone';
import SignIn from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** GET /config with PIN sign-in on (CUSTOMER_SIGNIN_MODE=pin on the server). */
const pinConfig = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const, support: { phone: '+91 80000 00000', email: null } });

beforeEach(() => jest.clearAllMocks());

const typeNumber = async () => {
  await fireEvent.changeText(await screen.findByTestId('pin-sign-in-mobile'), '9876543210');
  await fireEvent.press(screen.getByTestId('pin-sign-in-consent'));
  await fireEvent.press(screen.getByTestId('pin-sign-in-continue'));
};

describe('PIN sign-in (owner, 10 Dec 2026)', () => {
  it('no WhatsApp code: number → create a PIN twice → signed in, with the contact tick', async () => {
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => ({ state: 'create_pin' as const, lockedUntil: null }),
      pinSet: async () => ({ accessToken: 'tok', account: account({ phoneVerified: false, pinSet: true }) }),
    });
    const { store } = await renderWithApp(<SignIn />, { api });
    expect(screen.queryByTestId('phone-otp-send')).toBeNull();
    expect(await screen.findByTestId('pin-sign-in-continue')).toBeDisabled();
    await typeNumber();
    expect(api.pinStart).toHaveBeenCalledWith('9876543210');
    expect(api.sendSignInOtp).not.toHaveBeenCalled();
    await fireEvent.changeText(await screen.findByTestId('pin-sign-in-new'), '4821');
    await fireEvent.changeText(screen.getByTestId('pin-sign-in-again'), '4812');
    await fireEvent.press(screen.getByTestId('pin-sign-in-save'));
    expect(screen.getByTestId('pin-sign-in-error')).toHaveTextContent('The two PINs are not the same.');
    expect(api.pinSet).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('pin-sign-in-again'), '4821');
    await fireEvent.press(screen.getByTestId('pin-sign-in-save'));
    await waitFor(() => expect(api.pinSet).toHaveBeenCalledWith({ phone: '9876543210', pin: '4821', pinAgain: '4821', contactConsent: true }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(store.token()).toBe('tok');
  });

  it('a known number: enter the PIN; a wrong one shows the tries left in the person’s words', async () => {
    let tries = 0;
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null }),
      pinSignIn: async () => {
        tries += 1;
        if (tries === 1) throw new ApiError({ status: 400, messages: ['Wrong number or PIN'], body: { code: 'PIN_INVALID', attemptsLeft: 4 } });
        return { accessToken: 'tok-2', account: account({ phoneVerified: false, pinSet: true }) };
      },
    });
    const { store } = await renderWithApp(<SignInPhone />, { api });
    await typeNumber();
    await fireEvent.changeText(await screen.findByTestId('pin-sign-in-pin'), '1111');
    expect(await screen.findByTestId('pin-sign-in-error')).toHaveTextContent('Wrong PIN. 4 tries left.');
    await fireEvent.changeText(screen.getByTestId('pin-sign-in-pin'), '4821');
    await waitFor(() => expect(api.pinSignIn).toHaveBeenLastCalledWith({ phone: '9876543210', pin: '4821' }));
    await waitFor(() => expect(store.token()).toBe('tok-2'));
  });

  it('locked: says until when; "Forgot PIN?" offers a call to Laboura', async () => {
    const api = fakeApi({ config: pinConfig, pinStart: async () => ({ state: 'locked' as const, lockedUntil: '2026-12-11T10:15:00.000Z' }) });
    await renderWithApp(<SignInPhone />, { api });
    await typeNumber();
    expect(await screen.findByTestId('pin-sign-in-error')).toHaveTextContent(/Too many wrong PINs\. Try again after \d\d:\d\d\./);
    await fireEvent.press(screen.getByTestId('pin-sign-in-forgot'));
    expect(screen.getByTestId('pin-sign-in-help')).toHaveTextContent(/Call or WhatsApp Laboura/);
    expect(screen.getByTestId('pin-sign-in-call')).toBeTruthy();
  });

  it('a number with a profile but no PIN: no PIN box, call Laboura (office records stay hidden)', async () => {
    const api = fakeApi({ config: pinConfig, pinStart: async () => ({ state: 'needs_help' as const, lockedUntil: null }) });
    await renderWithApp(<SignInPhone />, { api });
    await typeNumber();
    expect(await screen.findByTestId('pin-sign-in-needs-help')).toHaveTextContent(/already has a profile/);
    expect(screen.queryByTestId('pin-sign-in-pin')).toBeNull();
    expect(screen.queryByTestId('pin-sign-in-new')).toBeNull();
  });

  it('a PIN account goes on into the app (not to the verify-phone screen)', async () => {
    const { numberReady } = require('@/api/types');
    expect(numberReady({ phoneVerified: false, pinSet: true })).toBe(true);
    expect(numberReady({ phoneVerified: false })).toBe(false);
    expect(numberReady({ phoneVerified: true })).toBe(true);
  });
});

describe('PIN step-ups', () => {
  it('delete account asks for the PIN instead of sending a code', async () => {
    const api = fakeApi({
      config: pinConfig,
      deletionInfo: async () => ({ guaranteeRunning: false, kept: ['payments'], openRequest: false }),
      requestDeletion: async () => ({ status: 'requested' as const }),
    });
    await renderWithApp(<DeleteAccount />, { api, account: account({ profiles: [jsProfile], phoneVerified: false, pinSet: true }) });
    await fireEvent.changeText(await screen.findByTestId('delete-otp-pin'), '4821');
    await fireEvent.press(screen.getByTestId('delete-otp-pin-confirm'));
    await waitFor(() => expect(api.requestDeletion).toHaveBeenCalledWith({ otp: { requestId: PIN_PROOF, code: '4821' }, acceptGuaranteeLoss: false }));
    expect(api.sendStepUp).not.toHaveBeenCalled();
  });

  it('change number: no codes in PIN mode, call or WhatsApp Laboura', async () => {
    const api = fakeApi({ config: pinConfig });
    await renderWithApp(<ChangePhone />, { api, account: account({ profiles: [jsProfile], phoneVerified: false, pinSet: true }) });
    expect(await screen.findByTestId('phone-by-call')).toHaveTextContent('To change your mobile number, call or WhatsApp Laboura.');
    expect(api.sendStepUp).not.toHaveBeenCalled();
  });
});
