import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import LoginCodeScreen from '../FA02-LoginCode';
import { fakeToken, kiran, renderWithApp, type FetchRoute } from '@/test/render';
import LoginScreen from '.';
import { ApiError } from '@/api/errors';
import { FIELD_APP_ONLY_MESSAGE, officeAddressFromRefusal } from '@/api/endpoints/auth';
import { codeErrorKey, loginErrorKey, refusalParams } from './messages';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const awaiting = { status: 'awaiting_code', loginRequestId: 'lr-1', loginRequestProof: 'proof-1', expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() };

function body(init: RequestInit) {
  return JSON.parse(String(init.body)) as Record<string, string>;
}

beforeEach(() => jest.clearAllMocks());

describe('FA01 field agent sign in', () => {
  it('asks for both fields before calling the server', async () => {
    const { fetchImpl } = await renderWithApp(<LoginScreen />);
    await fireEvent.press(screen.getByTestId('sign-in'));
    expect(screen.getByTestId('login-error')).toHaveTextContent('Enter your staff code and password.');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends staff code, password and this phone\'s id, then goes to the code screen', async () => {
    const { fetchImpl } = await renderWithApp(<LoginScreen />, {
      route: (url) => (url.endsWith('/auth/login') ? { status: 200, body: awaiting } : undefined),
    });
    await fireEvent.changeText(screen.getByTestId('staff-code'), ' FA-00017 ');
    await fireEvent.changeText(screen.getByTestId('password'), 'secret-pass');
    await fireEvent.press(screen.getByTestId('sign-in'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/login-code'));
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/auth/login');
    // Laboura Field names itself: the server gives its sessions to field agents only.
    expect(body(init)).toMatchObject({ staffCode: 'FA-00017', password: 'secret-pass', app: 'field' });
    expect(body(init).totpCode).toBeUndefined();
    expect(body(init).deviceId).toMatch(/^uuid-/);
  });

  it('explains a phone waiting for Team Lead approval, with the phone\'s short id', async () => {
    await renderWithApp(<LoginScreen />, {
      route: () => ({ status: 401, body: { message: 'This device is waiting for approval by your Team Lead' } }),
    });
    await fireEvent.changeText(screen.getByTestId('staff-code'), 'FA-00017');
    await fireEvent.changeText(screen.getByTestId('password'), 'x');
    await fireEvent.press(screen.getByTestId('sign-in'));
    await waitFor(() => expect(screen.getByTestId('login-error')).toHaveTextContent(/waiting for your Team Lead to approve it.*phone UUID\d{1,4}\b/i));
  });

  it('shows wrong password and locked messages in English (rev 193)', async () => {
    await renderWithApp(<LoginScreen />, {
      route: () => ({ status: 401, body: { message: 'Invalid staff code or password' } }),
    });
    await fireEvent.changeText(screen.getByTestId('staff-code'), 'FA-00017');
    await fireEvent.changeText(screen.getByTestId('password'), 'x');
    await fireEvent.press(screen.getByTestId('sign-in'));
    await waitFor(() => expect(screen.getByTestId('login-error')).toHaveTextContent('Staff code or password is wrong.'));
  });

  // The office address is the server's own (PUBLIC_APP_URL): production app.laboura.in, the test server app.laboura.com.
  it.each([
    ['production', 'This app is for field agents. Please sign in at app.laboura.in/login.', 'This app is for field agents. Please sign in at app.laboura.in/login.'],
    ['the test server', 'This app is for field agents. Please sign in at app.laboura.com/login.', 'This app is for field agents. Please sign in at app.laboura.com/login.'],
    ['an older server', 'This app is for field agents. Please sign in at app.laboura.com.', 'This app is for field agents. Please sign in at app.laboura.com.'],
    ['a server with no address', 'This app is for field agents. Please sign in at the office web app.', 'This app is for field agents. Please sign in at the office web app.'],
  ] as const)('refuses anyone who is not a field agent, naming the address the server gives (%s)', async (_server, message, text) => {
    const { store } = await renderWithApp(<LoginScreen />, {
      route: () => ({ status: 401, body: { message } }),
    });
    await fireEvent.changeText(screen.getByTestId('staff-code'), 'CEO-1');
    await fireEvent.changeText(screen.getByTestId('password'), 'x');
    await fireEvent.press(screen.getByTestId('sign-in'));
    await waitFor(() => expect(screen.getByTestId('login-error')).toHaveTextContent(text));
    expect(store.get()).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('has no authenticator step: the CEO no longer signs in to Laboura Field', async () => {
    const { store } = await renderWithApp(<LoginScreen />, {
      route: () => ({ status: 401, body: { message: 'TOTP 2FA code is required' } }),
    });
    await fireEvent.changeText(screen.getByTestId('staff-code'), 'CEO-1');
    await fireEvent.changeText(screen.getByTestId('password'), 'x');
    await fireEvent.press(screen.getByTestId('sign-in'));
    await waitFor(() => screen.getByTestId('login-error'));
    expect(screen.queryByTestId('totp-code')).toBeNull();
    expect(store.get()).toBeNull();
  });

  it('never keeps a session for another role, even if one came back', async () => {
    const { store } = await renderWithApp(<LoginScreen />, {
      route: () => ({ status: 200, body: { accessToken: fakeToken(), sessionId: 's', staff: { id: 'ceo-1', code: 'CEO-1', name: 'Owner', role: 'ceo', email: null } } }),
    });
    await fireEvent.changeText(screen.getByTestId('staff-code'), 'CEO-1');
    await fireEvent.changeText(screen.getByTestId('password'), 'x');
    await fireEvent.press(screen.getByTestId('sign-in'));
    await waitFor(() => expect(screen.getByTestId('login-error')).toHaveTextContent('This app is for field agents. Please sign in at the office web app.'));
    expect(screen.getByTestId('login-error')).not.toHaveTextContent(/laboura\.com/);
    expect(store.get()).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe('FA02 login code', () => {
  async function toCodeScreen(route: FetchRoute) {
    const utils = await renderWithApp(
      <>
        <LoginScreen />
        <LoginCodeScreen />
      </>,
      { route },
    );
    await fireEvent.changeText(screen.getByTestId('staff-code'), 'FA-00017');
    await fireEvent.changeText(screen.getByTestId('password'), 'x');
    await fireEvent.press(screen.getByTestId('sign-in'));
    await waitFor(() => screen.getByTestId('login-code'));
    return utils;
  }

  it('sends to sign in when no login is waiting', async () => {
    await renderWithApp(<LoginCodeScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/login');
  });

  it('signs in with the code read out by the Team Lead and keeps the session on the phone', async () => {
    const { store, fetchImpl } = await toCodeScreen((url) => {
      if (url.endsWith('/auth/login')) return { status: 200, body: awaiting };
      if (url.endsWith('/auth/login/verify-code')) {
        return { status: 200, body: { accessToken: fakeToken(), sessionId: 'sess-9', staff: { ...kiran, email: null } } };
      }
      return undefined;
    });
    await fireEvent.changeText(screen.getByTestId('login-code'), '720453');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    const loginInit = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    const init = (fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1];
    // The code works only for this phone and this sign-in: both go back with it.
    expect(body(init)).toEqual({
      loginRequestId: 'lr-1',
      code: '720453',
      deviceId: (body(loginInit) as { deviceId: string }).deviceId,
      loginRequestProof: 'proof-1',
      app: 'field',
    });
    expect((body(init) as { deviceId: string }).deviceId).toBeTruthy();
    expect(store.get()).toMatchObject({ sessionId: 'sess-9', staff: { code: 'FA-00017' } });
  });

  it('names the Team Lead for an agent', async () => {
    await toCodeScreen((url) => (url.endsWith('/auth/login') ? { status: 200, body: { ...awaiting, codeFrom: 'team_lead' } } : undefined));
    expect(screen.getByText('Call your Team Lead for your code')).toBeTruthy();
    expect(screen.queryByText('Call a CEO for your code')).toBeNull();
  });

  it('names a CEO for an owner account that reports to a CEO', async () => {
    await toCodeScreen((url) => (url.endsWith('/auth/login') ? { status: 200, body: { ...awaiting, codeFrom: 'ceo' } } : undefined));
    expect(screen.getByText('Call a CEO for your code')).toBeTruthy();
    expect(screen.getByText(/A CEO sees your request/)).toBeTruthy();
    expect(screen.queryByText('Call your Team Lead for your code')).toBeNull();
  });

  it('says when the code is wrong and clears it', async () => {
    await toCodeScreen((url) =>
      url.endsWith('/auth/login') ? { status: 200, body: awaiting } : { status: 401, body: { message: 'Login code is not valid' } },
    );
    await fireEvent.changeText(screen.getByTestId('login-code'), '111111');
    await waitFor(() => expect(screen.getByTestId('code-error')).toHaveTextContent(/not right/));
  });

  it('a wrong code names the CEO for an owner account that reports to a CEO', async () => {
    await toCodeScreen((url) =>
      url.endsWith('/auth/login') ? { status: 200, body: { ...awaiting, codeFrom: 'ceo' } } : { status: 401, body: { message: 'Login code is not valid' } },
    );
    await fireEvent.changeText(screen.getByTestId('login-code'), '111111');
    await waitFor(() => expect(screen.getByTestId('code-error')).toHaveTextContent(/Check it with the CEO who read it out/));
    expect(screen.getByTestId('code-error')).not.toHaveTextContent(/Team Lead/);
  });

  it('offers to start again once the 5 minutes are up', async () => {
    await toCodeScreen((url) =>
      url.endsWith('/auth/login')
        ? { status: 200, body: { ...awaiting, expiresAt: new Date(Date.now() - 1000).toISOString() } }
        : undefined,
    );
    await waitFor(() => screen.getByTestId('code-expired'));
    await fireEvent.press(screen.getByTestId('start-again'));
    expect(router.replace).toHaveBeenCalledWith('/login');
  });
});

describe('the office address in the "field agents only" refusal', () => {
  it('is read from the server sentence, never a fixed host', () => {
    expect(officeAddressFromRefusal('This app is for field agents. Please sign in at app.laboura.in/login.')).toBe('app.laboura.in/login');
    expect(officeAddressFromRefusal('This app is for field agents. Please sign in at localhost:3000/login.')).toBe('localhost:3000/login');
    expect(officeAddressFromRefusal('This app is for field agents. Please sign in at app.laboura.com.')).toBe('app.laboura.com');
    expect(officeAddressFromRefusal('This app is for field agents. Please sign in at the office web app.')).toBeNull();
    const refusal = new ApiError({ status: 401, messages: ['This app is for field agents. Please sign in at app.laboura.in/login.'] });
    expect(loginErrorKey(refusal)).toBe('fa01.notForThisApp');
    expect(codeErrorKey(refusal)).toBe('fa01.notForThisApp');
    expect(refusalParams(refusal)).toEqual({ address: 'app.laboura.in/login' });
    expect(loginErrorKey(new ApiError({ status: 401, messages: [FIELD_APP_ONLY_MESSAGE] }))).toBe('fa01.notForThisAppNoAddress');
  });
});
