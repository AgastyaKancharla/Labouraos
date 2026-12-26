import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { networkError } from '@/api/errors';
import type { Match, MeetingState } from '@/api/meetings';
import type { Journey, JourneyEntry } from '@/api/types';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, jsHome, jsProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J7MyJobs from '../screens/J7MyJobs';
import { V2Provider } from '../store';
import LiveJ7MyJobs, { jobsTab, looseMatches } from './LiveJ7MyJobs';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** One step of a made-up journey (no real person or business). */
const entry = (over: Partial<JourneyEntry> & Pick<JourneyEntry, 'id' | 'kind'>): JourneyEntry => ({
  at: '2026-12-05T06:00:00Z', trade: 'Housekeeping', area: 'BTM Layout', salaryMinPaise: 1_700_000, salaryMaxPaise: 1_900_000, salaryPeriod: 'monthly',
  startsAt: null, replyDueAt: null, businessName: null, address: null, latitude: null, longitude: null, result: null, resultReason: null,
  selectedSalaryPaise: null, joiningDate: null, hit: false, interviewId: null, canReply: false, canAskTimeChange: false, timeChangeRequested: false,
  cancelReason: null, newStartsAt: null, ...over,
});

const running: Journey['guarantee'] = { day: 12, of: 30, startsAt: '2098-12-20T00:00:00Z', endsAt: '2099-01-19T00:00:00Z' };

/** Sent out of order on purpose: the screen puts the newest first. */
const journey = (over: Partial<Journey> = {}): Journey => ({
  guarantee: running,
  counts: { shared: 3, offers: 2, interviews: 1, hits: 1, hitsMax: 3 },
  entries: [
    entry({ id: 'e-shared', kind: 'shared', at: '2026-12-01T06:00:00Z' }),
    entry({ id: 'e-offer', kind: 'offer', at: '2026-12-06T06:00:00Z', interviewId: 'iv-2', startsAt: '2099-01-02T05:30:00Z', replyDueAt: '2099-01-01T12:00:00Z', canReply: true, interviewType: 'in_person' }),
    entry({ id: 'e-missed', kind: 'interview_missed', at: '2026-12-02T06:00:00Z', interviewId: 'iv-0', businessName: 'Example Mess', hit: true }),
    entry({ id: 'e-booked', kind: 'interview_booked', at: '2026-12-04T06:00:00Z', interviewId: 'iv-1', businessName: 'Test Tiffins', address: '12 Test Road', startsAt: '2099-01-03T05:30:00Z' }),
  ],
  hits: [{ id: 'h-1', reason: 'interview_no_show', at: '2026-12-01T06:00:00Z', interviewId: 'iv-0', reversed: false }],
  ...over,
});

const none = (over: Partial<Journey> = {}): Journey => journey({ entries: [], hits: [], counts: { shared: 0, offers: 0, interviews: 0, hits: 0, hitsMax: 3 }, ...over });

const apiWith = (over: Parameters<typeof fakeApi>[0] = {}) => fakeApi({ journey: async () => journey(), home: async () => runningJsHome(), ...over });

const draw = (api = apiWith(), me = account({ profiles: [jsProfile] })) =>
  renderWithApp(
    <V2Provider>
      <LiveJ7MyJobs />
    </V2Provider>,
    { api, account: me },
  );

const shownEntries = () => screen.getAllByTestId(/^j7-entry-/).map((node) => String(node.props.testID));

