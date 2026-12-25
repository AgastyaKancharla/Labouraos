import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizHome, bizProfile, refHome, refProfile } from '@/test/fixtures';
import { configWith } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import B7Account from '../screens/B7Account';
import R2Home from '../screens/R2Home';
import { V2Provider } from '../store';
import LiveB2Home, { businessStatus } from './LiveB2Home';
import LiveB7Account from './LiveB7Account';
import LiveR2Home from './LiveR2Home';
import LiveR6Me from './LiveR6Me';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const bizAccount = () => account({ pinSet: true, phoneVerified: false, profiles: [bizProfile] });
const refAccount = () => account({ pinSet: true, phoneVerified: false, profiles: [refProfile] });

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected business home (LiveB2Home)', () => {
  it('shows the server\'s name, Business ID and status, and no sample value', async () => {
    const api = fakeApi({ home: async () => bizHome() });
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api, account: bizAccount() });
    expect(await screen.findByTestId('b2-setup')).toHaveTextContent('Set up and vacanciesYour photos and agreement are still to do');
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['Home', 'People', 'Hiring', 'Account']);
    expect(screen.queryByText(/call me|call back/i)).toBeNull();
    expect(screen.queryByTestId('b2-stopped')).toBeNull();
    expect(api.home).toHaveBeenCalledWith('p-biz');
    expect(screen.getByText('Test Tiffins')).toBeTruthy();
    expect(screen.getByText('Business ID BZ-0318')).toBeTruthy();
    // Nothing of the sample home: its business, its owner, its ID, its people or its money.
    expect(screen.queryByText('Sri Sai Tiffins')).toBeNull();
    expect(screen.queryByText(/BZ-00412/)).toBeNull();
    expect(screen.queryByText(/Suresh/)).toBeNull();
    expect(screen.queryByText(/verified cooks/)).toBeNull();
    expect(screen.queryByText(/₹/)).toBeNull();
    expect(screen.queryByText('VERIFIED')).toBeNull();
  });

  it('says where the business stands in plain words', () => {
    expect(businessStatus(bizHome()).title).toBe('Your photos and agreement are still to do');
    expect(businessStatus(bizHome({ tracker: { ...bizHome().tracker, agreement: 'signed' } })).title).toBe('Your agreement is signed');
    expect(businessStatus(bizHome({ tracker: { ...bizHome().tracker, visit: 'booked' } })).title).toBe('A Laboura visit to your shop is booked');
    expect(businessStatus(bizHome({ tracker: { ...bizHome().tracker, approval: 'approved' } })).title).toBe('Your business is checked');
    expect(businessStatus(bizHome({ tracker: { ...bizHome().tracker, approval: 'paused' } })).title).toBe('Your business is paused');
    expect(businessStatus(bizHome({ suspension: { until: null, permanent: false, reason: null } })).title).toBe('Your business account is on hold');
  });

  it('a business on hold is told so first', async () => {
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ home: async () => bizHome({ suspension: { until: null, permanent: false, reason: null } }) }), account: bizAccount() });
    expect(await screen.findByTestId('b2-stopped')).toHaveTextContent(/Your business account is on hold/);
  });

  it('the tabs, Help and Add a vacancy lead to their screens', async () => {
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ home: async () => bizHome() }), account: bizAccount() });
    await fireEvent.press(await screen.findByTestId('b2-add'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/B8Setup?add=1');
    await fireEvent.press(screen.getByTestId('b2-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByRole('tab', { name: 'Account' }));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/B7Account');
  });

  it('opens set-up and vacancies, Hiring and Your staff', async () => {
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ home: async () => bizHome() }), account: bizAccount() });
    await fireEvent.press(await screen.findByTestId('b2-setup'));
    expect(router.push).toHaveBeenCalledWith('/v2/B8Setup');
    await fireEvent.press(screen.getByTestId('b2-hiring'));
    expect(router.push).toHaveBeenCalledWith('/v2/B5Hiring');
    await fireEvent.press(screen.getByTestId('b2-staff'));
    expect(router.push).toHaveBeenCalledWith('/v2/B6Staff');
  });

  it('people switched off: says there are none to look through yet, and asks for none; switched on: the way to them', async () => {
    const api = fakeApi({ home: async () => bizHome() });
    const off = await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api, account: bizAccount() });
    expect(await screen.findByTestId('b2-people-off')).toHaveTextContent(/No people to look through yet.*under Hiring/);
    expect(screen.queryByTestId('b2-people')).toBeNull();
    expect(api.suitablePeople).not.toHaveBeenCalled();
    await off.unmount();

    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ config: configWith(true), home: async () => bizHome() }), account: bizAccount() });
    await waitFor(() => expect(screen.queryByTestId('b2-people-off')).toBeNull());
    await fireEvent.press(await screen.findByTestId('b2-people'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/B3People');
  });

  it('a job left as a draft by the sign-up: one tap opens it; with the old flow nothing is said', async () => {
    const on = async () => ({ ...(await configWith(true)()), appInterviews: true });
    const shown = await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ config: on, home: async () => bizHome() }), account: bizAccount() });
    expect(await screen.findByTestId('b2-draft')).toHaveTextContent(/Your Cook vacancy is not open yet/);
    await fireEvent.press(screen.getByTestId('b2-draft-go'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/B8Setup?open=1');
    await shown.unmount();

    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ config: configWith(true), home: async () => bizHome() }), account: bizAccount() });
    await screen.findByTestId('b2-people');
    expect(screen.queryByTestId('b2-draft')).toBeNull();
  });

  it('a failed load can be tried again', async () => {
    const home = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue(bizHome());
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api: fakeApi({ home }), account: bizAccount() });
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByTestId('b2-hiring')).toBeTruthy();
    expect(screen.queryByText('boom')).toBeNull();
  });

  it('with no business profile it goes back to the start', async () => {
    const api = fakeApi();
    await renderWithApp(<V2Provider><LiveB2Home /></V2Provider>, { api, account: account({ profiles: [refProfile] }) });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.home).not.toHaveBeenCalled();
  });
});

