import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { createMemoryStore } from '@/lib/storage';
import { routes } from '@/navigation/routes';
import { InboxScreen, NotificationSettingsCard, PushBridge, targetFor } from './index';
import { PROMPT_LATER_KEY } from './PushBridge';
import type { InboxMessage, NotificationSettings, PushApi } from './pushApi';
import { registerDevice } from './registration';
import { PUSH_STRINGS } from './strings';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const listeners: { response?: (r: unknown) => void } = {};
jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4, DEFAULT: 3, LOW: 2 },
  AndroidNotificationVisibility: { PRIVATE: 0 },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[test-phone-123456]' })),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn((fn: (r: unknown) => void) => {
    listeners.response = fn;
    return { remove: jest.fn() };
  }),
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  clearLastNotificationResponse: jest.fn(),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '1.0.0', extra: { eas: { projectId: 'test-project-id' } } } },
}));

const message = (over: Partial<InboxMessage> = {}): InboxMessage => ({
  id: 'm-1',
  profileId: null,
  kind: 'refund_paid',
  category: 'service',
  priority: 'normal',
  title: 'Refund paid',
  body: 'Your refund is paid.',
  deepLink: '/home',
  data: {},
  createdAt: '2026-11-20T05:30:00.000Z',
  readAt: null,
  ...over,
});

const settings = (over: Partial<NotificationSettings> = {}): NotificationSettings => ({
  service: true, jobUpdates: true, promotions: false, quietStart: '21:00', quietEnd: '09:00', dailyCap: 3, serviceLocked: false, ...over,
});

function fakePushApi(over: Partial<PushApi> = {}): jest.Mocked<PushApi> {
  return {
    inbox: jest.fn(async () => ({ items: [], nextCursor: null, unreadCount: 0 })),
    markRead: jest.fn(async () => undefined),
    markAllRead: jest.fn(async () => undefined),
    putDevice: jest.fn(async () => undefined),
    removePushToken: jest.fn(async () => undefined),
    settings: jest.fn(async () => settings()),
    updateSettings: jest.fn(async (change) => settings(change)),
    ...over,
  } as jest.Mocked<PushApi>;
}

beforeEach(() => {
  jest.clearAllMocks();
  delete listeners.response;
});

describe('push: where a tap goes', () => {
  it('maps the server deep link to an app route, and never to an unknown address', () => {
    expect(targetFor({ deepLink: '/home', profileId: 'p-js' })).toEqual({ route: routes.home, profileId: 'p-js' });
    expect(targetFor({ deepLink: '/inbox' }).route).toBe(routes.inbox);
    expect(targetFor({ deepLink: 'https://evil.example', kind: 'promotion' }).route).toBe(routes.inbox);
    expect(targetFor({ kind: 'interview_booked' }).route).toBe(routes.home);
    expect(targetFor(null)).toEqual({ route: routes.inbox, profileId: null });
    // App v3: by the role of the profile it is about, a message opens its own screen.
    expect(targetFor({ kind: 'interview_booked', deepLink: '/home', interviewId: 'iv-1' }, 'job_seeker').route).toBe('/jobs?entry=iv-1');
    expect(targetFor({ kind: 'interview_booked' }, 'business').route).toBe(routes.hiring);
    expect(targetFor({ kind: 'payment_confirmed' }, 'job_seeker').route).toBe(routes.payments);
    expect(targetFor({ kind: 'payout_paid' }, 'referral_partner').route).toBe(routes.referrals);
    // 21 Dec 2026: a failed payout opens Earnings (the server's deepLink), where the amount and the fix are.
    expect(targetFor({ kind: 'payout_failed', deepLink: '/earnings' }, 'referral_partner').route).toBe(routes.earnings);
    expect(targetFor({ kind: 'payout_failed' }).route).toBe(routes.earnings);
    // 21 Dec 2026: "payout details changed" opens where the change can be cancelled.
    expect(targetFor({ kind: 'payout_details_changed', deepLink: '/home' }, 'referral_partner').route).toBe(routes.earnings);
    expect(targetFor({ kind: 'payout_details_changed', deepLink: '/home' }, 'job_seeker').route).toBe(routes.payments);
    expect(targetFor({ kind: 'payout_details_active', deepLink: '/home' }, 'business').route).toBe(routes.payments);
    // In-app chat (21 Dec 2026): "Laboura replied to your chat" opens the chat.
    expect(targetFor({ kind: 'app_chat_reply', deepLink: '/chat', profileId: 'p-js' }, 'job_seeker')).toEqual({ route: routes.chat, profileId: 'p-js' });
    expect(targetFor({ kind: 'app_chat_reply', deepLink: '/home' }).route).toBe(routes.chat);
    expect(targetFor({ deepLink: '/chat' }).route).toBe(routes.chat);
    expect(targetFor({ kind: 'vacancy_confirmed', vacancyId: 'v-1' }, 'business').route).toBe(routes.vacancyView('v-1'));
    expect(targetFor({ kind: 'promotion' }, 'job_seeker').route).toBe(routes.inbox);
  });

  it('has every push and inbox word in English, and only English (rev 193)', () => {
    expect(Object.keys(PUSH_STRINGS)).toEqual(['en', 'hi', 'kn', 'te', 'ta', 'ml']);
    for (const value of Object.values(PUSH_STRINGS.en)) expect(value.trim()).not.toBe('');
  });
});

