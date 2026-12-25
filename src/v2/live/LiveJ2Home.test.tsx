import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { networkError } from '@/api/errors';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, jsHome, jsProfile, runningJsHome } from '@/test/fixtures';
import { configWith, jobsPage, suitableJob } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J2Home from '../screens/J2Home';
import { V2Provider } from '../store';
import LiveJ2Home, { leftToDo, newsOf } from './LiveJ2Home';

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

  it('opens on the normal home right after sign-up: name, tabs, jobs, interviews; no sign-up list and no call button', async () => {
    const api = fakeApi({ home: async () => meenaHome() });
    await draw(api);
    expect(await screen.findByText('Hello, Meena')).toBeTruthy();
    expect(screen.getByText('Laboura ID JS-7001')).toBeTruthy();
    expect(api.home).toHaveBeenCalledWith('p-9');
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['Home', 'Jobs', 'Interviews', 'Me']);
    expect(screen.queryByText(/not finished/)).toBeNull();
    expect(screen.queryByText('Where your sign-up stands')).toBeNull();
    expect(screen.queryByText(/call back/i)).toBeNull();
    expect(screen.queryByTestId('j2-news')).toBeNull();
    expect(screen.queryByTestId('terms-changed')).toBeNull();
    expect(screen.queryByTestId('deletion-asked')).toBeNull();
  });

  it('shows no sample value: no made-up name, job, money or badge', async () => {
    await draw();
    await screen.findByText('Hello, Meena');
    for (const sample of [/Ravi/, /LB-20481/, /JP Nagar/, /₹/, /Verified/i, /Paid/, /jobs near you/i, /Best match/, /^1$/]) expect(screen.queryByText(sample)).toBeNull();
  });

  it('what is still to do is one small line that opens the real steps, and is never called done', async () => {
    await draw();
    expect(await screen.findByTestId('j2-left')).toHaveTextContent('Your permission, photo and ID checkNeeded before you go to any business');
    await fireEvent.press(screen.getByTestId('j2-left'));
    expect(router.push).toHaveBeenCalledWith('/v2/J9Verify');
  });

  it('the small line follows the server: what is left, an ID being checked, the fee, nothing', () => {
    const base = meenaHome();
    const steps = (over: Partial<typeof base.steps>) => meenaHome({ steps: { ...base.steps, consent: 'done', selfie: 'done', idCheck: 'done', ...over } });
    expect(leftToDo(steps({ selfie: 'not_started', idCheck: 'not_started' }))?.title).toBe('Your photo and ID check');
    expect(leftToDo(steps({ idCheck: 'in_progress' }))?.title).toBe('Your ID check');
    expect(leftToDo({ ...steps({ idCheck: 'in_progress' }), idWaitingForTeamLead: true })).toEqual({ title: 'Your ID is being checked', sub: "Laboura's team will tell you if they need anything else", to: null });
    expect(leftToDo({ ...steps({ idCheck: 'in_progress' }), idWaitingForTeamLead: true, anotherIdRequested: true })?.to).toBe('J9Verify');
    expect(leftToDo(steps({}))).toEqual({ title: 'Your fee of ₹499', sub: "Laboura's team will tell you how to pay. Nothing is charged in the app.", to: 'P1Pay' });
    // Paying switched on by the server, and a payment our team has not matched yet.
    expect(leftToDo(steps({}), true)).toEqual({ title: 'Your fee of ₹499', sub: 'Tap to see how to pay by UPI', to: 'P1Pay' });
    expect(leftToDo({ ...steps({}), payment: { status: 'confirming', amountPaise: 49_900 } }, true)).toMatchObject({ title: 'Your payment is being checked', to: 'P1Pay' });
    expect(leftToDo(runningJsHome())).toBeNull();
  });

  it('news from the server comes first, in plain words', () => {
    expect(newsOf(meenaHome())).toBeNull();
    const booked = newsOf(meenaHome({ interview: { status: 'booked', startsAt: '2026-12-28T05:30:00.000Z', businessName: 'Test Tiffins', address: '12 Test Road', latitude: null, longitude: null, replyDueAt: null } }));
    expect(booked?.title).toBe('Your interview is booked');
    expect(booked?.body).toBe('Mon 28 Dec, 11:00 AM · Test Tiffins · 12 Test Road');
    expect(newsOf(meenaHome({ offer: { startsAt: '2026-12-28T05:30:00.000Z', replyDueAt: '2026-12-27T05:30:00.000Z' } }))?.title).toBe('A business wants to meet you');
    // The server's note for staff about why he is stuck is never shown: only that the team needs to talk to him.
    const stuck = newsOf(meenaHome({ stuckReason: 'name didn\'t match' }));
    expect(stuck?.title).toBe('Our team needs to talk to you');
    expect(stuck?.body).not.toMatch(/match/);
  });

  it('Help, Alerts, the tabs, Interview offers and My jobs lead to their screens', async () => {
    await draw();
    await fireEvent.press(await screen.findByTestId('j2-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByLabelText('Alerts'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X1Alerts');
    await fireEvent.press(screen.getByTestId('j2-offers'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J5Requests');
    await fireEvent.press(screen.getByTestId('j2-my-jobs'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J7MyJobs');
    await fireEvent.press(screen.getByRole('tab', { name: 'Me' }));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/J8Me');
    expect(screen.queryByTestId('j2-answer')).toBeNull();
    expect(screen.queryByTestId('j2-interview')).toBeNull();
  });

  it('jobs switched off: says there are none to look through yet, and asks the server for none', async () => {
    const api = fakeApi({ home: async () => meenaHome() });
    await draw(api);
    expect(await screen.findByTestId('j2-jobs-off')).toHaveTextContent(/No jobs to look through yet.*starts looking for jobs that suit you when your sign-up steps below are done/);
    expect(api.suitableJobs).not.toHaveBeenCalled();
  });

  it('jobs switched off and every step done: the team is really looking, and the page says where the offer shows', async () => {
    await draw(fakeApi({ home: async () => runningJsHome() }));
    expect(await screen.findByTestId('j2-jobs-off')).toHaveTextContent(/team looks for jobs that suit you.*the offer shows under Interviews/);
  });

  it('a paused profile is told so, and nothing says that jobs are being looked for', async () => {
    const base = runningJsHome();
    await draw(fakeApi({ home: async () => runningJsHome({ guarantee: { ...base.guarantee, status: 'deactivated', hits: 3 } }) }));
    expect(await screen.findByTestId('j2-news')).toHaveTextContent(/Your profile is paused.*after 3 warnings.*Talk to Laboura/);
    expect(screen.queryByText('Jobs for you')).toBeNull();
    expect(screen.queryByText(/looks for jobs/)).toBeNull();
  });

  it('changed terms and an open deletion request come first, each with its way on', async () => {
    const legal = { documentKey: 'job_seeker_terms' as const, currentVersion: '1.5', acceptedVersion: '1.4', needsReconsent: true };
    await draw(fakeApi({ home: async () => ({ ...meenaHome(), legal }) }), account({ profiles: [meena], status: 'deletion_requested' }));
    await fireEvent.press(await screen.findByTestId('terms-changed-read'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify?for=job_seeker');
    expect(screen.getByTestId('deletion-asked')).toHaveTextContent(/You asked us to delete your account/);
    await fireEvent.press(screen.getByTestId('deletion-asked-open'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X3Delete');
  });

  it('jobs switched on: the first three, and the way to all of them', async () => {
    const rows = [1, 2, 3, 4].map((n) => suitableJob({ id: `job-${n}` }));
    const api = fakeApi({ config: configWith(true), home: async () => meenaHome(), suitableJobs: async () => jobsPage(rows, { total: 4 }) });
    await draw(api);
    await fireEvent.press(await screen.findByText('See all 4'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/J3Jobs');
    const links = screen.getAllByText('See this job');
    expect(links).toHaveLength(3);
  });

  it('jobs switched on but refused until a step is done: that part says so', async () => {
    await draw(fakeApi({ config: configWith(true), home: async () => meenaHome(), suitableJobs: async () => jobsPage([], { waiting: 'consent' }) }));
    expect(await screen.findByTestId('j2-jobs-waiting')).toHaveTextContent(/Your permission is needed first/);
  });

  it('an offer the server reports leads to Interview offers', async () => {
    await draw(fakeApi({ home: async () => meenaHome({ offer: { startsAt: '2026-12-28T05:30:00.000Z', replyDueAt: '2026-12-27T05:30:00.000Z' } }) }));
    expect(await screen.findByText('Interview time: Mon 28 Dec, 11:00 AM. Say yes or no under Interviews.')).toBeTruthy();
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