describe('connected partner home (LiveR2Home)', () => {
  it('shows the server\'s name, code and status, and no sample value', async () => {
    const api = fakeApi({ home: async () => refHome() });
    await renderWithApp(<V2Provider><LiveR2Home /></V2Provider>, { api, account: refAccount() });
    expect(await screen.findByTestId('r2-refer')).toBeTruthy();
    expect(api.home).toHaveBeenCalledWith('p-ref');
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['Home', 'Payouts', 'Me']);
    expect(screen.queryByText(/call me|call back/i)).toBeNull();
    expect(screen.queryByTestId('r2-paused')).toBeNull();
    expect(screen.getByText('Test Partner')).toBeTruthy();
    expect(screen.getByText('Your code RF-0042')).toBeTruthy();
    // The reward is the server's own figure (₹200 in this answer), never the sample's ₹150.
    expect(screen.getByTestId('r2-reward')).toHaveTextContent('You earn ₹200 when a person you referred joins a job.');
    expect(screen.getByTestId('r2-ready')).toHaveTextContent(/4 of 4 checks done/);
    // Nothing of the sample home: its partner, its code, its people or its money.
    expect(screen.queryByText('Ramesh Reddy')).toBeNull();
    expect(screen.queryByText(/RF-00482/)).toBeNull();
    expect(screen.queryByText(/Kiran/)).toBeNull();
    expect(screen.queryByText(/₹150|₹450/)).toBeNull();
    // People and payouts are on their own screens, so none are listed here.
    expect(screen.queryByText(/Suma/)).toBeNull();
  });

  it('opens refer someone, payouts and what is left before being paid', async () => {
    await renderWithApp(<V2Provider><LiveR2Home /></V2Provider>, { api: fakeApi({ home: async () => refHome() }), account: refAccount() });
    await fireEvent.press(await screen.findByTestId('r2-refer'));
    expect(router.push).toHaveBeenCalledWith('/v2/R3Refer');
    await fireEvent.press(screen.getByTestId('r2-payouts'));
    expect(router.push).toHaveBeenCalledWith('/v2/R4Payouts');
    await fireEvent.press(screen.getByTestId('r2-ready'));
    expect(router.push).toHaveBeenCalledWith('/v2/R5Ready');
  });

  it('a paused partner is told so first; Help and Me lead to their screens', async () => {
    await renderWithApp(<V2Provider><LiveR2Home /></V2Provider>, { api: fakeApi({ home: async () => refHome({ paused: true }) }), account: refAccount() });
    expect(await screen.findByTestId('r2-paused')).toHaveTextContent(/Your partner account is paused/);
    await fireEvent.press(screen.getByTestId('r2-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByRole('tab', { name: 'Me' }));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/R6Me');
  });

  it('with no partner profile it goes back to the start', async () => {
    await renderWithApp(<V2Provider><LiveR2Home /></V2Provider>, { api: fakeApi(), account: account({ profiles: [bizProfile] }) });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
  });
});

