import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { networkError } from '@/api/errors';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, jsHome, jsProfile, runningJsHome } from '@/test/fixtures';
import { configWith } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J2Home from '../screens/J2Home';
import { V2Provider } from '../store';
import LiveJ2Home, { standingOf } from './LiveJ2Home';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** A signed-in job seeker the server knows as Meena, JS-7001 (made up for the test). */
const meena = { ...jsProfile, id: 'p-9', code: 'JS-7001', displayName: 'Meena' };
const meenaHome = (over: Parameters<typeof jsHome>[0] = {}) => jsHome({ firstName: 'Meena', code: 'JS-7001', ...over });

const draw = (api = fakeApi({ home: async () => meenaHome() }), me = account({ profiles: [meena] })) =>
  renderWithApp(
    <V2Provider>
      <LiveJ2Home />
    </V2Provider>,
    { api, account: me },
  );

describe('the connected job seeker home (LiveJ2Home)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows what the server answered: name, Laboura ID and where the sign-up stands', async () => {
    const api = fakeApi({ home: async () => meenaHome() });
    await draw(api);
    expect(await screen.findByText('Hello, Meena')).toBeTruthy();
    expect(screen.getByText('Laboura ID JS-7001')).toBeTruthy();
    expect(api.home).toHaveBeenCalledWith('p-9');
    expect(screen.getByText('Your sign-up is not finished yet')).toBeTruthy();
    expect(screen.getByTestId('j2-steps')).toHaveTextContent(/Your details.*Done.*Permission.*Not done yet.*Photo.*Not done yet.*ID check.*Not done yet/);
    expect(screen.queryByText(/Jobs to look through will show here soon/)).toBeNull();
    // He did not tick "Laboura may call me": no call is promised.
    expect(screen.getByText('Finish your permission, photo and ID check here. If you get stuck, ask for a call below.')).toBeTruthy();
  });

  it('the next step reads "Not done yet", and an ID a Team Lead is looking at reads "Being checked"', async () => {
    const base = meenaHome();
    if (base.kind !== 'job_seeker') throw new Error('fixture');
    const steps = { ...base.steps, consent: 'in_progress' as const };
    const first = await draw(fakeApi({ home: async () => ({ ...base, steps }) }));
    expect(await screen.findByTestId('j2-steps')).toHaveTextContent(/Permission.*Not done yet/);
    expect(screen.queryByText('Started')).toBeNull();
    expect(screen.getByTestId('j2-finish')).toBeTruthy();
    await first.unmount();

    const waiting = { ...base, idWaitingForTeamLead: true, steps: { ...base.steps, consent: 'done' as const, selfie: 'done' as const, idCheck: 'in_progress' as const } };
    await draw(fakeApi({ home: async () => waiting }));
    expect(await screen.findByText('Laboura is checking your ID')).toBeTruthy();
    expect(screen.getByTestId('j2-steps')).toHaveTextContent(/ID check.*Being checked/);
    expect(screen.queryByTestId('j2-finish')).toBeNull();
  });

  it('shows no sample value: no made-up name, job, money, badge or tab', async () => {
    await draw();
    await screen.findByText('Hello, Meena');
    for (const sample of [/Ravi/, /LB-20481/, /JP Nagar/, /₹/, /Verified/i, /Paid/, /jobs near you/i, /Best match/, /Interviews$/]) expect(screen.queryByText(sample)).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('promises the team\'s call only to someone who agreed to be called', async () => {
    await draw(undefined, account({ contactMe: true, profiles: [meena] }));
    expect(await screen.findByText('Finish your permission, photo and ID check here. Laboura\'s team can also help you on a call.')).toBeTruthy();
  });

  it('a finished and paid sign-up reads as the server says', async () => {
    await draw(fakeApi({ home: async () => runningJsHome({ firstName: 'Meena', code: 'JS-7001' }) }));
    expect(await screen.findByText('Your sign-up is complete')).toBeTruthy();
    expect(screen.getByTestId('j2-steps')).toHaveTextContent(/Fee of ₹499.*Paid/);
  });

  it('"Finish my sign-up" opens the real steps, and is gone once they are done', async () => {
    const first = await draw();
    await fireEvent.press(await screen.findByTestId('j2-finish'));
    expect(router.push).toHaveBeenCalledWith('/v2/J9Verify');
    await first.unmount();
    await draw(fakeApi({ home: async () => runningJsHome({ firstName: 'Meena', code: 'JS-7001' }) }));
    await screen.findByText('Your sign-up is complete');
    expect(screen.queryByTestId('j2-finish')).toBeNull();
  });

  it('with only the fee left it says so, and that nothing is paid here', () => {
    const left = standingOf(meenaHome({ steps: { ...meenaHome().steps, consent: 'done', selfie: 'done', idCheck: 'done' } }), false);
    expect(left.title).toBe('Only the fee is left');
    expect(left.body).toMatch(/nothing is paid here/);
  });

  it('says where the person stands in plain words', () => {
    const booked = standingOf(meenaHome({ interview: { status: 'booked', startsAt: '2026-12-28T05:30:00.000Z', businessName: 'Test Tiffins', address: '12 Test Road', latitude: null, longitude: null, replyDueAt: null } }), false);
    expect(booked.title).toBe('Your interview is booked');
    expect(booked.body).toBe('Mon 28 Dec, 11:00 AM · Test Tiffins · 12 Test Road');
    expect(standingOf(meenaHome({ offer: { startsAt: '2026-12-28T05:30:00.000Z', replyDueAt: '2026-12-27T05:30:00.000Z' } }), false).title).toBe('A business wants to meet you');
    // The server's note for staff about why he is stuck is never shown: only that a call is needed.
    const stuck = standingOf(meenaHome({ stuckReason: 'name didn\'t match' }), true);
    expect(stuck.title).toBe('Our team needs to talk to you');
    expect(stuck.body).not.toMatch(/match/);
  });

  it('"Request a call back" sends a real request', async () => {
    const api = fakeApi({ home: async () => meenaHome(), requestCallback: async () => ({ id: 'cb-1' }) });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j2-callback'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledTimes(1));
    expect(api.requestCallback.mock.calls[0]?.[0]).toEqual({ profileId: 'p-9', topic: 'registration', when: 'now', from: null, to: null });
    expect(await screen.findByText('We got your request. Our team will call you.')).toBeTruthy();
    expect(screen.queryByTestId('j2-callback')).toBeNull();
  });

  it('a call request that fails says so and can be sent again', async () => {
    const request = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue({ id: 'cb-1' });
    const api = fakeApi({ home: async () => meenaHome(), requestCallback: request });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j2-callback'));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    expect(screen.queryByText('We got your request. Our team will call you.')).toBeNull();
    await fireEvent.press(screen.getByTestId('j2-callback'));
    expect(await screen.findByText('We got your request. Our team will call you.')).toBeTruthy();
  });

  it('Me and Help lead to real screens', async () => {
    await draw();
    await fireEvent.press(await screen.findByTestId('j2-me'));
    expect(router.push).toHaveBeenCalledWith('/v2/J8Me');
    await fireEvent.press(screen.getByTestId('j2-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
  });

  it('Interview offers and My jobs lead to their screens', async () => {
    await draw();
    await fireEvent.press(await screen.findByTestId('j2-offers'));
    expect(router.push).toHaveBeenCalledWith('/v2/J5Requests');
    await fireEvent.press(screen.getByTestId('j2-my-jobs'));
    expect(router.push).toHaveBeenCalledWith('/v2/J7MyJobs');
    // Nothing waits and nothing is booked: no button for an offer or an interview.
    expect(screen.queryByTestId('j2-answer')).toBeNull();
    expect(screen.queryByTestId('j2-interview')).toBeNull();
  });

  it('"Jobs for you" is always there: coming soon while it is off, and it asks for no jobs here', async () => {
    const api = fakeApi({ home: async () => meenaHome() });
    const off = await draw(api);
    await screen.findByText('Hello, Meena');
    await waitFor(() => expect(screen.getByTestId('j2-jobs')).toHaveTextContent('Jobs for youComing soon in the app'));
    await fireEvent.press(screen.getByTestId('j2-jobs'));
    expect(router.push).toHaveBeenCalledWith('/v2/J3Jobs');
    expect(api.suitableJobs).not.toHaveBeenCalled();
    await off.unmount();

    await draw(fakeApi({ config: configWith(true), home: async () => meenaHome() }));
    expect(await screen.findByTestId('j2-jobs')).toHaveTextContent('Jobs for youJobs that suit your work and area');
  });

  it('an offer the server reports leads to Interview offers', async () => {
    await draw(fakeApi({ home: async () => meenaHome({ offer: { startsAt: '2026-12-28T05:30:00.000Z', replyDueAt: '2026-12-27T05:30:00.000Z' } }) }));
    expect(await screen.findByText('Interview time: Mon 28 Dec, 11:00 AM. Say yes or no under Interview offers.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j2-answer'));
    expect(router.push).toHaveBeenCalledWith('/v2/J5Requests');
  });

  it('a booked interview leads to that interview', async () => {
    await draw(
      fakeApi({
        home: async () => meenaHome({ interview: { status: 'booked', id: 'iv-7', startsAt: '2026-12-28T05:30:00.000Z', businessName: 'Test Tiffins', address: '12 Test Road', latitude: null, longitude: null, replyDueAt: null } }),
      }),
    );
    await fireEvent.press(await screen.findByTestId('j2-interview'));
    expect(router.push).toHaveBeenCalledWith('/v2/J6Interview?interviewId=iv-7');
  });

  it('a home that cannot be loaded offers a retry', async () => {
    const home = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(meenaHome());
    await draw(fakeApi({ home }));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j2-retry'));
    expect(await screen.findByText('Hello, Meena')).toBeTruthy();
  });

  it('an account with no job seeker profile goes to the start', async () => {
    const api = fakeApi();
    await draw(api, account({ profiles: [bizProfile] }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.home).not.toHaveBeenCalled();
  });

  describe('the switch in J2Home', () => {
    beforeEach(() => {
      process.env.EXPO_PUBLIC_V2 = '1';
    });
    afterEach(() => {
      delete process.env.EXPO_PUBLIC_V2;
    });

    it('the connected build draws the real home', async () => {
      await renderWithApp(
        <V2Provider>
          <J2Home />
        </V2Provider>,
        { api: fakeApi({ home: async () => meenaHome() }), account: account({ profiles: [meena] }) },
      );
      expect(await screen.findByText('Hello, Meena')).toBeTruthy();
      expect(screen.queryByText(/Good morning, Ravi/)).toBeNull();
    });
  });
});
