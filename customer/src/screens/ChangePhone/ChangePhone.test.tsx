import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from '@/test/expo-router-mock';
import { ApiError } from '@/api/errors';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import ChangePhone from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

beforeEach(() => jest.clearAllMocks());

const fail = (status: number, code: string, extra: Record<string, unknown> = {}) => new ApiError({ status, messages: [code], body: { statusCode: status, message: code, details: { code, ...extra } } });

describe('Change mobile number (6 Dec 2026)', () => {
  it('a code to the current number, then the new number and its code; the account is read again', async () => {
    const after = account({ profiles: [jsProfile], phoneLast4: '2222', phone: '9811112222' });
    let changed = false;
    const api = fakeApi({
      me: jest.fn(async () => (changed ? after : account({ profiles: [jsProfile] }))),
      verifyStepUp: async () => undefined,
      sendPhoneChangeOtp: async () => ({ requestId: 'chg-1' }),
      verifyPhoneChange: async () => {
        changed = true;
        return after;
      },
    });
    await renderWithApp(<ChangePhone />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('phone-old-send')).toHaveTextContent(/ending 4321/);
    await fireEvent.press(screen.getByTestId('phone-old-send'));
    expect(api.sendStepUp).toHaveBeenCalledWith('change_phone', undefined);
    await fireEvent.changeText(await screen.findByTestId('phone-old-code'), '123456');
    await waitFor(() => expect(api.verifyStepUp).toHaveBeenCalledWith('change_phone', { requestId: 'step-1', code: '123456' }));

    // Step 2: the same number is refused in the app; a new one gets its code.
    await fireEvent.changeText(await screen.findByTestId('phone-new-number'), '9876504321');
    await fireEvent.press(screen.getByTestId('phone-new-send'));
    expect(await screen.findByTestId('phone-new-error')).toHaveTextContent(/already your number/);
    expect(api.sendPhoneChangeOtp).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('phone-new-number'), '9811112222');
    await fireEvent.press(screen.getByTestId('phone-new-send'));
    await waitFor(() => expect(api.sendPhoneChangeOtp).toHaveBeenCalledWith('9811112222', undefined));
    await fireEvent.changeText(await screen.findByTestId('phone-new-code'), '654321');
    await waitFor(() => expect(api.verifyPhoneChange).toHaveBeenCalledWith({ newPhone: '9811112222', requestId: 'chg-1', code: '654321' }));
    expect(await screen.findByTestId('phone-done')).toHaveTextContent(/ends in 2222/);
    expect(api.me.mock.calls.length).toBeGreaterThan(1);
    await fireEvent.press(screen.getByTestId('phone-done-close'));
    expect(router.replace).toHaveBeenCalledWith('/settings');
  });

  it('a number that cannot be used gets one plain answer (never whose it is)', async () => {
    const api = fakeApi({
      verifyStepUp: async () => undefined,
      sendPhoneChangeOtp: jest.fn(async () => {
        throw fail(409, 'PHONE_IN_USE');
      }),
    });
    await renderWithApp(<ChangePhone />, { api, account: account({ profiles: [jsProfile] }) });
    await fireEvent.press(await screen.findByTestId('phone-old-send'));
    await fireEvent.changeText(await screen.findByTestId('phone-old-code'), '123456');
    await fireEvent.changeText(await screen.findByTestId('phone-new-number'), '9811112222');
    await fireEvent.press(screen.getByTestId('phone-new-send'));
    expect(await screen.findByTestId('phone-new-error')).toHaveTextContent(/can't be used for your account/);
  });

  it('after 5 minutes (STEP_UP_REQUIRED) it goes back to a code on the current number', async () => {
    const api = fakeApi({
      verifyStepUp: async () => undefined,
      sendPhoneChangeOtp: jest.fn(async () => {
        throw fail(403, 'STEP_UP_REQUIRED', { purpose: 'change_phone' });
      }),
    });
    await renderWithApp(<ChangePhone />, { api, account: account({ profiles: [jsProfile] }) });
    await fireEvent.press(await screen.findByTestId('phone-old-send'));
    await fireEvent.changeText(await screen.findByTestId('phone-old-code'), '123456');
    await fireEvent.changeText(await screen.findByTestId('phone-new-number'), '9811112222');
    await fireEvent.press(screen.getByTestId('phone-new-send'));
    expect(await screen.findByTestId('phone-notice')).toHaveTextContent(/took too long/);
    expect(screen.getByTestId('phone-old-send')).toBeTruthy();
  });

  it('"I don\'t have my old number": the same-number SIM tip, then the new number and its code; an agent calls it', async () => {
    const api = fakeApi({
      sendLostOldPhoneOtp: async () => ({ requestId: 'lost-1' }),
      requestLostOldPhoneChange: async () => ({ requested: true, alreadyOpen: false }),
    });
    await renderWithApp(<ChangePhone />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await fireEvent.press(await screen.findByTestId('phone-lost-open'));
    expect(screen.getByTestId('phone-lost-tip')).toHaveTextContent(/SAME number/);
    // No code to the old number is asked for.
    expect(screen.queryByTestId('phone-old-send')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('phone-lost-number'), '9811112222');
    await fireEvent.press(screen.getByTestId('phone-lost-send'));
    await waitFor(() => expect(api.sendLostOldPhoneOtp).toHaveBeenCalledWith('9811112222', undefined));
    expect(api.sendStepUp).not.toHaveBeenCalled();
    await fireEvent.changeText(await screen.findByTestId('phone-lost-code'), '654321');
    await waitFor(() => expect(api.requestLostOldPhoneChange).toHaveBeenCalledWith({ newPhone: '9811112222', requestId: 'lost-1', code: '654321' }));
    expect(await screen.findByTestId('phone-lost-done')).toHaveTextContent(/An agent will call you on your new number/);
    expect(api.requestCallback).not.toHaveBeenCalled();
  });

  it('lost old number: a request already open gets the same answer; an unusable number gets the plain one', async () => {
    const api = fakeApi({
      sendLostOldPhoneOtp: jest.fn(async (phone: string) => {
        if (phone.endsWith('9999')) throw fail(409, 'PHONE_IN_USE');
        return { requestId: 'lost-2' };
      }),
      requestLostOldPhoneChange: async () => ({ requested: true, alreadyOpen: true }),
    });
    await renderWithApp(<ChangePhone />, { api, account: account({ profiles: [jsProfile] }) });
    await fireEvent.press(await screen.findByTestId('phone-lost-open'));
    await fireEvent.changeText(screen.getByTestId('phone-lost-number'), '9811119999');
    await fireEvent.press(screen.getByTestId('phone-lost-send'));
    expect(await screen.findByTestId('phone-lost-error')).toHaveTextContent(/can't be used for your account/);
    await fireEvent.changeText(screen.getByTestId('phone-lost-number'), '9811112222');
    await fireEvent.press(screen.getByTestId('phone-lost-send'));
    await fireEvent.changeText(await screen.findByTestId('phone-lost-code'), '654321');
    expect(await screen.findByTestId('phone-lost-done')).toBeTruthy();
  });

  it('lost old number: Back returns to the code on the current number', async () => {
    await renderWithApp(<ChangePhone />, { account: account({ profiles: [jsProfile] }) });
    await fireEvent.press(await screen.findByTestId('phone-lost-open'));
    await fireEvent.press(screen.getByTestId('phone-lost-back'));
    expect(await screen.findByTestId('phone-old-send')).toBeTruthy();
  });
});