describe('push: registering this phone', () => {
  it('sends the Expo push token with the project id from the app config', async () => {
    const api = fakePushApi();
    await expect(registerDevice(api)).resolves.toBe('ExponentPushToken[test-phone-123456]');
    expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'test-project-id' });
    expect(api.putDevice).toHaveBeenCalledWith(
      expect.objectContaining({ pushToken: 'ExponentPushToken[test-phone-123456]', pushPermission: 'granted', appVersion: '1.0.0' }),
    );
  });

  it('reports a refused permission without a token', async () => {
    const api = fakePushApi();
    await registerDevice(api, 'denied');
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(api.putDevice).toHaveBeenCalledWith(expect.objectContaining({ pushToken: null, pushPermission: 'denied' }));
  });

  it('never throws when the token cannot be had', async () => {
    (Notifications.getExpoPushTokenAsync as jest.Mock).mockRejectedValueOnce(new Error('no play services'));
    await expect(registerDevice(fakePushApi())).resolves.toBeNull();
  });
});

describe('push: PushBridge', () => {
  it('after sign-in, registers the token when permission is already given', async () => {
    const api = fakePushApi();
    await renderWithApp(<PushBridge api={api} storage={createMemoryStore()} />, { account: account({ profiles: [jsProfile] }) });
    await waitFor(() => expect(api.putDevice).toHaveBeenCalledWith(expect.objectContaining({ pushPermission: 'granted' })));
    expect(screen.queryByTestId('push-prompt')).toBeNull();
  });

  it('explains first, then asks; "Not now" waits a week', async () => {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'undetermined' });
    const api = fakePushApi();
    const storage = createMemoryStore();
    await renderWithApp(<PushBridge api={api} storage={storage} />, { account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByText(PUSH_STRINGS.en['prompt.title'])).toBeTruthy();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId('push-later'));
    await waitFor(async () => expect(await storage.getItem(PROMPT_LATER_KEY)).toBeTruthy());
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
  });

  it('"Allow" asks the phone and registers the token', async () => {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'undetermined' });
    const api = fakePushApi();
    await renderWithApp(<PushBridge api={api} storage={createMemoryStore()} />, { account: account({ profiles: [jsProfile] }) });
    fireEvent.press(await screen.findByTestId('push-allow'));
    await waitFor(() => expect(api.putDevice).toHaveBeenCalledWith(expect.objectContaining({ pushToken: 'ExponentPushToken[test-phone-123456]' })));
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalled();
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
  });

  it('a tap opens the right screen and marks the message read', async () => {
    const api = fakePushApi();
    await renderWithApp(<PushBridge api={api} storage={createMemoryStore()} />, { account: account({ profiles: [jsProfile, bizProfile] }) });
    await waitFor(() => expect(listeners.response).toBeDefined());
    listeners.response!({
      notification: { request: { identifier: 'n-1', content: { data: { messageId: 'm-9', deepLink: '/home', profileId: 'p-biz', kind: 'visit_booked' } } } },
    });
    expect(router.push).toHaveBeenCalledWith(routes.home);
    expect(api.markRead).toHaveBeenCalledWith('m-9');
  });
});

