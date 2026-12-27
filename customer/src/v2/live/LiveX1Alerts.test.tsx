import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { networkError } from '@/api/errors';
import type { InboxMessage, InboxPage, NotificationSettings, PushApi } from '@/push/pushApi';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import type { V2Route } from '../nav';
import X1Alerts from '../screens/X1Alerts';
import { V2Provider } from '../store';
import LiveX1Alerts, { alertDays, alertLook, alertScreen, alertTime, isPaymentAlert } from './LiveX1Alerts';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** A message as the server sends it (made up for the test). */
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

const page = (items: InboxMessage[], unreadCount: number, nextCursor: string | null = null): InboxPage => ({ items, nextCursor, unreadCount });

const settings = (over: Partial<NotificationSettings> = {}): NotificationSettings => ({
  service: true,
  jobUpdates: true,
  promotions: false,
  quietStart: '21:00',
  quietEnd: '09:00',
  dailyCap: 3,
  serviceLocked: false,
  ...over,
});

/** The push API is its own object (not part of `fakeApi`): every call is a jest.fn. */
function fakePushApi(over: Partial<PushApi> = {}): jest.Mocked<PushApi> {
  return {
    inbox: jest.fn(async () => page([], 0)),
    markRead: jest.fn(async () => undefined),
    markAllRead: jest.fn(async () => undefined),
    putDevice: jest.fn(async () => undefined),
    removePushToken: jest.fn(async () => undefined),
    settings: jest.fn(async () => settings()),
    updateSettings: jest.fn(async (change) => settings(change)),
    ...over,
  } as jest.Mocked<PushApi>;
}

const draw = (pushApi: PushApi, me = account({ profiles: [jsProfile] })) =>
  renderWithApp(
    <V2Provider>
      <LiveX1Alerts pushApi={pushApi} />
    </V2Provider>,
    { api: fakeApi(), account: me },
  );

beforeEach(() => {
  jest.clearAllMocks();
});

