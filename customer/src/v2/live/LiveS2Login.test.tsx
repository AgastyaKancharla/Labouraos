import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { ApiError, networkError } from '@/api/errors';
import type { CustomerAccount } from '@/api/types';
import { signupIntent } from '@/auth/signupIntent';
import { formatTimeIst } from '@/lib/format';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import S2Login from '../screens/S2Login';
import { V2Provider } from '../store';
import LiveS2Login from './LiveS2Login';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const base = { googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false };
/** GET /config with PIN sign-in on, and Laboura's own number (made up for the test). */
const pinConfig = async () => ({ ...base, signInMode: 'pin' as const, support: { phone: '+91 80000 00000', email: null } });

/** An account made with a PIN: the number is not proven. */
const pinAccount = (over: Partial<CustomerAccount> = {}) => account({ phoneVerified: false, pinSet: true, ...over });

type Api = ReturnType<typeof fakeApi>;

const draw = (api: Api, signedInAs?: CustomerAccount) =>
  renderWithApp(
    <V2Provider>
      <LiveS2Login />
    </V2Provider>,
    signedInAs ? { api, account: signedInAs } : { api },
  );

/** Types on the screen's own number keys. */
async function typePin(pin: string) {
  for (const digit of pin.split('')) await fireEvent.press(screen.getByTestId(`s2-key-${digit}`));
}

async function giveNumber(typed = '98765 43210') {
  await fireEvent.changeText(await screen.findByTestId('s2-phone'), typed);
  await fireEvent.press(screen.getByTestId('s2-next'));
}

/** Makes a PIN: the first entry, Continue, the second entry. */
async function makePin(first: string, again: string) {
  await typePin(first);
  await fireEvent.press(screen.getByTestId('s2-pin-continue'));
  expect(screen.getByText('Type the PIN again')).toBeTruthy();
  await typePin(again);
}

const CONSENT = 'Laboura may call or WhatsApp me to help me finish signing up. (If you want)';

