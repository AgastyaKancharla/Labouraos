import { Linking } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { networkError } from '@/api/errors';
import type { Match, Meeting } from '@/api/meetings';
import type { Journey, JourneyEntry, ProfileDetails } from '@/api/types';
import { defaultPushApi, type InboxMessage } from '@/push/pushApi';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, jsHome, jsProfile, runningJsHome } from '@/test/fixtures';
import { configWith, jobsPage, suitableJob } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J2Home from '../screens/J2Home';
import { V2Provider } from '../store';
import { nextMeeting, seekerFacts } from './designSeeker';
import LiveJ2Home, { leftToDo, matchNews, newsOf } from './LiveJ2Home';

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

/** What Meena saved, as GET …/details answers it. */
const saved: ProfileDetails = {
  profileId: 'p-9',
  kind: 'job_seeker',
  code: 'JS-7001',
  canEdit: true,
  values: {
    name: 'Meena Kumari', locality: 'BTM Layout', travelDistanceKm: 10, trades: [{ trade: 'Cook', years: 5 }, { trade: 'other', otherName: 'Tailor', years: 0 }],
    minSalary: 1_800_000, maxSalary: 2_200_000, salaryPeriod: 'monthly', shiftPreference: 'day', jobType: 'full_time', spokenLanguages: ['Kannada', 'Hindi'],
  },
  locked: {},
};

/** An older server: no field for jobs and people, paid interviews or UPI payment. */
const oldServer = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false });
const meetingsOn = async () => ({ ...(await configWith(true)()), appInterviews: true, support: { phone: '+91 80000 00000', email: null } });

const LATER = '2099-01-02T05:30:00.000Z';
const meeting = (over: Partial<Meeting> = {}): Meeting => ({
  id: 'm-1', state: 'waiting_seeker', timesOffered: [LATER], timeChosen: null, payBy: '2099-01-01T06:00:00.000Z', startsAt: null, needs: { payment: true, idCheck: true, idWithTeam: false }, ...over,
});
const match = (over: Partial<Match> = {}): Match => ({
  key: 'v-1', vacancyId: 'v-1', job: { trade: 'Cook', roleTitle: null, area: 'Test Nagar', salaryMinPaise: 1_500_000, salaryMaxPaise: 1_800_000, salaryPeriod: 'monthly' }, person: null, place: null, meeting: meeting(), ...over,
});
const news = (over: Partial<InboxMessage> = {}): InboxMessage => ({
  id: 'a-1', profileId: 'p-9', kind: 'interview_not_selected', category: 'service', priority: 'normal', title: 'Test news', body: 'Test words.', deepLink: null, data: {}, createdAt: '2026-11-20T05:30:00.000Z', readAt: null, ...over,
});
const step = (over: Partial<JourneyEntry> & Pick<JourneyEntry, 'id' | 'kind'>): JourneyEntry => ({
  at: '2026-12-05T06:00:00Z', trade: 'Cook', area: 'BTM Layout', salaryMinPaise: null, salaryMaxPaise: null, salaryPeriod: 'monthly', startsAt: null, replyDueAt: null, businessName: 'Test Tiffins', address: null,
  latitude: null, longitude: null, result: null, resultReason: null, selectedSalaryPaise: null, joiningDate: null, hit: false, interviewId: null, canReply: false, canAskTimeChange: false, timeChangeRequested: false, cancelReason: null, newStartsAt: null, ...over,
});

