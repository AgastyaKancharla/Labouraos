import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { defaultPushApi } from '@/push/pushApi';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { V2Provider } from '../store';
import LiveB7Account from './LiveB7Account';
import LiveR6Me from './LiveR6Me';
import NotYet from './NotYet';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('the Alerts entry of the connected account pages', () => {
  it('business: shows the real number of messages not read yet and opens the remade Alerts', async () => {
    // The push API is its own object: tests read the pretend inbox of the test setup, never the network.
    const inbox = jest.spyOn(defaultPushApi(), 'inbox').mockResolvedValue({ items: [], nextCursor: null, unreadCount: 4 });
    await renderWithApp(
      <V2Provider>
        <LiveB7Account />
      </V2Provider>,
      { api: fakeApi(), account: account({ pinSet: true, phoneVerified: false, profiles: [bizProfile] }) },
    );
    await waitFor(() => expect(screen.getByTestId('b7-account-alerts')).toHaveTextContent(/Alerts.*4 new/));
    expect(inbox).toHaveBeenCalledWith(null, 1);
    await fireEvent.press(screen.getByTestId('b7-account-alerts'));
    expect(router.push).toHaveBeenCalledWith('/v2/X1Alerts');
    inbox.mockRestore();
  });

  it('partner: no number when everything is read', async () => {
    const inbox = jest.spyOn(defaultPushApi(), 'inbox').mockResolvedValue({ items: [], nextCursor: null, unreadCount: 0 });
    await renderWithApp(
      <V2Provider>
        <LiveR6Me />
      </V2Provider>,
      { api: fakeApi(), account: account({ pinSet: true, phoneVerified: false, profiles: [refProfile] }) },
    );
    expect(await screen.findByTestId('r6-me-name')).toHaveTextContent('Test Partner');
    await waitFor(() => expect(inbox).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('r6-me-alerts')).toHaveTextContent('Alerts');
    inbox.mockRestore();
  });
});

describe('the details and money entries of the connected account pages', () => {
  it('business: Edit my details and My payments open for the business', async () => {
    await renderWithApp(
      <V2Provider>
        <LiveB7Account />
      </V2Provider>,
      { api: fakeApi(), account: account({ pinSet: true, phoneVerified: false, profiles: [bizProfile] }) },
    );
    await fireEvent.press(await screen.findByTestId('b7-account-details'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J2fSalaryNudge?for=business');
    await fireEvent.press(screen.getByTestId('b7-account-payments'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/Q1Payment?for=business');
    expect(screen.queryByText(/next version of the app/)).toBeNull();
  });

  it('partner: Edit my details opens for the partner; the money is under Payouts', async () => {
    await renderWithApp(
      <V2Provider>
        <LiveR6Me />
      </V2Provider>,
      { api: fakeApi(), account: account({ pinSet: true, phoneVerified: false, profiles: [refProfile] }) },
    );
    await fireEvent.press(await screen.findByTestId('r6-me-details'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J2fSalaryNudge?for=referral_partner');
    await fireEvent.press(screen.getByTestId('r6-me-payouts'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/R4Payouts');
    expect(screen.queryByTestId('r6-me-payments')).toBeNull();
    expect(screen.queryByText(/next version of the app/)).toBeNull();
  });
});

describe('more than one profile on one number', () => {
  it('opens the other profile, and offers to add the kind that is missing', async () => {
    await renderWithApp(
      <V2Provider>
        <LiveB7Account />
      </V2Provider>,
      { api: fakeApi(), account: account({ pinSet: true, phoneVerified: false, profiles: [bizProfile, refProfile] }), activeProfileId: bizProfile.id },
    );
    await fireEvent.press(await screen.findByTestId('other-profile-p-ref'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/R2Home');
    await fireEvent.press(screen.getByTestId('other-profile-add'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/S2Login?add=1');
  });
});

describe('a page the app does not have (NotYet)', () => {
  it('"Talk to Laboura" opens the remade Help, not the old one', async () => {
    await render(<NotYet />);
    await fireEvent.press(screen.getByTestId('v2-not-yet-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
    expect(router.push).not.toHaveBeenCalledWith('/help');
  });

  it('"Go back" goes back, or to the start when there is nowhere to go back to', async () => {
    await render(<NotYet />);
    await fireEvent.press(screen.getByTestId('v2-not-yet-back'));
    expect(router.replace).toHaveBeenCalledWith('/');
    (router.canGoBack as jest.Mock).mockReturnValueOnce(true);
    await fireEvent.press(screen.getByTestId('v2-not-yet-back'));
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('says so plainly, that nothing was sent or paid, and promises nothing', async () => {
    await render(<NotYet />);
    expect(screen.getByText('This page is not in the app')).toBeTruthy();
    expect(screen.getByText('Do not worry, nothing was sent and nothing was paid.')).toBeTruthy();
    expect(screen.queryByText(/coming soon|still building|yet/i)).toBeNull();
  });
});
