import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { router, usePathname } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { createMemoryStore } from '@/lib/storage';
import type { PushApi } from '@/push/pushApi';
import { PUSH_STRINGS } from '@/push/strings';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { V2Push } from './V2Push';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0', extra: { androidPush: true, eas: { projectId: 'p' } } } } }));

const listeners: { response?: (r: unknown) => void } = {};
const phone = Notifications as jest.Mocked<typeof Notifications>;
const extra = Constants.expoConfig!.extra as { androidPush: boolean };
const at = (path: string) => (usePathname as jest.Mock).mockReturnValue(path);
const api = () => ({ putDevice: jest.fn(async () => undefined), markRead: jest.fn(async () => undefined) }) as unknown as jest.Mocked<PushApi>;
const draw = (pushApi: PushApi) => renderWithApp(<V2Push api={pushApi} storage={createMemoryStore()} />, { account: account({ profiles: [jsProfile, bizProfile] }) });

describe('phone notifications in the remade app', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, 'OS', 'android');
    extra.androidPush = true;
    phone.getPermissionsAsync.mockResolvedValue({ status: 'undetermined' } as never);
    phone.addNotificationResponseReceivedListener.mockImplementation((fn) => {
      listeners.response = fn as never;
      return { remove: jest.fn() } as never;
    });
  });
  afterEach(() => {
    at('/');
    jest.restoreAllMocks();
  });

  it('asks on the Home page, with the reason first', async () => {
    at('/v2/J2Home');
    await draw(api());
    expect(await screen.findByText(PUSH_STRINGS.en['prompt.title'])).toBeTruthy();
    expect(phone.requestPermissionsAsync).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('push-allow'));
    await waitFor(() => expect(phone.requestPermissionsAsync).toHaveBeenCalled());
  });

  it('does not ask in the middle of a sign-up', async () => {
    at('/v2/J1Register');
    const pushApi = api();
    await draw(pushApi);
    await waitFor(() => expect(pushApi.putDevice).toHaveBeenCalled());
    expect(screen.queryByTestId('push-allow')).toBeNull();
  });

  it('never asks in an Android app file that no notification can reach', async () => {
    extra.androidPush = false;
    at('/v2/J2Home');
    const pushApi = api();
    await draw(pushApi);
    expect(screen.queryByTestId('push-allow')).toBeNull();
    expect(pushApi.putDevice).not.toHaveBeenCalled();
  });

  it('a tapped notification opens the page of that message, and marks it read', async () => {
    at('/v2/J2Home');
    const pushApi = api();
    await draw(pushApi);
    await waitFor(() => expect(listeners.response).toBeDefined());
    listeners.response!({ notification: { request: { identifier: 'n-1', content: { data: { messageId: 'm-9', profileId: jsProfile.id, kind: 'interview_booked' } } } } });
    expect(router.push).toHaveBeenCalledWith('/v2/J5Requests');
    expect(pushApi.markRead).toHaveBeenCalledWith('m-9');
  });
});