describe('the connected job seeker home (LiveJ2Home)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens on the normal home right after sign-up: name, tabs, jobs, interviews; no sign-up list and no call button', async () => {
    const api = fakeApi({ home: async () => meenaHome() });
    await draw(api);
    expect(await screen.findByText('Hello, Meena')).toBeTruthy();
    expect(screen.getByTestId('j2-id-card')).toHaveTextContent(/ID JS-7001/);
    expect(api.home).toHaveBeenCalledWith('p-9');
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['Home', 'Jobs', 'Interviews', 'Me', 'Contact']);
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
    for (const sample of [/Ravi/, /LB-20481/, /JP Nagar/, /₹/, /^Verified$/, /Verified business/, /Paid/, /jobs near you/i, /Best match/, /by bike/, /3 jobs/, /30 days/, /9 am/, /^1$/]) expect(screen.queryByText(sample)).toBeNull();
    expect(screen.getByTestId('j2-id-state')).toHaveTextContent('Not verified yet');
  });

  it('what is still to do is one small line that opens the real steps, and is never called done', async () => {
    await draw();
    expect(await screen.findByTestId('j2-left')).toHaveTextContent(/Do this first.*Your permission, photo and ID check.*Finish it now and be ready for your first interview.*Do it now/);
    await fireEvent.press(screen.getByTestId('j2-left-go'));
    expect(router.push).toHaveBeenCalledWith('/v2/J9Verify');
  });

  it('the ID card shows the saved details, and only the server\'s ID check makes it "VERIFIED"', async () => {
    const api = fakeApi({ home: async () => meenaHome(), profileDetails: async () => saved });
    const first = await draw(api);
    expect(await screen.findByText('Meena Kumari')).toBeTruthy();
    expect(api.profileDetails).toHaveBeenCalledWith('p-9');
    const card = screen.getByTestId('j2-id-card');
    expect(card).toHaveTextContent(/Not verified yet.*Add photo.*Meena Kumari.*Cook · 5 years, Tailor · new.*BTM Layout · up to 10 km away.*Wants ₹18,000 to ₹22,000 a month.*Day shift · Full time.*ID JS-7001.*Kannada, Hindi/);
    await fireEvent.press(card);
    expect(router.push).toHaveBeenLastCalledWith('/v2/J2fSalaryNudge');
    await first.unmount();

    // The photo alone verifies nothing.
    const base = meenaHome();
    const second = await draw(fakeApi({ home: async () => meenaHome({ steps: { ...base.steps, selfie: 'done', idCheck: 'in_progress' } }) }));
    expect(await screen.findByTestId('j2-id-state')).toHaveTextContent('Not verified yet');
    expect(screen.queryByText('Add photo')).toBeNull();
    await second.unmount();

    await draw(fakeApi({ home: async () => runningJsHome() }));
    expect(await screen.findByTestId('j2-id-state')).toHaveTextContent('Verified');
  });

  it('a detail that was not saved is left out of the card', () => {
    expect(seekerFacts(undefined)).toEqual({ name: null, trades: [], work: null, area: null, travelKm: null, monthPaise: null, pay: null, shift: null, jobType: null, languages: null, wants: [] });
    expect(seekerFacts({ ...saved, values: { trades: [{ trade: 'other', otherName: null, years: 2 }], minSalary: 90_000, salaryPeriod: 'daily' } })).toMatchObject({ work: null, pay: '₹900 a day', monthPaise: null });
  });

  it('the small line follows the server: what is left, an ID being checked, a payment being checked, nothing; never a fee to pay', () => {
    const base = meenaHome();
    const steps = (over: Partial<typeof base.steps>) => meenaHome({ steps: { ...base.steps, consent: 'done', selfie: 'done', idCheck: 'done', ...over } });
    expect(leftToDo(steps({ selfie: 'not_started', idCheck: 'not_started' }))).toEqual({ title: 'Your photo and ID check', sub: 'Finish it now and be ready for your first interview', to: 'J9Verify' });
    expect(leftToDo(steps({ idCheck: 'in_progress' }))?.title).toBe('Your ID check');
    expect(leftToDo({ ...steps({ idCheck: 'in_progress' }), idWaitingForTeamLead: true })).toEqual({ title: 'Your ID is being checked', sub: 'Our team is checking the ID you sent. We tell you here when it is done.', to: null });
    expect(leftToDo({ ...steps({ idCheck: 'in_progress' }), idWaitingForTeamLead: true, anotherIdRequested: true })?.to).toBe('J9Verify');
    // Not paid is not "to do": the card of an interview that waits asks for the fee.
    expect(leftToDo(steps({}))).toBeNull();
    expect(leftToDo({ ...steps({}), payment: { status: 'confirming', amountPaise: 49_900 } })).toMatchObject({ title: 'Your payment is being checked', to: 'P1Pay' });
    expect(leftToDo(runningJsHome())).toBeNull();
  });

  it('news from the server comes first, in plain words', () => {
    expect(newsOf(meenaHome())).toBeNull();
    expect(newsOf(meenaHome({ offer: { startsAt: '2026-12-28T05:30:00.000Z', replyDueAt: '2026-12-27T05:30:00.000Z' } }))).toMatchObject({ title: 'A business wants to meet you', when: 'Reply by Sun 27 Dec, 11:00 AM' });
    expect(newsOf(meenaHome({ interviewAccepted: { startsAt: '2026-12-28T05:30:00.000Z' } }))?.body).toBe('Mon 28 Dec, 11:00 AM. The details of the business are on their way.');
    expect(newsOf(meenaHome({ interviewTimePassed: true }))?.title).toBe('Your interview needs a new time');
    // The server's note for staff about why he is stuck is never shown: only that the team needs to talk to him.
    const stuck = newsOf(meenaHome({ stuckReason: 'name didn\'t match' }));
    expect(stuck?.title).toBe('We would like to talk to you');
    expect(stuck?.body).not.toMatch(/match/);
  });

  it('a match: the one that waits for this person first, with its own words; one that waits for the business is calm', () => {
    const now = Date.parse('2098-12-31T06:00:00.000Z');
    expect(matchNews([], now)).toBeNull();
    expect(matchNews([match()], now)).toMatchObject({ id: 'j2-match', title: 'An interview is waiting for you', about: 'Cook · Test Nagar · ₹15,000 to ₹18,000 a month', tone: 'due' });
    expect(matchNews([match({ meeting: meeting({ state: 'accepted' }) })], now)?.title).toBe('Confirm your interview');
    expect(matchNews([match(), match({ key: 'v-2', meeting: meeting({ state: 'answer_due', payBy: null }) })], now)?.title).toBe('How did the interview go?');
    expect(matchNews([match({ meeting: null })], now)).toMatchObject({ id: 'j2-match-waiting', title: 'Both said yes', body: 'The business picks the interview times next. You pay nothing now.' });
    expect(matchNews([match({ meeting: meeting({ state: 'selected' }) })], now, true)).toBeNull();
    expect(matchNews([match({ meeting: meeting({ state: 'not_taken' }) })], now)).toBeNull();
  });

  it('Help, Alerts and the tabs lead to their screens', async () => {
    await draw();
    await fireEvent.press(await screen.findByTestId('j2-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByLabelText('Alerts'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X1Alerts');
    await fireEvent.press(screen.getByRole('tab', { name: 'Interviews' }));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/J5Requests');
    await fireEvent.press(screen.getByRole('tab', { name: 'Me' }));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/J8Me');
    expect(screen.queryByTestId('j2-answer')).toBeNull();
    expect(screen.queryByTestId('j2-interview')).toBeNull();
  });

  it('an older server with everything off: a calm page, no word about a fee or sign-up steps, and nothing asked that it does not have', async () => {
    const api = fakeApi({ home: async () => meenaHome(), config: oldServer, profileDetails: async () => saved });
    await draw(api);
    expect(await screen.findByTestId('j2-jobs-off')).toHaveTextContent(/Jobs that suit you will show here.*When a business wants to meet you, we tell you/);
    expect(api.suitableJobs).not.toHaveBeenCalled();
    expect(api.matches).not.toHaveBeenCalled();
    for (const never of [/fee/i, /pay /i, /₹499/, /sign-up/i, /steps/i]) expect(screen.queryByText(never)).toBeNull();
    expect(screen.getByTestId('j2-id-card')).toHaveTextContent(/Meena Kumari/);
    await fireEvent.press(screen.getByTestId('j2-id-card'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J2fSalaryNudge');
  });

  it('an Aadhaar whose name differs: a card near the top says it is being checked and why, and who to talk to', async () => {
    const base = meenaHome();
    await draw(fakeApi({ home: async () => ({ ...base, steps: { ...base.steps, consent: 'done', selfie: 'done', idCheck: 'in_progress' }, idPartlyVerified: true, idWaitingForTeamLead: true }) }));
    expect(await screen.findByTestId('j2-left')).toHaveTextContent(/Your ID is being checked.*Your Aadhaar is genuine\. Its name is written differently.*Photo done.*ID received/);
    expect(screen.getByTestId('j2-id-state')).toHaveTextContent('ID being checked');
    await fireEvent.press(screen.getByTestId('j2-left-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
  });

  it('every step done and not paid: still no word about a fee', async () => {
    const base = runningJsHome();
    await draw(fakeApi({ home: async () => runningJsHome({ steps: { ...base.steps, payment: 'not_started' }, payment: { status: 'not_paid', amountPaise: 49_900 }, guarantee: { ...base.guarantee, status: 'not_started', hits: 0 } }) }));
    await screen.findByTestId('j2-help');
    expect(screen.queryByTestId('j2-left')).toBeNull();
    for (const never of [/fee/i, /₹/]) expect(screen.queryByText(never)).toBeNull();
  });

  it('jobs switched off and every step done: the page says where a business that wants to meet shows', async () => {
    await draw(fakeApi({ home: async () => runningJsHome() }));
    expect(await screen.findByTestId('j2-jobs-off')).toHaveTextContent(/Jobs that suit you will show here.*When a business wants to meet you, we tell you/);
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

  it('jobs switched on: the first four, the way to all of them, and no card that only repeats them', async () => {
    const rows = [1, 2, 3, 4, 5].map((n) => suitableJob({ id: `job-${n}` }));
    const api = fakeApi({ config: configWith(true), home: async () => meenaHome(), suitableJobs: async () => jobsPage(rows, { total: 5 }) });
    await draw(api);
    await fireEvent.press(await screen.findByText('See all 5'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/J3Jobs');
    expect(screen.getAllByTestId(/^j2-job-/)).toHaveLength(4);
    expect(screen.getByTestId('j2-job-job-1')).toHaveTextContent(/1.7 km away.*Housekeeping.*Hospital or clinic · Test Nagar.*₹17,100–19,300 a month.*Day shift · Uniform · PF and ESI/);
    expect(screen.queryByText('Next step')).toBeNull();
    expect(screen.getByTestId('j2-jobs-free')).toHaveTextContent(/5 jobs suit you. Looking and Interested are free./);
    await fireEvent.press(screen.getByTestId('j2-job-job-2'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J4Job?jobId=job-2');
  });

  it('a business that is interested comes first, and its job is one tap away', async () => {
    const rows = [suitableJob(), suitableJob({ id: 'job-2', trade: 'Cook', interest: 'other_side' })];
    await draw(fakeApi({ config: configWith(true), home: async () => meenaHome(), suitableJobs: async () => jobsPage(rows) }));
    expect(await screen.findByTestId('j2-wants-you')).toHaveTextContent(/A business is interested in you.*Cook · Test Nagar · ₹17,100–19,300 a month/);
    await fireEvent.press(screen.getByTestId('j2-wants-you'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J4Job?jobId=job-2');
  });

  it('the banner shows whatever else is on Home; several businesses open the Jobs page', async () => {
    const rows = [suitableJob({ interest: 'other_side' }), suitableJob({ id: 'job-2', trade: 'Cook', interest: 'other_side' })];
    const interview = { status: 'booked' as const, startsAt: LATER, businessName: 'Test Tiffins', address: '12 Test Road', latitude: null, longitude: null, replyDueAt: null };
    await draw(fakeApi({ config: configWith(true), home: async () => meenaHome({ interview }), suitableJobs: async () => jobsPage(rows) }));
    expect(await screen.findByTestId('j2-wants-you')).toHaveTextContent(/2 businesses are interested in you.*Tap to see the jobs/);
    expect(screen.getByTestId('j2-interview')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j2-wants-you'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/J3Jobs');
  });

  it('jobs that may only be looked at: no card says to tap Interested', async () => {
    await draw(fakeApi({ config: configWith(true), home: async () => meenaHome(), suitableJobs: async () => jobsPage([suitableJob()], { canSayInterested: false }) }));
    expect(await screen.findByTestId('j2-job-job-1')).toBeTruthy();
    expect(screen.queryByTestId('j2-jobs-free')).toBeNull();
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

  it('a booked interview: its time and place, and the way to it; no map piece without a pin, no number of the business', async () => {
    await draw(
      fakeApi({
        config: async () => ({ ...(await oldServer()), support: { phone: '+91 80000 00000', email: null } }),
        home: async () => meenaHome({ interview: { status: 'booked', id: 'iv-7', startsAt: '2026-12-28T05:30:00.000Z', trade: 'Cook', businessName: 'Test Tiffins', address: '12 Test Road', latitude: null, longitude: null, replyDueAt: null, interviewType: 'in_person' } }),
      }),
    );
    expect(await screen.findByTestId('j2-interview')).toHaveTextContent(/Mon 28 Dec, 11:00 AM.*Walk-in.*Cook · Test Tiffins.*12 Test Road.*Directions.*Call Laboura/);
    expect(screen.queryByTestId('j2-interview-pin')).toBeNull();
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await fireEvent.press(screen.getByTestId('j2-interview-map'));
    expect(open).toHaveBeenLastCalledWith('https://www.google.com/maps/dir/?api=1&destination=12%20Test%20Road');
    await fireEvent.press(screen.getByTestId('j2-interview-call'));
    expect(open).toHaveBeenLastCalledWith('tel:+918000000000');
    open.mockRestore();
    await fireEvent.press(screen.getByTestId('j2-interview-open'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J6Interview?interviewId=iv-7');
  });

  it('the map piece only with the server\'s pin, and never for an interview by phone', async () => {
    const interview = { status: 'booked' as const, startsAt: LATER, businessName: 'Test Tiffins', address: '12 Test Road', latitude: 12.9, longitude: 77.6, replyDueAt: null };
    const first = await draw(fakeApi({ home: async () => meenaHome({ interview }) }));
    expect(await screen.findByTestId('j2-interview-pin')).toBeTruthy();
    await first.unmount();
    await draw(fakeApi({ home: async () => meenaHome({ interview: { ...interview, interviewType: 'phone' } }) }));
    expect(await screen.findByTestId('j2-interview')).toHaveTextContent(/Phone call/);
    expect(screen.queryByTestId('j2-interview-pin')).toBeNull();
    expect(screen.queryByTestId('j2-interview-map')).toBeNull();
  });

  it('paid interviews on: a match that waits, and a fixed one that is told once', async () => {
    const waits = await draw(fakeApi({ config: meetingsOn, home: async () => meenaHome(), suitableJobs: async () => jobsPage(), matches: async () => [match()] }));
    expect(await screen.findByTestId('j2-match')).toHaveTextContent(/An interview is waiting for you.*Cook · Test Nagar/);
    await fireEvent.press(screen.getByTestId('j2-match-go'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J5Requests');
    await waits.unmount();

    const place = { name: 'Test Tiffins', address: '12 Test Road', area: null, contactPerson: null, latitude: null, longitude: null };
    const interview = { status: 'booked' as const, startsAt: LATER, businessName: 'Test Tiffins', address: '12 Test Road', latitude: null, longitude: null, replyDueAt: null };
    await draw(fakeApi({ config: meetingsOn, home: async () => meenaHome({ interview }), suitableJobs: async () => jobsPage([], { waiting: 'offer_open' }), matches: async () => [match({ place, meeting: meeting({ state: 'booked', startsAt: LATER }) })] }));
    expect(await screen.findByTestId('j2-interview')).toHaveTextContent(/2 Jan, 11:00 AM.*Test Tiffins/);
    expect(screen.getAllByText(/Test Tiffins/)).toHaveLength(1);
    expect(screen.queryByTestId('j2-match')).toBeNull();
  });

  it('a fixed match whose place has not come yet still shows its time', () => {
    const next = nextMeeting(meenaHome(), match({ meeting: meeting({ state: 'booked', startsAt: LATER }) }));
    expect(next).toMatchObject({ startsAt: LATER, trade: 'Cook', businessName: null, address: null });
    expect(nextMeeting(meenaHome(), null)).toBeNull();
  });

  describe('the latest alerts', () => {
    const inbox = (items: InboxMessage[]) => jest.spyOn(defaultPushApi(), 'inbox').mockResolvedValue({ items, nextCursor: null, unreadCount: 0 });

    it('the three newest about this person, with their day; no sign-up reminder and no promotion', async () => {
      const calls = inbox([
        news({ id: 'a-0', kind: 'signup_reminder', title: 'Finish it' }), news({ id: 'a-1', title: 'First news' }), news({ id: 'a-2', profileId: 'p-other', title: 'Not about her' }),
        news({ id: 'a-3', profileId: null, title: 'Second news' }), news({ id: 'a-4', title: 'Third news', readAt: '2026-11-20T06:00:00.000Z' }), news({ id: 'a-5', title: 'Fourth news' }),
      ]);
      await draw();
      const latest = await screen.findByTestId('j2-latest');
      expect(latest).toHaveTextContent(/First news.*Fri 20 Nov.*Test words\..*Second news.*Third news/);
      expect(latest).not.toHaveTextContent(/Finish it|Not about her|Fourth news/);
      await fireEvent.press(latest);
      expect(router.push).toHaveBeenLastCalledWith('/v2/X1Alerts');
      calls.mockRestore();
    });

    it('none yet, or an inbox that fails: the part is left out and the home works', async () => {
      const calls = inbox([]);
      const first = await draw();
      expect(await screen.findByTestId('j2-help')).toBeTruthy();
      expect(screen.queryByText('Latest')).toBeNull();
      await first.unmount();
      calls.mockRejectedValue(networkError());
      await draw();
      expect(await screen.findByTestId('j2-help')).toBeTruthy();
      expect(screen.queryByText('Latest')).toBeNull();
      calls.mockRestore();
    });
  });

  it('a job found: the green card with what the journey says, and no other jobs', async () => {
    const base = runningJsHome();
    const journey: Journey = {
      guarantee: null, counts: { shared: 1, offers: 1, interviews: 1, hits: 0, hitsMax: 3 }, hits: [],
      entries: [step({ id: 'e-2', kind: 'interview_done', result: 'selected', selectedSalaryPaise: 1_650_000, joiningDate: '2026-12-22', address: '12 Test Road' })],
    };
    const placed = async () => runningJsHome({ guarantee: { ...base.guarantee, status: 'placed', hits: 0 } });
    const api = fakeApi({ config: configWith(true), home: placed, journey: async () => journey, suitableJobs: async () => jobsPage([], { waiting: 'placed' }) });
    const first = await draw(api);
    await waitFor(() => expect(screen.getByTestId('j2-joined')).toHaveTextContent(/You got the job.*Cook · Test Tiffins.*Joining day.*Tue 22 Dec.*Salary.*₹16,500.*Directions to work/));
    expect(screen.queryByText('Jobs for you')).toBeNull();
    expect(screen.queryByText(/60 days|free/)).toBeNull();
    await fireEvent.press(screen.getByTestId('j2-joined-jobs'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J7MyJobs');
    await first.unmount();

    // The journey fails: the card stands without its details.
    await draw(fakeApi({ home: placed }));
    expect(await screen.findByTestId('j2-joined')).toHaveTextContent(/You have a job/);
    expect(screen.queryByTestId('j2-joined-map')).toBeNull();
  });

  it('a refund: where it stands, with the server\'s amount, date and reference only', async () => {
    const refund = { status: 'due' as const, dueOn: '2026-12-20', amountPaise: 49_900, upiRef: null };
    const first = await draw(fakeApi({ home: async () => runningJsHome({ refund }) }));
    expect(await screen.findByTestId('j2-refund')).toHaveTextContent(/Your ₹499 is coming back.*Your refund is due.*20 Dec 2026.*You will see the UPI reference here/);
    expect(screen.queryByText(/@/)).toBeNull();
    await fireEvent.press(screen.getByTestId('j2-refund-payments'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/Q1Payment');
    await first.unmount();
    const second = await draw(fakeApi({ home: async () => runningJsHome({ refund: { ...refund, status: 'paid', dueOn: null, upiRef: 'UPI-TEST-9' } }) }));
    expect(await screen.findByTestId('j2-refund')).toHaveTextContent(/Your ₹499 is paid back.*UPI reference UPI-TEST-9/);
    await second.unmount();
    await draw(fakeApi({ home: async () => runningJsHome({ refund: { ...refund, status: 'not_eligible', dueOn: null } }) }));
    expect(await screen.findByTestId('j2-refund')).toHaveTextContent(/No refund is due/);
    expect(screen.queryByText(/coming back/)).toBeNull();
  });

  it('warnings show only when there are some, with the server\'s count', async () => {
    const first = await draw();
    await screen.findByTestId('j2-help');
    expect(screen.queryByTestId('j2-warnings')).toBeNull();
    await first.unmount();
    await draw(fakeApi({ home: async () => runningJsHome() }));
    expect(await screen.findByTestId('j2-warnings')).toHaveTextContent(/Warnings: 1 of 3/);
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