describe('push: InboxScreen', () => {
  it('groups Today and Earlier, calls the last filter Account and explains where updates come', async () => {
    const api = fakePushApi({
      inbox: jest.fn(async () => ({ items: [message({ id: 'm-new', createdAt: new Date().toISOString(), title: 'Just now' }), message({ id: 'm-old', title: 'Old news' })], nextCursor: null, unreadCount: 2 })),
    });
    await renderWithApp(<InboxScreen api={api} />, { account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('inbox-section-today')).toHaveTextContent('Today');
    expect(screen.getByTestId('inbox-section-earlier')).toHaveTextContent('Earlier');
    expect(screen.getByTestId('inbox-filter-updates')).toHaveTextContent('Account');
    expect(screen.getByTestId('inbox-footer')).toHaveTextContent(/WhatsApp/);
  });

  it('lists messages with the unread count, and opens one', async () => {
    const api = fakePushApi({
      inbox: jest.fn(async () => ({ items: [message(), message({ id: 'm-2', readAt: '2026-11-20T06:00:00.000Z', title: 'Older' })], nextCursor: null, unreadCount: 1 })),
    });
    await renderWithApp(<InboxScreen api={api} />, { account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByText('Refund paid')).toBeTruthy();
    expect(screen.getByTestId('inbox-unread').props.children).toBe(PUSH_STRINGS.en['inbox.unread'].replace('{count}', '1'));
    fireEvent.press(screen.getByTestId('inbox-item-m-1'));
    await waitFor(() => expect(api.markRead).toHaveBeenCalledWith('m-1'));
    expect(router.push).toHaveBeenCalledWith(routes.home);
  });

  it('colours each notification type; an urgent one gets the red "Urgent" chip', async () => {
    const api = fakePushApi({
      inbox: jest.fn(async () => ({ items: [message(), message({ id: 'm-3', kind: 'interview_booked', priority: 'urgent' })], nextCursor: null, unreadCount: 2 })),
    });
    await renderWithApp(<InboxScreen api={api} />, { account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('inbox-icon-m-1-royal', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('inbox-icon-m-3-orange', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('inbox-urgent-m-3')).toHaveTextContent(PUSH_STRINGS.en['inbox.urgent']);
  });

  it('app v3: filters by kind, groups repeats, tags the profile and opens the exact screen', async () => {
    const api = fakePushApi({
      inbox: jest.fn(async () => ({
        items: [
          message({ id: 'm-a', kind: 'interview_booked', title: 'Interview booked', profileId: 'p-js', data: { interviewId: 'iv-7' } }),
          message({ id: 'm-b', kind: 'payment_confirmed', title: 'Payment received', profileId: 'p-js' }),
          message({ id: 'm-c', kind: 'payment_confirmed', title: 'Payment received', profileId: 'p-js' }),
          message({ id: 'm-d', kind: 'promotion', title: 'News' }),
        ],
        nextCursor: null,
        unreadCount: 4,
      })),
    });
    await renderWithApp(<InboxScreen api={api} />, { account: account({ profiles: [jsProfile, bizProfile] }) });
    expect(await screen.findByTestId('inbox-item-m-a')).toHaveTextContent(/Ravi/);
    expect(screen.getByTestId('inbox-more-like-m-b')).toHaveTextContent('+1 more like this');
    expect(screen.queryByTestId('inbox-item-m-c')).toBeNull();
    await fireEvent.press(screen.getByTestId('inbox-filter-payments'));
    expect(screen.queryByTestId('inbox-item-m-a')).toBeNull();
    expect(screen.getByTestId('inbox-item-m-b')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('inbox-filter-jobs'));
    fireEvent.press(screen.getByTestId('inbox-item-m-a'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/jobs?entry=iv-7'));
  });

  it('marks all read', async () => {
    const api = fakePushApi({ inbox: jest.fn(async () => ({ items: [message()], nextCursor: null, unreadCount: 1 })) });
    await renderWithApp(<InboxScreen api={api} />, { account: account({ profiles: [jsProfile] }) });
    fireEvent.press(await screen.findByTestId('inbox-mark-all'));
    await waitFor(() => expect(api.markAllRead).toHaveBeenCalled());
  });

  it('shows an empty inbox', async () => {
    await renderWithApp(<InboxScreen api={fakePushApi()} />, { account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByText(PUSH_STRINGS.en['inbox.empty'])).toBeTruthy();
  });

  it('app v3: the switches live in Settings now; Messages links there', async () => {
    const api = fakePushApi();
    await renderWithApp(<InboxScreen api={api} />, { account: account({ profiles: [jsProfile] }) });
    expect(screen.queryByTestId('setting-service')).toBeNull();
    await fireEvent.press(await screen.findByTestId('inbox-settings'));
    expect(router.push).toHaveBeenCalledWith('/settings');
  });

  it('the Service switch is locked while a guarantee runs; Promotions can be turned on; the quiet hours are the server\'s', async () => {
    const api = fakePushApi({ settings: jest.fn(async () => settings({ serviceLocked: true, quietStart: '22:00', quietEnd: '08:00', dailyCap: 4 })) });
    await renderWithApp(<NotificationSettingsCard api={api} />, { account: account({ profiles: [jsProfile] }) });
    const service = await screen.findByTestId('setting-service');
    expect(service.props.disabled).toBe(true);
    expect(screen.getByText(PUSH_STRINGS.en['settings.serviceLocked'])).toBeTruthy();
    expect(screen.getByTestId('settings-quiet')).toHaveTextContent(/between 22:00 and 08:00 wait until 08:00.*At most 4 a day/);
    fireEvent(screen.getByTestId('setting-promotions'), 'valueChange', true);
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ promotions: true }));
  });
});
