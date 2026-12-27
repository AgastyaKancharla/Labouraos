import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { networkError } from '@/api/errors';
import type { PaymentsView, ProfileDetails } from '@/api/types';
import { defaultPushApi } from '@/push/pushApi';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, jsHome, jsProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J8Me from '../screens/J8Me';
import { V2Provider } from '../store';
import LiveJ8Me, { detailRows, payWanted, workLine } from './LiveJ8Me';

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
    await waitFor(() => expect(screen.getByTestId('j8-name')).toHaveTextContent('Meena Kumari'));
    expect(api.profileDetails).toHaveBeenCalledWith('p-js');
    // The name board: the ID, the saved work and area, and the number, masked.
    expect(screen.getByTestId('j8-who')).toHaveTextContent(/ID JS-1234.*Meena Kumari.*Cook · 5 years, Kitchen helper · new.*BTM Layout.*\+91 ••••••4321/);
    // The number is never shown in full.
    expect(screen.queryByText(/9876504321/)).toBeNull();
    expect(screen.getByTestId('j8-details')).toHaveTextContent(/Full name.*Meena Kumari.*Work and years.*Cook · 5 years, Kitchen helper · new.*Area.*BTM Layout · 560076.*Languages.*Kannada, Hindi/);
  });

  it('shows no sample value and nothing to switch or change', async () => {
    await draw();
    await waitFor(() => expect(screen.getByTestId('j8-name')).toHaveTextContent('Meena Kumari'));
    for (const sample of [/Ravi Kumar/, /83284/, /JP Nagar/, /₹/, /Verified/i, /Fingerprint/, /Change PIN/, /Refund/]) expect(screen.queryByText(sample)).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    // The normal tabs, with no made-up number on them.
    expect(screen.getAllByRole('tab')).toHaveLength(5);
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
    await waitFor(() => expect(screen.getByTestId('j8-name')).toHaveTextContent('Meena Kumari'));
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
    await waitFor(() => expect(screen.getByTestId('j8-name')).toHaveTextContent('Meena Kumari'));
  });

  it('an account with no job seeker profile goes to the start', async () => {
    const api = fakeApi();
    await draw(api, account({ profiles: [bizProfile] }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.profileDetails).not.toHaveBeenCalled();
  });

  it('says "ID check done" and "Photo done" only when the server says so for this person', async () => {
    const first = await draw(fakeApi({ profileDetails: async () => saved, home: async () => runningJsHome() }));
    await waitFor(() => expect(screen.getByTestId('j8-who')).toHaveTextContent(/ID check done.*Photo done/));
    expect(screen.getByTestId('j8-steps')).toHaveTextContent('4 of 4');
    expect(screen.queryByTestId('j8-do-checks')).toBeNull();
    await first.unmount();
    await draw(fakeApi({ profileDetails: async () => saved, home: async () => jsHome() }));
    expect(await screen.findByTestId('j8-steps')).toHaveTextContent('1 of 4');
    expect(screen.getByTestId('j8-who')).not.toHaveTextContent(/ID check done|Photo done/);
    // What is left names no fee, and leads to the check itself.
    expect(screen.queryByText(/\bfee\b|how to pay|₹/i)).toBeNull();
    await fireEvent.press(screen.getByTestId('j8-do-checks'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify');
  });

  it('shows the last payment, a refund and where it goes, as the server sent them', async () => {
    const payments: PaymentsView = {
      due: [],
      paid: [{ id: 'pay-1', kind: 'job_seeker_fee', amountPaise: 49_900, paidAt: '2026-12-01T06:00:00Z', method: 'upi', referenceLast4: '4821', receiptUrl: null, invoiceUrl: null }],
      refunds: [{ id: 'rf-1', amountPaise: 49_900, status: 'approved', dueBy: null, paidAt: null, referenceLast4: null }],
      payoutDetails: { type: 'upi', masked: 'me•••@okaxis' },
    };
    await draw(fakeApi({ profileDetails: async () => saved, payments: async () => payments }));
    expect(await screen.findByTestId('j8-paid-pay-1')).toHaveTextContent(/Interview fee.*Paid on Tue 1 Dec.*₹499/);
    expect(screen.getByTestId('j8-refund-rf-1')).toHaveTextContent(/Refund.*₹499.*Being sent/);
    expect(screen.getByTestId('j8-payout')).toHaveTextContent(/me•••@okaxis/);
    await fireEvent.press(screen.getByTestId('j8-paid-pay-1'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/Q1Payment');
  });

  it('draws the saved pay and details, and marks what is checked from the ID', async () => {
    const full: ProfileDetails = {
      ...saved,
      values: { ...saved.values, dateOfBirth: '1998-05-12', gender: 'female', travelDistanceKm: 5, shiftPreference: 'day', jobType: 'full_time', availableFrom: '2026-01-01', salaryPeriod: 'monthly', minSalary: 1_600_000, maxSalary: 1_800_000 },
      locked: { name: 'id_verified' },
    };
    await draw(fakeApi({ profileDetails: async () => full }));
    expect(await screen.findByTestId('j8-pay')).toHaveTextContent(/₹16,000 – ₹18,000.*Each month/);
    expect(screen.getByTestId('j8-detail-name')).toHaveTextContent(/Meena Kumari.*Checked from your ID/);
    expect(screen.getByTestId('j8-detail-gender')).not.toHaveTextContent(/Checked/);
    expect(detailRows(full, '2026-12-26').map((row) => row.value)).toEqual(['Meena Kumari', '12 May 1998', 'Female', 'Cook · 5 years, Kitchen helper · new', 'BTM Layout · 560076 · up to 5 km', 'Day · Full time', 'Now', 'Kannada, Hindi']);
    expect(payWanted(saved)).toBeNull();
    await fireEvent.press(screen.getByTestId('j8-detail-gender'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J2fSalaryNudge?first=gender');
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
      await waitFor(() => expect(screen.getByTestId('j8-name')).toHaveTextContent('Meena Kumari'));
      expect(screen.queryByText(/Ravi Kumar S/)).toBeNull();
    });
  });
});
