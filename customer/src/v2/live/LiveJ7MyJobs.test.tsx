import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { networkError } from '@/api/errors';
import type { Journey, JourneyEntry } from '@/api/types';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, jsHome, jsProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J7MyJobs from '../screens/J7MyJobs';
import { V2Provider } from '../store';
import LiveJ7MyJobs, { detailsOf } from './LiveJ7MyJobs';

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

  it('shows the whole journey newest first, each step with its date', async () => {
    const api = apiWith();
    await draw(api);
    await screen.findByTestId('j7-entry-e-offer');
    expect(api.journey).toHaveBeenCalledWith('p-js');
    expect(shownEntries()).toEqual(['j7-entry-e-offer', 'j7-entry-e-booked', 'j7-entry-e-missed', 'j7-entry-e-shared']);
    expect(screen.getByTestId('j7-entry-e-offer')).toHaveTextContent(/Waiting for your answer.*Sun 6 Dec.*Interview offer: Housekeeping in BTM Layout.*₹17,000 – ₹19,000 a month.*Interview: Fri 2 Jan, 11:00 AM · Walk-in.*Reply by Thu 1 Jan, 5:30 PM/);
    expect(screen.getByTestId('j7-entry-e-booked')).toHaveTextContent(/Interview booked.*Fri 4 Dec.*Interview booked at Test Tiffins.*Sat 3 Jan, 11:00 AM.*12 Test Road/);
    expect(screen.getByTestId('j7-entry-e-missed')).toHaveTextContent(/Missed.*Wed 2 Dec.*You did not go to the interview at Example Mess.*This counted as a warning\./);
    expect(screen.getByTestId('j7-entry-e-shared')).toHaveTextContent(/Profile sent.*Tue 1 Dec.*Your profile was sent to a business for Housekeeping in BTM Layout/);
  });

  it('shows the server\'s counts and its day count, in the server\'s own terms', async () => {
    await draw();
    expect(await screen.findByTestId('j7-guarantee')).toHaveTextContent(/Your 30-day guarantee.*Day 12 of 30.*Ends Mon 19 Jan/);
    expect(screen.getByTestId('j7-counts')).toHaveTextContent(/3.*Profile sent.*2.*Offers.*1.*Interviews/);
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
    expect(await screen.findByTestId('j7-guarantee')).toHaveTextContent(/Ended Sat 31 Jan/);
    expect(screen.getByTestId('j7-entry-e-no')).toHaveTextContent(/This is not a warning\.$/);
    expect(screen.queryByText(/days continue/)).toBeNull();
  });

  it('a profile paused after its warnings says so above its earlier steps', async () => {
    await draw(
      apiWith({ home: async () => runningJsHome({ guarantee: { status: 'deactivated', day: null, totalDays: 30, endsOn: null, hits: 3, maxHits: 3 } }) }),
    );
    expect(await screen.findByTestId('j7-waiting')).toHaveTextContent(/Your profile is paused/);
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
    expect(screen.getByTestId('j7-warnings')).toHaveTextContent(/Did not reply to an offer in time.*Thu 3 Dec · Removed by our team.*Did not go to an interview.*Tue 1 Dec.*3 warnings pause your profile, with no refund\. You have 2 left\./);
    await fireEvent.press(screen.getByTestId('j7-warning-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/Q4Appeal');
  });

  it('says "No warnings." when the server has none', async () => {
    await draw(apiWith({ journey: async () => journey({ hits: [], counts: { shared: 3, offers: 2, interviews: 1, hits: 0, hitsMax: 3 } }) }));
    expect(await screen.findByTestId('j7-warnings')).toHaveTextContent(/No warnings\..*You have 3 left\./);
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
    expect(screen.queryByText(/Secret Shop/)).toBeNull();
    expect(screen.queryByText(/Hidden Road/)).toBeNull();
  });

  it('paid interviews on: once the person is selected, the 30-day count is no longer shown', async () => {
    const config = async () => ({ ...(await fakeApi({}).config()), appInterviews: true });
    const done = (result: 'selected' | 'not_selected') => async () =>
      journey({ entries: [entry({ id: 'e-res', kind: 'interview_done', at: '2026-12-08T06:00:00Z', result, businessName: 'Test Tiffins' })] });
    const { unmount } = await draw(apiWith({ config, journey: done('selected') }));
    expect(await screen.findByTestId('j7-entry-e-res')).toHaveTextContent(/Selected at Test Tiffins/);
    await waitFor(() => expect(screen.queryByTestId('j7-guarantee')).toBeNull());
    await unmount();
    await draw(apiWith({ config, journey: done('not_selected') }));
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
    expect(await screen.findByTestId('j7-entry-e-yes')).toHaveTextContent(/Selected.*Tue 8 Dec.*Selected at Test Tiffins.*Salary ₹18,000.*Joining on Mon 14 Dec/);
    await waitFor(() => expect(screen.getByTestId('j7-entry-e-no')).toHaveTextContent(/Not selected at Example Mess.*Not selected this time\. This is not a warning, and your 30 days continue\./));
    expect(screen.getByTestId('j7-entry-e-moved')).toHaveTextContent(/New time: Mon 28 Dec, 11:00 AM/);
    expect(screen.getByTestId('j7-entry-e-joined')).toHaveTextContent(/Joined.*You joined Test Tiffins/);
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

  it('an empty journey while the server is matching says so in plain words', async () => {
    await draw(apiWith({ journey: async () => none() }));
    expect(await screen.findByTestId('j7-empty')).toHaveTextContent(/Nothing here yet.*Every step of your job search will show here\./);
    expect(screen.queryByTestId('j7-waiting')).toBeNull();
    expect(screen.queryByTestId('j7-answer')).toBeNull();
  });

  it('an empty journey with a sign-up that is not finished says what is still to do', async () => {
    await draw(apiWith({ journey: async () => none({ guarantee: null }), home: async () => jsHome() }));
    const card = await screen.findByTestId('j7-waiting');
    expect(card).toHaveTextContent(/Interviews start after your sign-up is complete.*Still to do: permission, photo, fee, ID check\./);
    expect(card).toHaveTextContent(/Laboura's team will tell you how to pay the fee\./);
    expect(screen.queryByTestId('j7-empty')).toBeNull();
  });

  it('a journey that cannot be loaded says so and offers a retry', async () => {
    const load = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(journey());
    await draw(apiWith({ journey: load }));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    expect(screen.queryByTestId('j7-counts')).toBeNull();
    await fireEvent.press(screen.getByTestId('j7-retry'));
    expect(await screen.findByTestId('j7-entry-e-offer')).toBeTruthy();
  });

  it('shows no sample value: no made-up job, count, fee or tab', async () => {
    await draw();
    await screen.findByTestId('j7-entry-e-offer');
    for (const sample of [/\[Shop name\]/, /Puttenahalli/, /Jayanagar/, /JP Nagar/, /Cook\b/, /cooking trial/i, /Active · 2/, /Interviews now/, /Waiting for result/, /Jobs got/, /₹499/, /See receipt/, /15 Jan/, /All clear/, /Appeal/, /Your money is protected/]) {
      expect(screen.queryByText(sample)).toBeNull();
    }
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('an account with no job seeker profile goes to the start and asks the server nothing', async () => {
    const api = fakeApi();
    await draw(api, account({ profiles: [bizProfile] }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.journey).not.toHaveBeenCalled();
  });

  it('writes under a step only what the server sent for it', () => {
    expect(detailsOf(entry({ id: 'o', kind: 'offer', salaryMinPaise: null, salaryMaxPaise: null }), running)).toEqual([]);
    expect(detailsOf(entry({ id: 'n', kind: 'interview_done', result: 'not_selected', resultReason: 'attitude_problem' }), null)).toEqual(['Not selected this time. This is not a warning.']);
    expect(detailsOf(entry({ id: 'c', kind: 'interview_cancelled', cancelReason: 'offer_not_followed_up' }), running)).toEqual([]);
    // A closed offer has no "Reply by".
    expect(detailsOf(entry({ id: 'o', kind: 'offer', replyDueAt: '2099-01-01T12:00:00Z', canReply: false }), running)).toEqual(['₹17,000 – ₹19,000 a month']);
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