describe('the connected "My jobs" (LiveJ7MyJobs)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows the whole journey, each interview in its part with its date and how far it got', async () => {
    const api = apiWith();
    await draw(api);
    await screen.findByTestId('j7-entry-e-offer');
    expect(api.journey).toHaveBeenCalledWith('p-js');
    // What is still open, newest first, then where the profile was sent.
    expect(shownEntries()).toEqual(['j7-entry-e-offer', 'j7-entry-e-booked', 'j7-entry-e-shared']);
    expect(screen.getByTestId('j7-entry-e-offer')).toHaveTextContent(/Waiting for your answer.*Sun 6 Dec.*Housekeeping.*BTM Layout · ₹17,000 – ₹19,000 a month · Walk-in.*You said yes.*Result.*Interview: Fri 2 Jan, 11:00 AM.*Reply by Thu 1 Jan, 5:30 PM/);
    expect(screen.getByTestId('j7-entry-e-booked')).toHaveTextContent(/Interview booked.*Fri 4 Dec.*Housekeeping · Test Tiffins.*Sat 3 Jan, 11:00 AM.*12 Test Road/);
    expect(screen.getByTestId('j7-entry-e-shared')).toHaveTextContent(/Your profile was sent to a business for Housekeeping in BTM Layout.*Tue 1 Dec/);
    await fireEvent.press(screen.getByText('Closed · 1'));
    expect(screen.getByTestId('j7-entry-e-missed')).toHaveTextContent(/Missed.*Wed 2 Dec.*Housekeeping · Example Mess.*This counted as a warning\./);
    await fireEvent.press(screen.getByText('Joined · 0'));
    expect(screen.getByTestId('j7-joined-none')).toHaveTextContent(/When you join a job, it shows here\./);
  });

  it('counts from the server\'s journey and shows its day count, in the server\'s own terms', async () => {
    await draw();
    expect(await screen.findByTestId('j7-guarantee')).toHaveTextContent(/Your 30-day guarantee.*Started.*Sat 20 Dec.*Ends on.*Mon 19 Jan.*Day 12 of 30.*18 days left/);
    expect(screen.getByTestId('j7-counts')).toHaveTextContent(/1.*Interviews now.*0.*Waiting for result.*0.*Jobs got/);
    // The amount is there because Home says that it was paid.
    await waitFor(() => expect(screen.getByTestId('j7-guarantee')).toHaveTextContent(/Paid.*₹499/));
    // The new promise is not on the server: it is not stated here.
    for (const future of [/3 jobs/, /3 more/, /money back/i, /Placement service/, /60 days/]) expect(screen.queryByText(future)).toBeNull();
  });

  it('a guarantee that is over reads as over: nothing says it still runs', async () => {
    const over = { day: 30, of: 30, startsAt: '2026-01-01T00:00:00Z', endsAt: '2026-01-31T00:00:00Z' };
    const lost = entry({ id: 'e-no', kind: 'interview_done', result: 'not_selected', businessName: 'Example Mess' });
    await draw(
      apiWith({
        journey: async () => journey({ guarantee: over, entries: [lost] }),
        home: async () => runningJsHome({ guarantee: { status: 'ended', day: 30, totalDays: 30, endsOn: '2026-01-31', hits: 1, maxHits: 3 } }),
      }),
    );
    expect(await screen.findByTestId('j7-guarantee')).toHaveTextContent(/Over.*Ended.*Sat 31 Jan/);
    expect(screen.queryByText(/days left/)).toBeNull();
    expect(screen.getByTestId('j7-entry-e-no')).toHaveTextContent(/This is not a warning\.$/);
    expect(screen.queryByText(/days continue/)).toBeNull();
  });

  it('a profile paused after its warnings says so above its earlier steps', async () => {
    await draw(
      apiWith({ home: async () => runningJsHome({ guarantee: { status: 'deactivated', day: null, totalDays: 30, endsOn: null, hits: 3, maxHits: 3 } }) }),
    );
    expect(await screen.findByTestId('j7-waiting')).toHaveTextContent(/Your profile is paused.*To start again, talk to Laboura from Help\./);
    expect(screen.queryByText(/\bfee\b|how to pay/i)).toBeNull();
    expect(screen.queryByTestId('j7-guarantee')).toBeNull();
    expect(screen.getByTestId('j7-entry-e-booked')).toBeTruthy();
  });

  it('draws no day count before the server starts one', async () => {
    await draw(apiWith({ journey: async () => journey({ guarantee: null }) }));
    await screen.findByTestId('j7-counts');
    expect(screen.queryByTestId('j7-guarantee')).toBeNull();
    expect(screen.queryByText(/guarantee/i)).toBeNull();
    expect(screen.queryByText(/Day \d+ of/)).toBeNull();
  });

  it('lists the warnings with their dates, newest first, and how many are left', async () => {
    await draw(
      apiWith({
        journey: async () =>
          journey({
            counts: { shared: 3, offers: 2, interviews: 1, hits: 1, hitsMax: 3 },
            hits: [
              { id: 'h-1', reason: 'interview_no_show', at: '2026-12-01T06:00:00Z', interviewId: 'iv-0', reversed: false },
              { id: 'h-2', reason: 'offer_no_reply', at: '2026-12-03T06:00:00Z', interviewId: 'iv-5', reversed: true },
            ],
          }),
      }),
    );
    expect(await screen.findByTestId('j7-warning-count')).toHaveTextContent('1 of 3');
    expect(screen.getByTestId('j7-warnings')).toHaveTextContent(/Did not reply to an offer in time.*Thu 3 Dec · Removed by our team.*Did not go to an interview.*Tue 1 Dec.*3 warnings pause your profile.*You have 2 left\./);
    // Someone who paid is told about the refund too.
    await waitFor(() => expect(screen.getByTestId('j7-warnings')).toHaveTextContent(/with no refund/));
    await fireEvent.press(screen.getByTestId('j7-warning-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/Q4Appeal');
  });

  it('says that all is clear when the server has no warning', async () => {
    await draw(apiWith({ journey: async () => journey({ hits: [], counts: { shared: 3, offers: 2, interviews: 1, hits: 0, hitsMax: 3 } }) }));
    expect(await screen.findByTestId('j7-warnings')).toHaveTextContent(/No warnings\. All clear\..*You have 3 left\./);
    expect(screen.getByTestId('j7-warning-count')).toHaveTextContent('0 of 3');
  });

  it('never names a business before its interview is booked, even if a server sent the name', async () => {
    await draw(
      apiWith({
        journey: async () =>
          journey({
            entries: [
              entry({ id: 'e-shared', kind: 'shared', businessName: 'Secret Shop', address: '5 Hidden Road' }),
              entry({ id: 'e-offer', kind: 'offer', businessName: 'Secret Shop', address: '5 Hidden Road', canReply: true, interviewId: 'iv-2' }),
              entry({ id: 'e-declined', kind: 'offer_declined', businessName: 'Secret Shop', address: '5 Hidden Road' }),
              entry({ id: 'e-quiet', kind: 'offer_no_reply', businessName: 'Secret Shop', address: '5 Hidden Road' }),
            ],
          }),
      }),
    );
    await screen.findByTestId('j7-entry-e-offer');
    for (const part of ['Active · 1', 'Closed · 2']) {
      await fireEvent.press(screen.getByText(part));
      expect(screen.queryByText(/Secret Shop/)).toBeNull();
      expect(screen.queryByText(/Hidden Road/)).toBeNull();
    }
  });

  it('paid interviews on: once the person is selected, the 30-day count is no longer shown', async () => {
    const config = async () => ({ ...(await fakeApi({}).config()), appInterviews: true });
    const done = (result: 'selected' | 'not_selected') => async () =>
      journey({ entries: [entry({ id: 'e-res', kind: 'interview_done', at: '2026-12-08T06:00:00Z', result, businessName: 'Test Tiffins' })] });
    const { unmount } = await draw(apiWith({ config, matches: async () => [], journey: done('selected') }));
    expect(await screen.findByTestId('j7-entry-e-res')).toHaveTextContent(/Selected.*Housekeeping · Test Tiffins/);
    expect(screen.getByTestId('j7-counts')).toHaveTextContent(/1.*Jobs got/);
    await waitFor(() => expect(screen.queryByTestId('j7-guarantee')).toBeNull());
    await unmount();
    await draw(apiWith({ config, matches: async () => [], journey: done('not_selected') }));
    expect(await screen.findByTestId('j7-guarantee')).toBeTruthy();
  });

  it('shows a result as the server gave it, and leaves out the reasons written for staff', async () => {
    await draw(
      apiWith({
        journey: async () =>
          journey({
            entries: [
              entry({ id: 'e-yes', kind: 'interview_done', at: '2026-12-08T06:00:00Z', result: 'selected', businessName: 'Test Tiffins', selectedSalaryPaise: 1_800_000, joiningDate: '2026-12-14T00:00:00Z' }),
              entry({ id: 'e-no', kind: 'interview_done', at: '2026-12-07T06:00:00Z', result: 'not_selected', businessName: 'Example Mess', resultReason: 'attitude_problem' }),
              entry({ id: 'e-off', kind: 'interview_cancelled', at: '2026-12-06T06:00:00Z', businessName: 'Example Mess', cancelReason: 'offer_not_followed_up' }),
              entry({ id: 'e-moved', kind: 'interview_rescheduled', at: '2026-12-05T06:00:00Z', businessName: 'Example Mess', newStartsAt: '2026-12-28T05:30:00Z' }),
              entry({ id: 'e-joined', kind: 'joined', at: '2026-12-14T06:00:00Z', businessName: 'Test Tiffins' }),
            ],
          }),
      }),
    );
    expect(await screen.findByTestId('j7-entry-e-yes')).toHaveTextContent(/Selected.*Tue 8 Dec.*Housekeeping · Test Tiffins.*Salary ₹18,000.*Joining on Mon 14 Dec/);
    expect(screen.getByTestId('j7-counts')).toHaveTextContent(/1.*Jobs got/);
    await fireEvent.press(screen.getByText('Joined · 1'));
    expect(screen.getByTestId('j7-entry-e-joined')).toHaveTextContent(/Joined.*Housekeeping · Test Tiffins/);
    await fireEvent.press(screen.getByText('Closed · 3'));
    await waitFor(() => expect(screen.getByTestId('j7-entry-e-no')).toHaveTextContent(/Not selected.*Housekeeping · Example Mess.*Not selected this time\. This is not a warning, and your 30 days continue\./));
    expect(screen.getByTestId('j7-entry-e-moved')).toHaveTextContent(/New time: Mon 28 Dec, 11:00 AM/);
    expect(screen.queryByText(/attitude_problem/)).toBeNull();
    expect(screen.queryByText(/offer_not_followed_up/)).toBeNull();
  });

  it('an offer that waits leads to Interview offers; a booked interview to that interview', async () => {
    await draw();
    expect(await screen.findByTestId('j7-answer')).toHaveTextContent(/1 offer is waiting for your answer/);
    await fireEvent.press(screen.getByTestId('j7-answer'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J5Requests');
    await fireEvent.press(screen.getByTestId('j7-entry-e-booked'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J6Interview?interviewId=iv-1');
    await fireEvent.press(screen.getByTestId('j7-entry-e-offer'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J5Requests');
    await fireEvent.press(screen.getByTestId('j7-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
  });

  it('answers nothing and pays nothing from this screen', async () => {
    const api = apiWith();
    await draw(api);
    await screen.findByTestId('j7-entry-e-offer');
    expect(api.replyToOffer).not.toHaveBeenCalled();
    expect(api.payments).not.toHaveBeenCalled();
    expect(api.payFirstHire).not.toHaveBeenCalled();
  });

  it('an empty journey says in plain words what will show there', async () => {
    await draw(apiWith({ journey: async () => none() }));
    expect(await screen.findByTestId('j7-empty')).toHaveTextContent(/No interview yet.*When a business wants to meet you, we show it here first\./);
    expect(screen.queryByTestId('j7-waiting')).toBeNull();
    expect(screen.queryByTestId('j7-empty-checks')).toBeNull();
    expect(screen.queryByTestId('j7-answer')).toBeNull();
  });

  it('an old server and a new person: the page is calm, names no fee, and offers the photo and ID check', async () => {
    await draw(apiWith({ journey: async () => none({ guarantee: null }), home: async () => jsHome() }));
    expect(await screen.findByTestId('j7-empty')).toHaveTextContent(/No interview yet.*When a business wants to meet you, we show it here first\./);
    expect(screen.queryByText(/\bfee\b|refund|how to pay|₹|sign-up|still to do/i)).toBeNull();
    expect(screen.getByTestId('j7-warnings')).toHaveTextContent(/3 warnings pause your profile\. You have 3 left\./);
    await fireEvent.press(screen.getByTestId('j7-empty-checks'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify');
  });

  it('a journey that cannot be loaded says so and offers a retry', async () => {
    const load = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(journey());
    await draw(apiWith({ journey: load }));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    expect(screen.queryByTestId('j7-counts')).toBeNull();
    await fireEvent.press(screen.getByTestId('j7-retry'));
    expect(await screen.findByTestId('j7-entry-e-offer')).toBeTruthy();
  });

  it('shows no sample value: no made-up job, count or promise', async () => {
    await draw();
    await screen.findByTestId('j7-entry-e-offer');
    for (const sample of [/\[Shop name\]/, /Puttenahalli/, /Jayanagar/, /JP Nagar/, /Cook\b/, /cooking trial/i, /Closed · 2/, /See receipt/, /15 Jan/, /All clear/, /Appeal/, /Your money is protected/]) {
      expect(screen.queryByText(sample)).toBeNull();
    }
    // The normal tabs, with no made-up number on them.
    expect(screen.getAllByRole('tab')).toHaveLength(4);
  });

  it('an account with no job seeker profile goes to the start and asks the server nothing', async () => {
    const api = fakeApi();
    await draw(api, account({ profiles: [bizProfile] }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.journey).not.toHaveBeenCalled();
  });

  it('paid interviews on: a match without a fixed interview is among the active ones; a fixed one is not shown twice', async () => {
    const config = async () => ({ ...(await fakeApi({}).config()), appInterviews: true });
    const match = (state: MeetingState, startsAt: string | null): Match => ({
      key: `v-${state}`, vacancyId: `v-${state}`, job: { trade: 'Cook', roleTitle: null, area: 'Test Nagar', salaryMinPaise: null, salaryMaxPaise: null, salaryPeriod: null }, person: null, place: null,
      meeting: { id: `m-${state}`, state, timesOffered: [], timeChosen: null, payBy: null, startsAt, needs: { payment: false, idCheck: false, idWithTeam: false } },
    });
    const matches = [match('waiting_business', null), match('booked', '2099-01-03T05:30:00.000Z'), match('declined', null)];
    expect(looseMatches(matches, journey()).map((m) => m.key)).toEqual(['v-waiting_business', 'v-declined']);
    await draw(apiWith({ config, matches: async () => matches }));
    const card = await screen.findByTestId('j7-match-v-waiting_business');
    expect(card).toHaveTextContent(/Both said yes.*Cook.*Test Nagar.*Interested.*Both yes.*Interview.*Result/);
    expect(screen.queryByTestId('j7-match-v-booked')).toBeNull();
    await fireEvent.press(card);
    expect(router.push).toHaveBeenLastCalledWith('/v2/J5Requests');
    await fireEvent.press(screen.getByText('Closed · 2'));
    expect(screen.getByTestId('j7-match-v-declined')).toHaveTextContent(/Said no/);
  });

  it('puts every kind of step in one part', () => {
    expect(jobsTab(entry({ id: 'a', kind: 'shared' }))).toBeNull();
    expect(jobsTab(entry({ id: 'a', kind: 'offer', canReply: true }))).toBe('active');
    expect(jobsTab(entry({ id: 'a', kind: 'offer' }))).toBe('closed');
    expect(jobsTab(entry({ id: 'a', kind: 'interview_done' }))).toBe('active');
    expect(jobsTab(entry({ id: 'a', kind: 'interview_done', result: 'not_selected' }))).toBe('closed');
    expect(jobsTab(entry({ id: 'a', kind: 'joined' }))).toBe('joined');
    for (const kind of ['offer_declined', 'offer_no_reply', 'interview_missed', 'interview_cancelled', 'interview_rescheduled'] as const) expect(jobsTab(entry({ id: 'a', kind }))).toBe('closed');
  });

  describe('the switch in J7MyJobs', () => {
    beforeEach(() => {
      process.env.EXPO_PUBLIC_V2 = '1';
    });
    afterEach(() => {
      delete process.env.EXPO_PUBLIC_V2;
    });

    it('the connected build draws the real journey, not the sample', async () => {
      await renderWithApp(
        <V2Provider>
          <J7MyJobs />
        </V2Provider>,
        { api: apiWith(), account: account({ profiles: [jsProfile] }) },
      );
      expect(await screen.findByTestId('j7-entry-e-booked')).toBeTruthy();
      expect(screen.queryByText(/Placement service/)).toBeNull();
      expect(screen.queryByTestId('j7-receipt')).toBeNull();
    });
  });
});