describe('the connected Alerts (LiveX1Alerts)', () => {
  it('lists the real messages, newest first, with the server\'s words and India time', async () => {
    const older = message({ id: 'm-2', title: 'Older news', body: 'An older message.', createdAt: '2026-11-19T13:35:00.000Z', readAt: '2026-11-20T06:00:00.000Z' });
    const api = fakePushApi({ inbox: jest.fn(async () => page([message(), older], 1)) });
    await draw(api);
    expect(await screen.findByTestId('x1-item-m-1')).toHaveTextContent(/Refund paid.*11:00 AM.*Your refund is paid\./);
    expect(screen.getByTestId('x1-item-m-2')).toHaveTextContent(/Older news.*7:05 PM.*An older message\./);
    // Each day has its heading, and a screen reader hears the full time.
    expect(screen.getByText('Fri 20 Nov')).toBeTruthy();
    expect(screen.getByText('Thu 19 Nov')).toBeTruthy();
    expect(screen.getByTestId('x1-item-m-1').props.accessibilityLabel).toMatch(/Fri 20 Nov, 11:00 AM\. Not read$/);
    expect(api.inbox).toHaveBeenCalledWith(null, 20);
    // The order is the server's own (newest first).
    expect(screen.getAllByTestId(/^x1-item-/).map((row) => row.props.testID)).toEqual(['x1-item-m-1', 'x1-item-m-2']);
    expect(screen.getByTestId('x1-unread')).toHaveTextContent('1 not read');
    expect(screen.getByTestId('x1-unread-dot-m-1')).toBeTruthy();
    expect(screen.queryByTestId('x1-unread-dot-m-2')).toBeNull();
  });

  it('shows no sample alert and no filter of the sample page', async () => {
    await draw(fakePushApi({ inbox: jest.fn(async () => page([message()], 1)) }));
    await screen.findByTestId('x1-item-m-1');
    for (const sample of [/A business is interested in you/, /Interview tomorrow/, /new cook jobs/, /LB-R-2612/, /₹/, /WhatsApp/, /Needs reply/]) expect(screen.queryByText(sample)).toBeNull();
  });

  it('a tap marks the message read and opens the home of the profile it is about', async () => {
    const api = fakePushApi({
      inbox: jest.fn(async () => page([message({ id: 'm-b', kind: 'visit_booked', title: 'Visit booked', profileId: 'p-biz' }), message({ id: 'm-j', profileId: 'p-js', readAt: '2026-11-20T06:00:00.000Z' })], 1)),
    });
    await draw(api, account({ profiles: [jsProfile, bizProfile] }));
    // With more than one profile each message says whose it is.
    await waitFor(() => expect(screen.getByTestId('x1-item-m-b')).toHaveTextContent(/Test Tiffins/));
    expect(screen.getByTestId('x1-item-m-j')).toHaveTextContent(/Ravi/);

    await fireEvent.press(screen.getByTestId('x1-item-m-b'));
    await waitFor(() => expect(api.markRead).toHaveBeenCalledWith('m-b'));
    expect(router.push).toHaveBeenCalledWith('/v2/B2Home');

    // A message that is already read is not marked again.
    await fireEvent.press(screen.getByTestId('x1-item-m-j'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J2Home');
    expect(api.markRead).toHaveBeenCalledTimes(1);
  });

  it('"Mark all read" calls the server', async () => {
    const api = fakePushApi({ inbox: jest.fn(async () => page([message()], 1)) });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('x1-read-all'));
    await waitFor(() => expect(api.markAllRead).toHaveBeenCalledTimes(1));
  });

  it('everything read: no "Mark all read"', async () => {
    await draw(fakePushApi({ inbox: jest.fn(async () => page([message({ readAt: '2026-11-20T06:00:00.000Z' })], 0)) }));
    expect(await screen.findByTestId('x1-unread')).toHaveTextContent('All read');
    expect(screen.queryByTestId('x1-read-all')).toBeNull();
  });

  it('loads older messages on request', async () => {
    const inbox = jest.fn(async (cursor?: string | null) => (cursor === 'c-2' ? page([message({ id: 'm-old', title: 'Much older' })], 1) : page([message()], 1, 'c-2')));
    const api = fakePushApi({ inbox });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('x1-more'));
    expect(await screen.findByTestId('x1-item-m-old')).toHaveTextContent(/Much older/);
    expect(inbox).toHaveBeenCalledWith('c-2', 20);
    expect(screen.getByTestId('x1-item-m-1')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('x1-more')).toBeNull());
  });

  it('an empty inbox says so', async () => {
    const api = fakePushApi();
    await draw(api);
    expect(await screen.findByTestId('x1-empty')).toHaveTextContent('You are up to date');
    expect(screen.queryByTestId('x1-read-all')).toBeNull();
    expect(screen.queryByTestId('x1-unread')).toBeNull();
    expect(api.markRead).not.toHaveBeenCalled();
    expect(api.markAllRead).not.toHaveBeenCalled();
  });

  it('a failed load can be tried again', async () => {
    const inbox = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(page([message()], 1));
    await draw(fakePushApi({ inbox }));
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByTestId('x1-item-m-1')).toBeTruthy();
  });

  it('chooses only the optional alerts, inside the app: nothing about quiet hours or messages outside it', async () => {
    const api = fakePushApi({ settings: jest.fn(async () => settings({ serviceLocked: true, quietStart: '22:00', quietEnd: '08:00', dailyCap: 4 })) });
    await draw(api);
    expect(await screen.findByTestId('x1-settings')).toHaveTextContent(/Which alerts you get.*Alerts show here, inside the app/);
    expect(screen.queryByText(/wait until|a day|notification/i)).toBeNull();
    // Interviews, payments and the status are always kept in the inbox by the server: no switch for them.
    expect(screen.queryByLabelText('Service updates')).toBeNull();
    expect(screen.getByText('Always on')).toBeTruthy();
    expect(screen.getByLabelText('Job updates')).toBeTruthy();
    await fireEvent(screen.getByLabelText('Offers and promotions'), 'valueChange', true);
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ promotions: true }));
    expect(api.updateSettings).toHaveBeenCalledTimes(1);
  });

  it('a business has no switch for job updates: they are only for job seekers', async () => {
    await draw(fakePushApi(), account({ profiles: [bizProfile] }));
    expect(await screen.findByLabelText('Offers and promotions')).toBeTruthy();
    expect(screen.queryByLabelText('Job updates')).toBeNull();
  });

  it('a message opens its own remade screen only when that screen is connected', () => {
    const none = new Set<V2Route>();
    const jobs = new Set<V2Route>(['J5Requests', 'J6Interview', 'J7MyJobs']);
    expect(alertScreen('interview_booked', 'job_seeker', jobs)).toBe('J5Requests');
    expect(alertScreen('interview_reminder_tomorrow', 'job_seeker', jobs)).toBe('J6Interview');
    expect(alertScreen('hit_recorded', 'job_seeker', jobs)).toBe('J7MyJobs');
    expect(alertScreen('joining_confirmed', 'job_seeker', new Set<V2Route>(['J5Requests']))).toBe('J2Home');
    expect(alertScreen('interview_booked', 'job_seeker', none)).toBe('J2Home');
    expect(alertScreen('refund_paid', 'job_seeker', jobs)).toBe('J2Home');
    expect(alertScreen('interview_selected', 'job_seeker', jobs)).toBe('J7MyJobs');
    expect(alertScreen('interview_not_selected', 'job_seeker', jobs)).toBe('J7MyJobs');
    expect(alertScreen('interest_from_business', 'job_seeker')).toBe('J3Jobs');
    expect(alertScreen('interest_both', 'business')).toBe('B3People');
    expect(alertScreen('interview_reminder_soon', 'business', jobs)).toBe('B2Home');
    expect(alertScreen('payout_paid', 'referral_partner', jobs)).toBe('R2Home');
    expect(alertScreen('payout_paid', 'referral_partner')).toBe('R4Payouts');
    expect(alertScreen('referral_joined', 'referral_partner')).toBe('R4Payouts');
    expect(alertScreen('candidates_shared', 'business')).toBe('B3People');
    expect(alertScreen('vacancy_confirmed', 'business')).toBe('B8Setup');
    expect(alertScreen('interview_reminder_soon', 'business')).toBe('B5Hiring');
    expect(alertScreen('joining_confirmed', 'business')).toBe('B6Staff');
    expect(alertScreen('visit_booked', 'business')).toBe('B2Home');
  });

  it('groups by the India day, with Today and Yesterday, and keeps the server\'s order', () => {
    // 21 Nov 2026, 1:00 AM in India is still 20 Nov in UTC.
    const now = new Date('2026-11-20T19:30:00.000Z').getTime();
    const items = [message({ id: 'a', createdAt: '2026-11-20T19:00:00.000Z' }), message({ id: 'b', createdAt: '2026-11-20T18:00:00.000Z' }), message({ id: 'c', createdAt: '2026-11-20T05:30:00.000Z' }), message({ id: 'd', createdAt: '2026-11-18T05:30:00.000Z' }), message({ id: 'e', createdAt: 'not a time' })];
    expect(alertDays(items, now).map((day) => [day.label, day.items.map((item) => item.id).join('')])).toEqual([['Today', 'a'], ['Yesterday', 'bc'], ['Wed 18 Nov', 'd'], ['', 'e']]);
  });

  it('the chips show what is not read and what is about payments, from the messages loaded', async () => {
    const read = '2026-11-20T06:00:00.000Z';
    await draw(fakePushApi({ inbox: jest.fn(async () => page([message(), message({ id: 'm-2', kind: 'interview_booked', readAt: read })], 1)) }));
    await screen.findByTestId('x1-item-m-2');
    await fireEvent.press(screen.getByText('Not read'));
    expect(screen.getByTestId('x1-item-m-1')).toBeTruthy();
    expect(screen.queryByTestId('x1-item-m-2')).toBeNull();
    await fireEvent.press(screen.getByText('Payments'));
    expect(screen.getAllByTestId(/^x1-item-/).map((row) => row.props.testID)).toEqual(['x1-item-m-1']);
    await fireEvent.press(screen.getByText('All'));
    expect(screen.getAllByTestId(/^x1-item-/)).toHaveLength(2);
  });

  it('gives each kind of message its own tile, and one it does not know the bell', () => {
    const kinds = ['interest_both', 'interview_booked', 'meeting_fixed', 'payout_paid', 'joining_confirmed', 'hit_recorded', 'id_check_approved', 'job_match', 'referral_registered'];
    const bell = alertLook('something_new').d;
    for (const kind of kinds) expect(alertLook(kind).d).not.toBe(bell);
    expect(['payment_confirmed', 'refund_paid', 'payout_approved', 'fee_paid', 'referral_paid', 'selected_pay_fee'].every(isPaymentAlert)).toBe(true);
    expect(isPaymentAlert('interview_booked')).toBe(false);
  });

  it('writes the time in 12-hour India time, and nothing for a time it cannot read', () => {
    expect(alertTime('2026-11-20T05:30:00.000Z')).toBe('Fri 20 Nov, 11:00 AM');
    expect(alertTime('not a time')).toBe('');
  });
});

describe('the switch in X1Alerts', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('every other build still draws the sample page, with no providers', async () => {
    await render(
      <V2Provider>
        <X1Alerts />
      </V2Provider>,
    );
    expect(screen.getByTestId('x1-alerts')).toBeTruthy();
    expect(screen.getByText('A business is interested in you')).toBeTruthy();
  });

  it('the connected build draws the real inbox', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(
      <V2Provider>
        <X1Alerts />
      </V2Provider>,
      { api: fakeApi(), account: account({ profiles: [jsProfile] }) },
    );
    expect(await screen.findByTestId('x1-alerts-live')).toBeTruthy();
    expect(screen.queryByTestId('x1-alerts')).toBeNull();
    expect(screen.queryByText('A business is interested in you')).toBeNull();
  });
});
