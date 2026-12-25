import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { networkError } from '@/api/errors';
import type { ProfileDetails } from '@/api/types';
import { defaultPushApi } from '@/push/pushApi';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J8Me from '../screens/J8Me';
import { V2Provider } from '../store';
import LiveJ8Me, { workLine } from './LiveJ8Me';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** What the server keeps for this job seeker (made up for the test). */
const saved: ProfileDetails = {
  profileId: 'p-js',
  kind: 'job_seeker',
  code: 'JS-1234',
  canEdit: true,
  values: {
    name: 'Meena Kumari',
    locality: 'BTM Layout',
    pincode: '560076',
    trades: [
      { trade: 'Cook', years: 5 },
      { trade: 'Kitchen helper', years: 0 },
    ],
    spokenLanguages: ['Kannada', 'Hindi'],
  },
  locked: {},
};

const draw = (api = fakeApi({ profileDetails: async () => saved }), me = account({ profiles: [jsProfile] })) =>
  renderWithApp(
    <V2Provider>
      <LiveJ8Me />
    </V2Provider>,
    { api, account: me },
  );

describe('the connected "Me" of a job seeker (LiveJ8Me)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows who is signed in: the saved name, the masked number and the Laboura ID', async () => {
    const api = fakeApi({ profileDetails: async () => saved });
    await draw(api);
    expect(await screen.findByText('Meena Kumari')).toBeTruthy();
    expect(api.profileDetails).toHaveBeenCalledWith('p-js');
    expect(screen.getByTestId('j8-who')).toHaveTextContent(/Mobile number.*\+91 ••••••4321.*Laboura ID.*JS-1234/);
    // The number is never shown in full.
    expect(screen.queryByText(/9876504321/)).toBeNull();
    expect(screen.getByTestId('j8-details')).toHaveTextContent(/Work.*Cook · 5 years, Kitchen helper · new.*Area.*BTM Layout · 560076.*Languages.*Kannada, Hindi/);
  });

  it('shows no sample value and nothing to switch or change', async () => {
    await draw();
    await screen.findByText('Meena Kumari');
    for (const sample of [/Ravi Kumar/, /83284/, /JP Nagar/, /₹/, /Verified/i, /Fingerprint/, /Change PIN/, /Refund/]) expect(screen.queryByText(sample)).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    // The normal tabs, with no made-up number on them.
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    expect(screen.queryByText(/^1$/)).toBeNull();
  });

  it('Alerts, Help and Delete my account open the remade screens; Privacy stays as it is', async () => {
    await draw();
    await fireEvent.press(await screen.findByTestId('j8-alerts'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X1Alerts');
    await fireEvent.press(screen.getByTestId('j8-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByTestId('j8-privacy'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X4Privacy');
    await fireEvent.press(screen.getByTestId('j8-delete'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X3Delete');
    // The old Help, Messages and Delete screens are not opened from here any more.
    for (const old of ['/help', '/inbox', '/delete-account']) expect(router.push).not.toHaveBeenCalledWith(old);
  });

  it('Edit my details and My payments open their connected screens', async () => {
    await draw();
    await fireEvent.press(await screen.findByTestId('j8-edit'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J2fSalaryNudge');
    await fireEvent.press(screen.getByTestId('j8-payments'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/Q1Payment');
    // Changing a detail no longer goes through Help.
    expect(screen.queryByText(/To change a detail, ask our team/)).toBeNull();
  });

  it('the Alerts entry shows the real number of messages not read yet, and none when all are read', async () => {
    // The push API is its own object: tests read the pretend inbox of the test setup, never the network.
    const inbox = jest.spyOn(defaultPushApi(), 'inbox').mockResolvedValue({ items: [], nextCursor: null, unreadCount: 3 });
    const first = await draw();
    await waitFor(() => expect(screen.getByTestId('j8-alerts')).toHaveTextContent(/3 new/));
    expect(inbox).toHaveBeenCalledWith(null, 1);
    await first.unmount();

    inbox.mockResolvedValue({ items: [], nextCursor: null, unreadCount: 0 });
    await draw();
    await screen.findByText('Meena Kumari');
    await waitFor(() => expect(inbox).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('j8-alerts')).not.toHaveTextContent(/new/);
    inbox.mockRestore();
  });

  it('"Log out" really signs out, then goes to the start', async () => {
    const api = fakeApi({ profileDetails: async () => saved });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j8-logout'));
    await waitFor(() => expect(api.signOut).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
  });

  it('details that cannot be loaded do not hide who is signed in or the way out', async () => {
    const details = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(saved);
    await draw(fakeApi({ profileDetails: details }));
    // The name the account itself carries, until the details load.
    expect(await screen.findByTestId('j8-name')).toHaveTextContent('Ravi');
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    expect(screen.getByTestId('j8-logout')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j8-details-retry'));
    expect(await screen.findByText('Meena Kumari')).toBeTruthy();
  });

  it('an account with no job seeker profile goes to the start', async () => {
    const api = fakeApi();
    await draw(api, account({ profiles: [bizProfile] }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.profileDetails).not.toHaveBeenCalled();
  });

  it('writes the saved work in plain words', () => {
    expect(workLine(saved)).toBe('Cook · 5 years, Kitchen helper · new');
    expect(workLine({ ...saved, values: { trades: [{ trade: 'other', otherName: 'Tailor', years: 1 }] } })).toBe('Tailor · 1 year');
    expect(workLine({ ...saved, values: {} })).toBeNull();
    expect(workLine(undefined)).toBeNull();
  });

  describe('the switch in J8Me', () => {
    beforeEach(() => {
      process.env.EXPO_PUBLIC_V2 = '1';
    });
    afterEach(() => {
      delete process.env.EXPO_PUBLIC_V2;
    });

    it('the connected build draws the real "Me"', async () => {
      await renderWithApp(
        <V2Provider>
          <J8Me />
        </V2Provider>,
        { api: fakeApi({ profileDetails: async () => saved }), account: account({ profiles: [jsProfile] }) },
      );
      expect(await screen.findByText('Meena Kumari')).toBeTruthy();
      expect(screen.queryByText(/Ravi Kumar S/)).toBeNull();
    });
  });
});