describe('connected account pages (LiveB7Account, LiveR6Me)', () => {
  it('business: the real name, ID and mobile; Alerts, Help and Delete my account open the remade screens', async () => {
    await renderWithApp(<V2Provider><LiveB7Account /></V2Provider>, { api: fakeApi(), account: bizAccount() });
    expect(await screen.findByTestId('b7-account-name')).toHaveTextContent('Test Tiffins');
    expect(screen.getByTestId('b7-account-code')).toHaveTextContent('ID BZ-0318');
    expect(screen.getByTestId('b7-account-mobile')).toHaveTextContent('Mobile +91 ••••••4321');
    expect(screen.queryByText('Sri Sai Tiffins')).toBeNull();
    expect(screen.queryByText(/29ABCDE1234F1Z5/)).toBeNull();
    expect(screen.queryByText(/9876504321/)).toBeNull();

    await fireEvent.press(screen.getByTestId('b7-account-alerts'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X1Alerts');
    await fireEvent.press(screen.getByTestId('b7-account-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByTestId('b7-account-privacy'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X4Privacy');
    await fireEvent.press(screen.getByTestId('b7-account-delete'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X3Delete');
    // The old Help, Messages and Delete screens are not opened from here any more.
    for (const old of ['/help', '/inbox', '/delete-account']) expect(router.push).not.toHaveBeenCalledWith(old);
  });

  it('business: Log out really signs out, then goes to the start', async () => {
    const api = fakeApi();
    const { store } = await renderWithApp(<V2Provider><LiveB7Account /></V2Provider>, { api, account: bizAccount() });
    await fireEvent.press(await screen.findByTestId('b7-account-logout'));
    await waitFor(() => expect(api.signOut).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(store.token()).toBeNull();
  });

  it('partner: the real name, code and mobile, and Log out really signs out', async () => {
    const api = fakeApi();
    await renderWithApp(<V2Provider><LiveR6Me /></V2Provider>, { api, account: refAccount() });
    expect(await screen.findByTestId('r6-me-name')).toHaveTextContent('Test Partner');
    expect(screen.getByTestId('r6-me-code')).toHaveTextContent('ID RF-0042');
    expect(screen.getByTestId('r6-me-mobile')).toHaveTextContent('Mobile +91 ••••••4321');
    expect(screen.queryByText('Ramesh Reddy')).toBeNull();
    await fireEvent.press(screen.getByTestId('r6-me-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByTestId('r6-me-alerts'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X1Alerts');
    await fireEvent.press(screen.getByTestId('r6-me-delete'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X3Delete');
    expect(router.push).not.toHaveBeenCalledWith('/help');
    await fireEvent.press(screen.getByTestId('r6-me-logout'));
    await waitFor(() => expect(api.signOut).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
  });
});

describe('the switch between the sample and the connected screen', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('every other build still draws the sample account page, with no providers', async () => {
    await render(<V2Provider><B7Account /></V2Provider>);
    expect(screen.getByTestId('b7-logout')).toBeTruthy();
    expect(screen.getAllByText('Sri Sai Tiffins').length).toBeGreaterThan(0);
  });

  it('every other build still draws the sample partner home, with no providers', async () => {
    await render(<V2Provider><R2Home /></V2Provider>);
    expect(screen.getByTestId('r2-refer')).toBeTruthy();
    expect(screen.getAllByText('Ramesh Reddy').length).toBeGreaterThan(0);
  });

  it('the connected build draws the real account page', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><B7Account /></V2Provider>, { api: fakeApi(), account: bizAccount() });
    expect(await screen.findByTestId('b7-account-name')).toHaveTextContent('Test Tiffins');
    expect(screen.queryByText('Sri Sai Tiffins')).toBeNull();
  });

  it('the connected build draws the real partner home', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><R2Home /></V2Provider>, { api: fakeApi({ home: async () => refHome() }), account: refAccount() });
    expect(await screen.findByTestId('r2-ready')).toBeTruthy();
    expect(screen.getByText('Test Partner')).toBeTruthy();
    expect(screen.queryByText('Ramesh Reddy')).toBeNull();
  });
});