describe('the connected sign-in screen (LiveS2Login)', () => {
  beforeEach(() => {
    searchParams.current = {};
    jest.clearAllMocks();
    signupIntent.clear();
  });

  it.each([
    ['the server is away', new ApiError({ status: 503, messages: ['down'] }), 'We cannot connect right now. Try again in a few minutes, or call us.'],
    ['the phone has no internet', networkError(), 'Could not reach Laboura. Check your internet and try again.'],
  ])('%s: the number page says what to do and offers a call', async (_what, problem, words) => {
    await draw(fakeApi({ config: pinConfig, pinStart: async () => { throw problem; } }));
    await fireEvent.press(await screen.findByTestId('s2-role-job'));
    expect(screen.queryByTestId('s2-call')).toBeNull();
    await giveNumber();
    expect(await screen.findByTestId('s2-error')).toHaveTextContent(words);
    expect(screen.getByTestId('s2-call')).toBeTruthy();
  });

  it('on a short phone the PIN page has a small top and lower keys, so the last keys and the button show without scrolling', async () => {
    const size = jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 640, scale: 2, fontScale: 1 });
    try {
      await draw(fakeApi({ config: pinConfig, pinStart: async () => ({ state: 'create_pin' as const, lockedUntil: null }) }));
      await fireEvent.press(await screen.findByTestId('s2-role-job'));
      expect(screen.getByText('Step 2 of 3')).toBeTruthy();
      await giveNumber();
      expect(StyleSheet.flatten((await screen.findByTestId('s2-key-0')).props.style)).toMatchObject({ height: 48 });
      expect(screen.queryByText('Step 3 of 3')).toBeNull();
      expect(screen.getByLabelText('Back')).toBeTruthy();
    } finally {
      size.mockRestore();
    }
  });

  it('nothing could be read from the server at the start: try again, or call', async () => {
    // The real app has the company's public number built in, because the server cannot give it here.
    process.env.EXPO_PUBLIC_V2 = '1';
    try {
      await draw(fakeApi({ config: async () => { throw new ApiError({ status: 502, messages: ['down'] }); } }));
      expect(await screen.findByTestId('s2-retry')).toBeTruthy();
      expect(screen.getByTestId('s2-error')).toHaveTextContent(/cannot connect right now/);
      expect(screen.getByTestId('s2-call')).toBeTruthy();
    } finally {
      delete process.env.EXPO_PUBLIC_V2;
    }
  });

  // ------------------------------------------------------------ a new person

  it('a new number: what are you looking for → number → PIN typed twice → pinSet → startSignup → that sign-up form', async () => {
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => ({ state: 'create_pin' as const, lockedUntil: null }),
      pinSet: async () => ({ accessToken: 'tok', account: pinAccount() }),
    });
    const { store } = await draw(api);
    expect(await screen.findByText('How can we help you?')).toBeTruthy();
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('s2-role-biz'));
    expect(signupIntent.get()).toBe('business');

    // The number field starts empty: no sample number.
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    expect(screen.getByTestId('s2-phone').props.value).toBe('');
    await giveNumber('98765 43210');
    await waitFor(() => expect(api.pinStart).toHaveBeenCalledWith('9876543210'));

    expect(await screen.findByText('Choose your 4-digit PIN')).toBeTruthy();
    expect(screen.getByText('For +91 98765 43210')).toBeTruthy();
    // The two entries must match: a mismatch sends nothing and starts the PIN again.
    await makePin('4821', '4812');
    await fireEvent.press(screen.getByText(CONSENT));
    await fireEvent.press(screen.getByTestId('s2-pin-save'));
    expect(screen.getByTestId('s2-error')).toHaveTextContent('The two PINs are not the same. Type them again.');
    expect(api.pinSet).not.toHaveBeenCalled();
    expect(screen.getByText('Choose your 4-digit PIN')).toBeTruthy();
    expect(screen.queryAllByText('•')).toHaveLength(0);

    await makePin('4821', '4821');
    await fireEvent.press(screen.getByTestId('s2-pin-save'));
    await waitFor(() => expect(api.pinSet).toHaveBeenCalledWith({ phone: '9876543210', pin: '4821', pinAgain: '4821', contactConsent: true }));
    expect(api.pinSet).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(api.startSignup).toHaveBeenCalledWith('business'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/B1Register'));
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(store.token()).toBe('tok');
    expect(api.pinSignIn).not.toHaveBeenCalled();
  });

  it('a job seeker and a referral partner go to their own sign-up forms', async () => {
    for (const [card, kind, form] of [
      ['job', 'job_seeker', '/v2/J1Register'],
      ['ref', 'referral_partner', '/v2/R1Register'],
    ] as const) {
      jest.clearAllMocks();
      const api = fakeApi({
        config: pinConfig,
        pinStart: async () => ({ state: 'create_pin' as const, lockedUntil: null }),
        pinSet: async () => ({ accessToken: 'tok', account: pinAccount() }),
      });
      const view = await draw(api);
      await fireEvent.press(await screen.findByTestId(`s2-role-${card}`));
      await giveNumber();
      await screen.findByText('Choose your 4-digit PIN');
      await makePin('4821', '4821');
      await fireEvent.press(screen.getByText(CONSENT));
      await fireEvent.press(screen.getByTestId('s2-pin-save'));
      await waitFor(() => expect(api.startSignup).toHaveBeenCalledWith(kind));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith(form));
      await view.unmount();
    }
  });

  it('the "Laboura may call or WhatsApp me" tick is free: without it the PIN is made, and the server is told no', async () => {
    const api = fakeApi({ config: pinConfig, pinStart: async () => ({ state: 'create_pin' as const, lockedUntil: null }), pinSet: async () => ({ accessToken: 'tok', account: pinAccount() }) });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('s2-role-job'));
    await giveNumber();
    await screen.findByText('Choose your 4-digit PIN');
    await makePin('4821', '4821');
    // The privacy page is one tap away.
    await fireEvent.press(screen.getByTestId('s2-privacy'));
    expect(router.push).toHaveBeenCalledWith('/v2/X4Privacy');
    await fireEvent.press(screen.getByTestId('s2-pin-save'));
    await waitFor(() => expect(api.pinSet).toHaveBeenCalledWith(expect.objectContaining({ contactConsent: false })));
  });

  it('a PIN the server finds too easy is refused in plain words, and another can be chosen', async () => {
    let tries = 0;
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => ({ state: 'create_pin' as const, lockedUntil: null }),
      pinSet: async () => {
        tries += 1;
        // The live server's answer: the fields sit under `details`, and the message is its own English.
        if (tries === 1) throw new ApiError({ status: 400, messages: ['This PIN is too easy to guess. Choose another.'], body: { statusCode: 400, details: { code: 'VALIDATION_FAILED', field: 'pin' } } });
        return { accessToken: 'tok', account: pinAccount() };
      },
    });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('s2-role-job'));
    await giveNumber();
    await screen.findByText('Choose your 4-digit PIN');
    await makePin('1234', '1234');
    await fireEvent.press(screen.getByText(CONSENT));
    await fireEvent.press(screen.getByTestId('s2-pin-save'));
    expect(await screen.findByTestId('s2-error')).toHaveTextContent('This PIN is too easy to guess. Choose another.');
    expect(screen.getByText('Choose your 4-digit PIN')).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
    await makePin('4821', '4821');
    await fireEvent.press(screen.getByTestId('s2-pin-save'));
    await waitFor(() => expect(api.pinSet).toHaveBeenLastCalledWith({ phone: '9876543210', pin: '4821', pinAgain: '4821', contactConsent: true }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/J1Register'));
  });

  it('a new person whose number already has a PIN types it, and chooses: open that account, or sign up for the new kind too', async () => {
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null }),
      pinSignIn: async () => ({ accessToken: 'tok', account: pinAccount({ profiles: [jsProfile] }) }),
    });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('s2-role-biz'));
    await giveNumber();
    expect(await screen.findByTestId('s2-info')).toHaveTextContent('This number already has a PIN. Enter it to log in.');
    await typePin('4821');
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    // They asked for staff and the number has a job seeker account: nothing is opened by itself.
    expect(await screen.findByText('This number already has an account')).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
    expect(api.startSignup).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('s2-start-kind'));
    await waitFor(() => expect(api.startSignup).toHaveBeenCalledWith('business'));
    await waitFor(() => expect(router.replace).toHaveBeenLastCalledWith('/v2/B1Register'));
    expect(api.pinSet).not.toHaveBeenCalled();
  });

  it('the same number with the other account: opening it goes to its home and starts no sign-up', async () => {
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null }),
      pinSignIn: async () => ({ accessToken: 'tok', account: pinAccount({ profiles: [jsProfile] }) }),
    });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('s2-role-ref'));
    await giveNumber();
    await screen.findByText('Type your 4-digit PIN');
    await typePin('4821');
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    await fireEvent.press(await screen.findByTestId('s2-open-p-js'));
    expect(router.replace).toHaveBeenCalledWith('/v2/J2Home');
    expect(api.startSignup).not.toHaveBeenCalled();
    expect(signupIntent.get()).toBeNull();
  });

  it('"Add another profile": only the kinds this person does not have, and that sign-up starts', async () => {
    searchParams.current = { add: '1' };
    const api = fakeApi({ config: pinConfig });
    await draw(api, pinAccount({ profiles: [jsProfile] }));
    expect(await screen.findByTestId('s2-role-biz')).toBeTruthy();
    expect(screen.getByTestId('s2-role-ref')).toBeTruthy();
    expect(screen.queryByTestId('s2-role-job')).toBeNull();
    await fireEvent.press(screen.getByTestId('s2-role-ref'));
    await waitFor(() => expect(api.startSignup).toHaveBeenCalledWith('referral_partner'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/R1Register'));
  });

  it('pinSet answering "this number already has a PIN" moves to typing the PIN', async () => {
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => ({ state: 'create_pin' as const, lockedUntil: null }),
      pinSet: async () => {
        throw new ApiError({ status: 409, messages: ['This number already has a PIN. Enter it.'], body: { code: 'PIN_ALREADY_SET' } });
      },
    });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('s2-role-job'));
    await giveNumber();
    await screen.findByText('Choose your 4-digit PIN');
    await makePin('4821', '4821');
    await fireEvent.press(screen.getByText(CONSENT));
    await fireEvent.press(screen.getByTestId('s2-pin-save'));
    expect(await screen.findByText('Type your 4-digit PIN')).toBeTruthy();
    expect(screen.getByTestId('s2-info')).toHaveTextContent('This number already has a PIN. Enter it to log in.');
    expect(router.replace).not.toHaveBeenCalled();
  });

  // ------------------------------------------------------------ logging in

  it('a known number: the PIN signs in and opens that profile’s home; a wrong PIN shows the tries left; no name before the PIN', async () => {
    searchParams.current = { mode: 'Returning user' };
    let tries = 0;
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null }),
      pinSignIn: async () => {
        tries += 1;
        if (tries === 1) throw new ApiError({ status: 400, messages: ['Wrong PIN'], body: { code: 'PIN_INVALID', attemptsLeft: 4 } });
        if (tries === 2) throw new ApiError({ status: 400, messages: ['Wrong PIN'], body: { statusCode: 400, details: { code: 'PIN_INVALID', attemptsLeft: 1 } } });
        return { accessToken: 'tok-2', account: pinAccount({ profiles: [jsProfile, bizProfile], lastProfileId: 'p-biz' }) };
      },
    });
    const { store } = await draw(api);
    // Logging in asks the number first: no "How can we help you?".
    expect(await screen.findByText('Type the number you signed up with')).toBeTruthy();
    expect(screen.queryByTestId('s2-role-job')).toBeNull();
    expect(screen.getByTestId('s2-phone').props.value).toBe('');
    await giveNumber('+91 98765 43210');
    await waitFor(() => expect(api.pinStart).toHaveBeenCalledWith('9876543210'));

    expect(await screen.findByText('Type your 4-digit PIN')).toBeTruthy();
    expect(screen.getByText('For +91 98765 43210')).toBeTruthy();
    // Nothing about who the number belongs to shows before the PIN is accepted.
    expect(screen.queryByText(/Ravi|Test Tiffins|Welcome back/)).toBeNull();
    expect(screen.getByText('5 wrong PINs lock sign-in for 15 minutes, then longer.')).toBeTruthy();

    // Without 4 digits the button does nothing.
    await typePin('11');
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    expect(api.pinSignIn).not.toHaveBeenCalled();
    await typePin('11');
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    expect(await screen.findByTestId('s2-error')).toHaveTextContent('Wrong PIN. 4 tries left.');
    expect(screen.queryAllByText('•')).toHaveLength(0);
    expect(router.replace).not.toHaveBeenCalled();

    await typePin('2222');
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    await waitFor(() => expect(screen.getByTestId('s2-error')).toHaveTextContent('Wrong PIN. 1 try left.'));
    expect(screen.queryByText(/Ravi|Test Tiffins/)).toBeNull();

    await typePin('4821');
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    await waitFor(() => expect(api.pinSignIn).toHaveBeenLastCalledWith({ phone: '9876543210', pin: '4821' }));
    // The profile opened last time, and its home.
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/B2Home'));
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(api.setLastProfile).toHaveBeenCalledWith('p-biz');
    expect(store.token()).toBe('tok-2');
    expect(api.startSignup).not.toHaveBeenCalled();
    expect(api.pinSet).not.toHaveBeenCalled();
  });

  it('an unknown number or PIN gets the same plain answer, with no count', async () => {
    searchParams.current = { mode: 'Returning user' };
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null }),
      pinSignIn: async () => {
        throw new ApiError({ status: 400, messages: ['Wrong number or PIN'], body: { code: 'PIN_INVALID' } });
      },
    });
    await draw(api);
    await giveNumber();
    await screen.findByText('Type your 4-digit PIN');
    await typePin('4821');
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    expect(await screen.findByTestId('s2-error')).toHaveTextContent('Wrong number or PIN.');
  });

  it('logging in with no profile yet asks what the person is looking for, then starts that sign-up', async () => {
    searchParams.current = { mode: 'Returning user' };
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null }),
      pinSignIn: async () => ({ accessToken: 'tok', account: pinAccount() }),
    });
    await draw(api);
    await giveNumber();
    await screen.findByText('Type your 4-digit PIN');
    await typePin('4821');
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    expect(await screen.findByText('How can we help you?')).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
    expect(api.startSignup).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('s2-role-job'));
    await waitFor(() => expect(api.startSignup).toHaveBeenCalledWith('job_seeker'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/J1Register'));
  });

  it('logging in with a number that has no PIN yet says so before a PIN is made', async () => {
    searchParams.current = { mode: 'Returning user' };
    const api = fakeApi({ config: pinConfig, pinStart: async () => ({ state: 'create_pin' as const, lockedUntil: null }) });
    await draw(api);
    await giveNumber();
    expect(await screen.findByText('Choose your 4-digit PIN')).toBeTruthy();
    expect(screen.getByTestId('s2-info')).toHaveTextContent('You can create a PIN for this number now. If you already have a PIN, check that the number is right.');
  });

  // ------------------------------------------------------------ refusals

  it('locked: says when to try again as an India time, and shows no PIN keys', async () => {
    searchParams.current = { mode: 'Returning user' };
    // 10:15 UTC is 3:45 PM in India; the day is said too because it is not today.
    const api = fakeApi({ config: pinConfig, pinStart: async () => ({ state: 'locked' as const, lockedUntil: '2031-03-04T10:15:00.000Z' }) });
    await draw(api);
    await giveNumber();
    expect(await screen.findByTestId('s2-locked')).toHaveTextContent('Too many wrong PINs. Try again after 3:45 PM on Tue 4 Mar.');
    expect(screen.getByText('Sign-in is locked')).toBeTruthy();
    expect(screen.queryByTestId('s2-key-1')).toBeNull();
    expect(screen.queryByTestId('s2-log-in')).toBeNull();
    expect(screen.getByTestId('s2-call')).toHaveTextContent('Call +91 80000 00000');
    expect(screen.getByText('5 wrong PINs lock sign-in for 15 minutes, then longer.')).toBeTruthy();
    // Try again asks the server again; nothing else is sent.
    await fireEvent.press(screen.getByTestId('s2-retry'));
    await waitFor(() => expect(api.pinStart).toHaveBeenCalledTimes(2));
    expect(api.pinSignIn).not.toHaveBeenCalled();
  });

  it('the fifth wrong PIN locks sign-in: the time comes from the server’s answer', async () => {
    searchParams.current = { mode: 'Returning user' };
    const until = new Date(Date.now() + 15 * 60_000).toISOString();
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null }),
      pinSignIn: async () => {
        throw new ApiError({ status: 429, messages: ['Too many wrong PINs. Try again later, or call Laboura.'], body: { statusCode: 429, details: { code: 'PIN_LOCKED', lockedUntil: until } } });
      },
    });
    await draw(api);
    await giveNumber();
    await screen.findByText('Type your 4-digit PIN');
    await typePin('1111');
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    expect(await screen.findByTestId('s2-locked')).toHaveTextContent(new RegExp(`^Too many wrong PINs\\. Try again after ${formatTimeIst(until)}`));
    expect(screen.queryByTestId('s2-key-1')).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('an account being deleted, on another phone: says how to stop it, with a call to Laboura', async () => {
    searchParams.current = { mode: 'Returning user' };
    const api = fakeApi({
      config: async () => ({ ...(await pinConfig()), support: { phone: '+91 80000 00000', email: null } }),
      pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null }),
      pinSignIn: async () => {
        throw new ApiError({ status: 409, messages: ['staff words'], body: { statusCode: 409, code: 'DELETION_PENDING' } });
      },
    });
    await draw(api);
    await giveNumber();
    await screen.findByText('Type your 4-digit PIN');
    await typePin('1111');
    await fireEvent.press(screen.getByTestId('s2-log-in'));
    expect(await screen.findByTestId('s2-error')).toHaveTextContent(/This account is being deleted, as you asked\. To stop that, open the app on the phone you used before, or call us\./);
    expect(screen.getByTestId('s2-call')).toBeTruthy();
  });

  it('a lock with no time from the server says "later", not a made-up time', async () => {
    searchParams.current = { mode: 'Returning user' };
    const api = fakeApi({ config: pinConfig, pinStart: async () => ({ state: 'locked' as const, lockedUntil: null }) });
    await draw(api);
    await giveNumber();
    expect(await screen.findByTestId('s2-locked')).toHaveTextContent('Too many wrong PINs. Try again later.');
  });

  it('needs help: call or WhatsApp Laboura, with the server’s number, and no way forward here', async () => {
    const api = fakeApi({ config: pinConfig, pinStart: async () => ({ state: 'needs_help' as const, lockedUntil: null }) });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('s2-role-job'));
    await giveNumber();
    expect(await screen.findByTestId('s2-needs-help')).toHaveTextContent('Call or WhatsApp Laboura. We will check it is you and help you set a PIN.');
    expect(screen.getByTestId('s2-call')).toHaveTextContent('Call +91 80000 00000');
    expect(screen.queryByTestId('s2-key-1')).toBeNull();
    expect(screen.queryByTestId('s2-pin-continue')).toBeNull();
    expect(screen.queryByTestId('s2-pin-save')).toBeNull();
    expect(screen.queryByTestId('s2-log-in')).toBeNull();
    expect(screen.queryByText(/Ravi|Test Tiffins/)).toBeNull();
    expect(api.pinSet).not.toHaveBeenCalled();
    expect(api.pinSignIn).not.toHaveBeenCalled();
    // The only thing to do here is to use another number.
    await fireEvent.press(screen.getByTestId('s2-change'));
    expect(screen.getByTestId('s2-phone')).toBeTruthy();
  });

  it('needs help with no number from the server shows no call button', async () => {
    const api = fakeApi({
      config: async () => ({ ...base, signInMode: 'pin' as const }),
      pinStart: async () => ({ state: 'needs_help' as const, lockedUntil: null }),
    });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('s2-role-job'));
    await giveNumber();
    expect(await screen.findByTestId('s2-needs-help')).toBeTruthy();
    expect(screen.queryByTestId('s2-call')).toBeNull();
  });

  it('a half-typed number, or one that is not a mobile number, sends nothing', async () => {
    const api = fakeApi({ config: pinConfig });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('s2-role-job'));
    // Empty.
    await fireEvent.press(screen.getByTestId('s2-next'));
    expect(screen.getByTestId('s2-error')).toHaveTextContent('Enter a 10-digit mobile number.');
    await giveNumber('98765');
    expect(screen.getByTestId('s2-error')).toHaveTextContent('Enter a 10-digit mobile number.');
    await giveNumber('12345 67890');
    expect(screen.getByTestId('s2-error')).toHaveTextContent('Enter a 10-digit mobile number.');
    expect(api.pinStart).not.toHaveBeenCalled();
    expect(screen.queryByText('Choose your 4-digit PIN')).toBeNull();
  });

  it('no signal while asking about the number: says so in the app’s words and stays on the number', async () => {
    const api = fakeApi({
      config: pinConfig,
      pinStart: async () => {
        throw networkError();
      },
    });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('s2-role-job'));
    await giveNumber();
    expect(await screen.findByTestId('s2-error')).toHaveTextContent('Could not reach Laboura. Check your internet and try again.');
    expect(screen.getByTestId('s2-phone')).toBeTruthy();
  });

  // ------------------------------------------------------------ the server's setting

  it('when the server asks for codes, the screen says this app cannot sign in now, and builds no code step', async () => {
    const api = fakeApi({ config: async () => ({ ...base, signInMode: 'otp' as const, support: { phone: '+91 80000 00000', email: null } }) });
    await draw(api);
    expect(await screen.findByTestId('s2-codes')).toHaveTextContent(/update it from where you got it.*call Laboura/);
    expect(screen.queryByText(/test build/i)).toBeNull();
    expect(screen.getByTestId('s2-call')).toHaveTextContent('Call +91 80000 00000');
    expect(screen.queryByTestId('s2-phone')).toBeNull();
    expect(screen.queryByTestId('s2-role-job')).toBeNull();
    expect(screen.queryByTestId('s2-code')).toBeNull();
    expect(api.sendSignInOtp).not.toHaveBeenCalled();
    expect(api.pinStart).not.toHaveBeenCalled();
  });

  it('when the server cannot be reached for its setting, the screen says so and can try again', async () => {
    let calls = 0;
    const api = fakeApi({
      config: async () => {
        calls += 1;
        if (calls === 1) throw networkError();
        return pinConfig();
      },
    });
    await draw(api);
    expect(await screen.findByTestId('s2-error')).toHaveTextContent('Could not reach Laboura. Check your internet and try again.');
    expect(screen.queryByTestId('s2-codes')).toBeNull();
    expect(screen.queryByTestId('s2-phone')).toBeNull();
    await fireEvent.press(screen.getByTestId('s2-retry'));
    expect(await screen.findByTestId('s2-role-job')).toBeTruthy();
  });

  // ------------------------------------------------------------ already signed in

  it('signed in with no profile (the app’s start sends them here): pick a kind → startSignup → its form', async () => {
    const api = fakeApi({ config: pinConfig });
    await draw(api, pinAccount());
    await fireEvent.press(await screen.findByTestId('s2-role-ref'));
    await waitFor(() => expect(api.startSignup).toHaveBeenCalledWith('referral_partner'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/R1Register'));
    expect(api.pinStart).not.toHaveBeenCalled();
    expect(signupIntent.get()).toBe('referral_partner');
  });

  it('startSignup answering "you already have this profile" opens that profile’s home, not a second form', async () => {
    let asked = 0;
    const api = fakeApi({
      config: pinConfig,
      me: async () => {
        asked += 1;
        return asked === 1 ? pinAccount() : pinAccount({ profiles: [jsProfile] });
      },
      startSignup: async () => ({ existingProfileId: 'p-js' }),
    });
    await draw(api, pinAccount());
    await fireEvent.press(await screen.findByTestId('s2-role-job'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/J2Home'));
    expect(router.replace).not.toHaveBeenCalledWith('/v2/J1Register');
    expect(api.setLastProfile).toHaveBeenCalledWith('p-js');
  });

  it.each([
    ['s2-role-job', 'job_seeker'],
    ['s2-role-biz', 'business'],
    ['s2-role-ref', 'referral_partner'],
  ] as const)('a number the team already registered (%s) is told right after sign-in, with a call-back, and gets no form', async (card, kind) => {
    const api = fakeApi({ config: pinConfig, startSignup: async () => ({ existingProfileId: null, withTeam: true }), requestCallback: async () => ({ id: 'cb-1' }) });
    await draw(api, pinAccount());
    await fireEvent.press(await screen.findByTestId(card));
    await waitFor(() => expect(api.startSignup).toHaveBeenCalledWith(kind));
    expect(await screen.findByTestId('s2-with-team')).toHaveTextContent(/This number is already with Laboura's team/);
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId('s2-with-team-call')).toHaveTextContent('Call Laboura · +91 80000 00000');
    await fireEvent.press(screen.getByTestId('s2-with-team-ask'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledWith(expect.objectContaining({ profileId: null, topic: 'registration' })));
    // The other two kinds stay open to them.
    await fireEvent.press(screen.getByTestId('s2-other-kind'));
    expect(await screen.findByTestId('s2-role-job')).toBeTruthy();
  });

  it('startSignup failing with no signal stays on the choice and says so; a second tap goes on', async () => {
    let attempts = 0;
    const api = fakeApi({
      config: pinConfig,
      startSignup: async () => {
        attempts += 1;
        if (attempts === 1) throw networkError();
        return { existingProfileId: null };
      },
    });
    await draw(api, pinAccount());
    await fireEvent.press(await screen.findByTestId('s2-role-job'));
    expect(await screen.findByTestId('s2-error')).toHaveTextContent('Could not reach Laboura. Check your internet and try again.');
    expect(router.replace).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('s2-role-job'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/J1Register'));
  });

  it('signed in with a profile: one button to its home, and a way to sign out', async () => {
    const api = fakeApi({ config: pinConfig });
    await draw(api, pinAccount({ profiles: [bizProfile] }));
    expect(await screen.findByText('You are already signed in on this phone')).toBeTruthy();
    expect(screen.getByText('With the number ending 4321.')).toBeTruthy();
    expect(screen.getByTestId('s2-sign-out')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('s2-continue-home'));
    expect(router.replace).toHaveBeenCalledWith('/v2/B2Home');
  });

  // ------------------------------------------------------------ honesty

  it('shows no sample value, no fingerprint, and never says the number is verified', async () => {
    const api = fakeApi({ config: pinConfig, pinStart: async () => ({ state: 'create_pin' as const, lockedUntil: null }) });
    await draw(api);
    const nothingMadeUp = () => {
      expect(screen.queryByText(/verified/i)).toBeNull();
      expect(screen.queryByText(/fingerprint|face/i)).toBeNull();
      expect(screen.queryByText(/83284|44057|₹|30 minutes/)).toBeNull();
      expect(screen.queryByTestId('s2-fingerprint')).toBeNull();
      expect(screen.queryByTestId('s2-code')).toBeNull();
    };
    await screen.findByTestId('s2-role-job');
    nothingMadeUp();
    await fireEvent.press(screen.getByTestId('s2-role-job'));
    nothingMadeUp();
    expect(screen.getByTestId('s2-phone').props.value).toBe('');
    await giveNumber();
    await screen.findByText('Choose your 4-digit PIN');
    nothingMadeUp();
    await makePin('4821', '4821');
    nothingMadeUp();
  });

  it('"I already have an account" opens the log-in, and "New to Laboura?" the sign-up', async () => {
    const api = fakeApi({ config: pinConfig });
    const view = await draw(api);
    await fireEvent.press(await screen.findByTestId('s2-have-account'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/S2Login?mode=Returning%20user');
    await view.unmount();
    searchParams.current = { mode: 'Returning user' };
    await draw(api);
    await fireEvent.press(await screen.findByTestId('s2-new-here'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/S2Login');
  });

  // ------------------------------------------------------------ a WhatsApp code once (contract 3.1c)

  describe('while the server sends codes', () => {
    const codeConfig = async () => ({ ...(await pinConfig()), pinNeedsCode: true });
    const needCode = async () => ({ state: 'create_pin' as const, lockedUntil: null, codeNeeded: true });
    const sentCode = (requestId = 'req-1', resendsLeft = 3) => ({ requestId, resendAvailableAt: '2031-01-01T00:00:00.000Z', resendsLeft });
    const refused = (status: number, code: string, extra: Record<string, unknown> = {}) => new ApiError({ status, messages: ['Server words'], body: { statusCode: status, details: { code, ...extra } } });

    it('a new number: the code is sent at once, typed, and only then is the PIN made, with that code', async () => {
      const api = fakeApi({
        config: codeConfig,
        pinStart: needCode,
        sendPinCode: async () => sentCode(),
        checkPinCode: async () => ({ found: null }),
        pinSet: async () => ({ accessToken: 'tok', account: pinAccount({ phoneVerified: true }) }),
      });
      await draw(api);
      await fireEvent.press(await screen.findByTestId('s2-role-job'));
      expect(screen.getByText('Step 2 of 4')).toBeTruthy();
      expect(screen.getByTestId('s2-code-note')).toHaveTextContent('First time, a code on WhatsApp. After that, your PIN logs you in.');
      await giveNumber();
      expect(await screen.findByText('Type the 6-digit code')).toBeTruthy();
      expect(screen.getByText('Step 3 of 4')).toBeTruthy();
      expect(api.sendPinCode).toHaveBeenCalledWith('9876543210');
      expect(screen.getByTestId('s2-code-where')).toHaveTextContent('We sent it on WhatsApp to +91 98765 43210. It works for 5 minutes.');
      expect(screen.queryByText('Choose your 4-digit PIN')).toBeNull();
      // Copied from WhatsApp with a space in it.
      await fireEvent.changeText(screen.getByTestId('s2-code'), '123 456');
      await fireEvent.press(screen.getByTestId('s2-code-check'));
      await waitFor(() => expect(api.checkPinCode).toHaveBeenCalledWith({ phone: '9876543210', requestId: 'req-1', code: '123456' }));
      expect(await screen.findByText('Choose your 4-digit PIN')).toBeTruthy();
      expect(screen.getByText('Step 4 of 4')).toBeTruthy();
      await makePin('4821', '4821');
      await fireEvent.press(screen.getByText(CONSENT));
      await fireEvent.press(screen.getByTestId('s2-pin-save'));
      await waitFor(() => expect(api.pinSet).toHaveBeenCalledWith({ phone: '9876543210', pin: '4821', pinAgain: '4821', contactConsent: true, otpRequestId: 'req-1' }));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/J1Register'));
    });

    const toCode = async (api: ReturnType<typeof fakeApi>) => {
      await draw(api);
      await giveNumber();
      await fireEvent.changeText(await screen.findByTestId('s2-code'), '123456');
    };
    const asha = { kind: 'job_seeker' as const, name: 'Asha Rao', work: 'Cook', area: 'BTM Layout', photoUrl: null };

    it('log in, registered by the team: their own profile shows after the code, a tap leads to the PIN and opens it', async () => {
      searchParams.current = { mode: 'Returning user' };
      const profile = { id: 'p-1', kind: 'job_seeker' as const, displayName: 'Asha Rao' };
      const api = fakeApi({
        config: codeConfig, pinStart: needCode, sendPinCode: async () => sentCode(), checkPinCode: async () => ({ found: [asha] }),
        pinSet: async () => ({ accessToken: 'tok', account: pinAccount({ phoneVerified: true, profiles: [profile] as never }) }),
      });
      await toCode(api);
      // The sixth digit is enough: no button.
      expect(await screen.findByText('We found your account')).toBeTruthy();
      expect(screen.getByText('Asha Rao')).toBeTruthy();
      expect(screen.getByText('Cook · BTM Layout')).toBeTruthy();
      // The number is only partly shown on the card.
      expect(screen.getByText('+91 98••• ••210')).toBeTruthy();
      expect(api.checkPinCode).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByTestId('s2-found-0'));
      await makePin('4821', '4821');
      await fireEvent.press(screen.getByText(CONSENT));
      await fireEvent.press(screen.getByTestId('s2-pin-save'));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/J2Home'));
      expect(api.startSignup).not.toHaveBeenCalled();
    });

    it('log in with a number that has no account: says so, and one tap goes on with the same number', async () => {
      searchParams.current = { mode: 'Returning user' };
      const api = fakeApi({
        config: codeConfig, pinStart: needCode, sendPinCode: async () => sentCode(), checkPinCode: async () => ({ found: [] }),
        pinSet: async () => ({ accessToken: 'tok', account: pinAccount({ phoneVerified: true }) }),
      });
      await toCode(api);
      expect(await screen.findByText('No account with this number')).toBeTruthy();
      expect(screen.getByText('+91 98765 43210')).toBeTruthy();
      expect(screen.getByText('Do you want to create one?')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('s2-role-biz'));
      await makePin('4821', '4821');
      await fireEvent.press(screen.getByText(CONSENT));
      await fireEvent.press(screen.getByTestId('s2-pin-save'));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/B1Register'));
      expect(api.sendPinCode).toHaveBeenCalledTimes(1);
    });

    it('no account: another number can be typed', async () => {
      searchParams.current = { mode: 'Returning user' };
      const api = fakeApi({ config: codeConfig, pinStart: needCode, sendPinCode: async () => sentCode(), checkPinCode: async () => ({ found: [] }) });
      await toCode(api);
      await fireEvent.press(await screen.findByTestId('s2-none-change'));
      expect(screen.getByTestId('s2-phone')).toBeTruthy();
    });

    it('a sign-up on a number with another kind of profile: open that one, or go on to the new one with no second question', async () => {
      const profile = { id: 'p-1', kind: 'job_seeker' as const, displayName: 'Asha Rao' };
      const api = fakeApi({
        config: codeConfig, pinStart: needCode, sendPinCode: async () => sentCode(), checkPinCode: async () => ({ found: [asha] }),
        pinSet: async () => ({ accessToken: 'tok', account: pinAccount({ phoneVerified: true, profiles: [profile] as never }) }),
      });
      await draw(api);
      await fireEvent.press(await screen.findByTestId('s2-role-biz'));
      await giveNumber();
      await fireEvent.changeText(await screen.findByTestId('s2-code'), '123456');
      await fireEvent.press(await screen.findByTestId('s2-found-new'));
      await makePin('4821', '4821');
      await fireEvent.press(screen.getByText(CONSENT));
      await fireEvent.press(screen.getByTestId('s2-pin-save'));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/B1Register'));
    });

    it('a number that has a PIN asks for the PIN only: no code', async () => {
      const api = fakeApi({ config: codeConfig, pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null, resetByCode: true }) });
      searchParams.current = { mode: 'Returning user' };
      await draw(api);
      await giveNumber();
      expect(await screen.findByText('Type your 4-digit PIN')).toBeTruthy();
      expect(api.sendPinCode).not.toHaveBeenCalled();
    });

    it('a wrong code says so and can be typed again; the fifth asks for a new code', async () => {
      const api = fakeApi({
        config: codeConfig,
        pinStart: needCode,
        sendPinCode: async () => sentCode(),
        checkPinCode: async () => {
          throw refused(400, 'OTP_INVALID', { attemptsLeft: 9 });
        },
      });
      await draw(api);
      await fireEvent.press(await screen.findByTestId('s2-role-job'));
      await giveNumber();
      for (let i = 0; i < 5; i += 1) {
        await fireEvent.changeText(await screen.findByTestId('s2-code'), '111111');
        await fireEvent.press(screen.getByTestId('s2-code-check'));
        await waitFor(() => expect(api.checkPinCode).toHaveBeenCalledTimes(i + 1));
        await waitFor(() => expect(screen.getByTestId('s2-error')).toHaveTextContent(i < 4 ? /^Wrong code\. Look at the newest WhatsApp message/ : 'Too many wrong codes. Ask for a new code.'));
      }
      expect(api.pinSet).not.toHaveBeenCalled();
    });

    it('WhatsApp did not take the code: says so, can try again, and gives the way on without a code', async () => {
      let tries = 0;
      const api = fakeApi({
        config: codeConfig,
        pinStart: needCode,
        sendPinCode: async () => {
          tries += 1;
          if (tries === 1) throw refused(409, 'CODE_NOT_DELIVERED');
          return sentCode('req-2');
        },
      });
      await draw(api);
      await fireEvent.press(await screen.findByTestId('s2-role-job'));
      await giveNumber();
      await waitFor(() => expect(screen.getByTestId('s2-error')).toHaveTextContent('We could not send the code on WhatsApp. Check that this number has WhatsApp and try again, or call Laboura.'));
      expect(screen.getByTestId('s2-code-help')).toHaveTextContent(/Call us\. We will check it is you and help you in\./);
      expect(screen.getByTestId('s2-call')).toBeTruthy();
      // No box for a code that was never sent.
      expect(screen.queryByTestId('s2-code')).toBeNull();
      await fireEvent.press(screen.getByTestId('s2-code-send'));
      expect(await screen.findByTestId('s2-code')).toBeTruthy();
      expect(api.sendPinCode).toHaveBeenLastCalledWith('9876543210');
    });

    it('too many codes asked for: an hour, or a call', async () => {
      const api = fakeApi({
        config: codeConfig,
        pinStart: needCode,
        sendPinCode: async () => {
          throw refused(403, 'HUMAN_CHECK_REQUIRED', { provider: 'unavailable' });
        },
      });
      await draw(api);
      await fireEvent.press(await screen.findByTestId('s2-role-job'));
      await giveNumber();
      await waitFor(() => expect(screen.getByTestId('s2-error')).toHaveTextContent('Wait a little, or call Laboura.'));
    });

    it('a limit with a time: the real wait is said, and a short one is counted down on the button', async () => {
      let wait = 1190;
      const api = fakeApi({
        config: codeConfig,
        pinStart: needCode,
        sendPinCode: async () => {
          throw refused(429, 'OTP_LIMIT', { retryAfterSeconds: wait });
        },
      });
      await draw(api);
      await fireEvent.press(await screen.findByTestId('s2-role-job'));
      await giveNumber();
      await waitFor(() => expect(screen.getByTestId('s2-error')).toHaveTextContent('Too many codes. Try again in 20 minutes, or call Laboura.'));
      expect(screen.getByTestId('s2-code-tip')).toHaveTextContent('No code? Check that this number has WhatsApp on this or another phone.');
      wait = 30;
      await fireEvent.press(screen.getByTestId('s2-code-send'));
      await waitFor(() => expect(screen.getByTestId('s2-code-send')).toBeDisabled());
      expect(screen.getByTestId('s2-code-send')).toHaveTextContent(/Send again in (30|29) seconds/);
    });

    it('an account waiting to be deleted opens the waiting page, never a second sign-up', async () => {
      const api = fakeApi({
        config: pinConfig,
        pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null }),
        pinSignIn: async () => ({ accessToken: 'tok', account: pinAccount({ profiles: [jsProfile], status: 'deletion_requested' }) }),
        deletionInfo: async () => ({ guaranteeRunning: false, kept: ['payments' as const], openRequest: true, canTakeBack: true }),
      });
      await draw(api);
      await fireEvent.press(await screen.findByTestId('s2-role-biz'));
      await giveNumber();
      await screen.findByText('Type your 4-digit PIN');
      await typePin('4821');
      await fireEvent.press(screen.getByTestId('s2-log-in'));
      expect(await screen.findByTestId('deletion-waiting')).toBeTruthy();
      expect(await screen.findByTestId('waiting-keep')).toBeTruthy();
      expect(screen.queryByTestId('s2-start-kind')).toBeNull();
      expect(api.startSignup).not.toHaveBeenCalled();
      expect(router.replace).not.toHaveBeenCalled();
    });

    it('forgot PIN: a code, a new PIN, no second consent tick, and the home opens', async () => {
      const api = fakeApi({
        config: codeConfig,
        pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null, resetByCode: true }),
        sendPinCode: async () => sentCode('req-9'),
        checkPinCode: async () => ({ found: null }),
        pinSet: async () => ({ accessToken: 'tok', account: pinAccount({ phoneVerified: true, profiles: [jsProfile], lastProfileId: jsProfile.id }) }),
      });
      searchParams.current = { mode: 'Returning user' };
      await draw(api);
      await giveNumber();
      expect(await screen.findByTestId('s2-forgot')).toHaveTextContent('Forgot PIN? Get a code on WhatsApp');
      await fireEvent.press(screen.getByTestId('s2-forgot'));
      await fireEvent.changeText(await screen.findByTestId('s2-code'), '123456');
      await fireEvent.press(screen.getByTestId('s2-code-check'));
      await screen.findByText('Choose your 4-digit PIN');
      await makePin('4821', '4821');
      expect(screen.queryByText(CONSENT)).toBeNull();
      await fireEvent.press(screen.getByTestId('s2-pin-save'));
      await waitFor(() => expect(api.pinSet).toHaveBeenCalledWith({ phone: '9876543210', pin: '4821', pinAgain: '4821', contactConsent: false, otpRequestId: 'req-9' }));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/J2Home'));
    });

    it('locked: a new PIN by code is offered', async () => {
      const api = fakeApi({
        config: codeConfig,
        pinStart: async () => ({ state: 'locked' as const, lockedUntil: '2031-03-04T10:15:00.000Z', resetByCode: true }),
        sendPinCode: async () => sentCode(),
      });
      searchParams.current = { mode: 'Returning user' };
      await draw(api);
      await giveNumber();
      expect(await screen.findByTestId('s2-locked')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('s2-forgot'));
      expect(await screen.findByTestId('s2-code')).toBeTruthy();
    });

    it('the code is typed after its 5 minutes: it says too old, not wrong, and a new one can be asked for', async () => {
      const api = fakeApi({
        config: codeConfig,
        pinStart: needCode,
        sendPinCode: async () => sentCode(),
        checkPinCode: async () => { throw refused(400, 'OTP_INVALID'); },
      });
      await draw(api);
      await fireEvent.press(await screen.findByTestId('s2-role-job'));
      await giveNumber();
      await screen.findByTestId('s2-code');
      const later = Date.now() + 5 * 60_000 + 1000;
      const clock = jest.spyOn(Date, 'now').mockReturnValue(later);
      try {
        await fireEvent.changeText(screen.getByTestId('s2-code'), '482615');
        await fireEvent.press(screen.getByTestId('s2-code-check'));
        await waitFor(() => expect(screen.getByTestId('s2-error')).toHaveTextContent('This code is too old now. Ask for a new code.'));
        expect(screen.getByTestId('s2-code-send')).toBeTruthy();
      } finally {
        clock.mockRestore();
      }
    });

    it('the PIN took longer than the code lives: back to the code, with a new one to ask for', async () => {
      const api = fakeApi({
        config: codeConfig,
        pinStart: needCode,
        sendPinCode: async () => sentCode(),
        checkPinCode: async () => ({ found: null }),
        pinSet: async () => {
          throw refused(400, 'OTP_EXPIRED');
        },
      });
      await draw(api);
      await fireEvent.press(await screen.findByTestId('s2-role-job'));
      await giveNumber();
      await fireEvent.changeText(await screen.findByTestId('s2-code'), '123456');
      await fireEvent.press(screen.getByTestId('s2-code-check'));
      await screen.findByText('Choose your 4-digit PIN');
      await makePin('4821', '4821');
      await fireEvent.press(screen.getByText(CONSENT));
      await fireEvent.press(screen.getByTestId('s2-pin-save'));
      await waitFor(() => expect(screen.getByTestId('s2-error')).toHaveTextContent('This code is too old now. Ask for a new code.'));
      expect(screen.getByTestId('s2-code-send')).toBeTruthy();
      expect(screen.queryByTestId('s2-code')).toBeNull();
    });
  });

  // ------------------------------------------------------------ the switch

  describe('the switch in S2Login', () => {
    afterEach(() => {
      delete process.env.EXPO_PUBLIC_V2;
    });

    it('the connected build draws the connected screen', async () => {
      process.env.EXPO_PUBLIC_V2 = '1';
      await renderWithApp(
        <V2Provider>
          <S2Login />
        </V2Provider>,
        { api: fakeApi({ config: pinConfig }) },
      );
      expect(await screen.findByTestId('live-s2-login')).toBeTruthy();
      expect(screen.queryByTestId('s2-login')).toBeNull();
    });

    it('every other build draws the sample screen, with no providers', async () => {
      await render(<S2Login />);
      expect(screen.getByTestId('s2-login')).toBeTruthy();
      expect(screen.queryByTestId('live-s2-login')).toBeNull();
    });
  });
});
