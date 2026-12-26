import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError, networkError } from '@/api/errors';
import type { Match, MeetingState } from '@/api/meetings';
import type { Journey, JourneyEntry } from '@/api/types';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, jsHome, jsProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J5Requests from '../screens/J5Requests';
import { V2Provider } from '../store';
import LiveJ5Requests from './LiveJ5Requests';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** One step of a made-up journey (no real person or business). */
const entry = (over: Partial<JourneyEntry> & Pick<JourneyEntry, 'id' | 'kind'>): JourneyEntry => ({
  at: '2026-12-05T06:00:00Z', trade: 'Housekeeping', area: 'BTM Layout', salaryMinPaise: 1_700_000, salaryMaxPaise: 1_900_000, salaryPeriod: 'monthly',
  startsAt: null, replyDueAt: null, businessName: null, address: null, latitude: null, longitude: null, result: null, resultReason: null,
  selectedSalaryPaise: null, joiningDate: null, hit: false, interviewId: null, canReply: false, canAskTimeChange: false, timeChangeRequested: false,
  cancelReason: null, newStartsAt: null, ...over,
});

const offer = (over: Partial<JourneyEntry> = {}): JourneyEntry =>
  entry({ id: 'e-offer', kind: 'offer', interviewId: 'iv-2', startsAt: '2099-01-02T05:30:00Z', replyDueAt: '2099-01-01T12:00:00Z', canReply: true, interviewType: 'in_person', ...over });

const journey = (over: Partial<Journey> = {}): Journey => ({
  guarantee: { day: 12, of: 30, startsAt: '2026-11-25T00:00:00Z', endsAt: '2026-12-25T00:00:00Z' },
  counts: { shared: 1, offers: 1, interviews: 0, hits: 1, hitsMax: 3 },
  entries: [offer()],
  hits: [],
  ...over,
});

/** After an answer the server sends the journey again: here with no offer left. */
const answered = () => journey({ entries: [] });

const apiWith = (over: Parameters<typeof fakeApi>[0] = {}) => fakeApi({ journey: async () => journey(), home: async () => runningJsHome(), ...over });

const draw = (api = apiWith(), me = account({ profiles: [jsProfile] })) =>
  renderWithApp(
    <V2Provider>
      <LiveJ5Requests />
    </V2Provider>,
    { api, account: me },
  );

const confirmHit = () => new ApiError({ status: 409, messages: ['Saying no to this offer counts as 1 hit. 3 hits pause your profile.'], body: { code: 'CONFIRM_HIT', hitsNow: 1, hitsMax: 3 } });

describe('the connected interview offers (LiveJ5Requests)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows the offers the server sent: job, salary, area, time and the reply time', async () => {
    const api = apiWith();
    await draw(api);
    const card = await screen.findByTestId('j5-offer-e-offer');
    expect(api.journey).toHaveBeenCalledWith('p-js');
    expect(card).toHaveTextContent(/Reply in \d+ days/);
    expect(card).toHaveTextContent(/Sent Sat 5 Dec, 11:30 AM/);
    expect(card).toHaveTextContent(/A business in BTM Layout wants to meet you.*Job.*Housekeeping.*Salary.*₹17,000 – ₹19,000 a month.*They suggest.*Fri 2 Jan, 11:00 AM · Walk-in.*Reply before.*Thu 1 Jan, 5:30 PM/);
    expect(card).toHaveTextContent(/You will see the name and address of the business after you say yes\./);
    expect(screen.queryByTestId('j5-empty')).toBeNull();
    expect(api.replyToOffer).not.toHaveBeenCalled();
  });

  it('counts down to the reply time in hours when it is near', async () => {
    const soon = new Date(Date.now() + 3.5 * 3_600_000).toISOString();
    await draw(apiWith({ journey: async () => journey({ entries: [offer({ replyDueAt: soon })] }) }));
    expect(await screen.findByTestId('j5-offer-e-offer')).toHaveTextContent(/Reply in 3 hours/);
  });

  it('never names the business or its address on an offer, even if a server sent them', async () => {
    await draw(apiWith({ journey: async () => journey({ entries: [offer({ businessName: 'Secret Shop', address: '5 Hidden Road', latitude: 12.9, longitude: 77.6 })] }) }));
    await screen.findByTestId('j5-offer-e-offer');
    expect(screen.queryByText(/Secret Shop/)).toBeNull();
    expect(screen.queryByText(/Hidden Road/)).toBeNull();
    expect(screen.queryByText(/Directions/)).toBeNull();
  });

  it('shows only what the server sent about the job: an offer with no salary, area or time has none', async () => {
    await draw(apiWith({ journey: async () => journey({ entries: [offer({ salaryMinPaise: null, salaryMaxPaise: null, area: null, startsAt: null, interviewType: null })] }) }));
    const card = await screen.findByTestId('j5-offer-e-offer');
    expect(card).toHaveTextContent(/Job.*Housekeeping/);
    expect(card).toHaveTextContent(/A business wants to meet you/);
    expect(card).not.toHaveTextContent(/Salary|They suggest|₹/);
  });

  it('Yes sends exactly the yes for that interview and says it was saved', async () => {
    const api = apiWith({ replyToOffer: async () => answered() });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j5-yes-e-offer'));
    await waitFor(() => expect(api.replyToOffer).toHaveBeenCalledTimes(1));
    expect(api.replyToOffer.mock.calls[0]).toEqual(['p-js', 'iv-2', { answer: 'yes' }]);
    expect(await screen.findByText('You said yes. Laboura has your answer.')).toBeTruthy();
    // The server's new journey replaces the list: the answered offer is gone.
    expect(screen.queryByTestId('j5-offer-e-offer')).toBeNull();
  });

  it('No asks why first and sends nothing until "Send no"; the reason picked goes with it', async () => {
    const api = apiWith({ replyToOffer: async () => answered() });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j5-no-e-offer'));
    expect(screen.getByText('Why not this job?')).toBeTruthy();
    expect(api.replyToOffer).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Too far'));
    expect(api.replyToOffer).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('j5-send-no-e-offer'));
    await waitFor(() => expect(api.replyToOffer).toHaveBeenCalledTimes(1));
    expect(api.replyToOffer.mock.calls[0]).toEqual(['p-js', 'iv-2', { answer: 'no', reason: 'Too far' }]);
    expect(await screen.findByText('You said no to this offer. Laboura has your answer.')).toBeTruthy();
    expect(screen.queryByText('Saying no counts as a warning')).toBeNull();
  });

  it('No without a reason sends only the no; "Go back" sends nothing', async () => {
    const api = apiWith({ replyToOffer: async () => answered() });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j5-no-e-offer'));
    await fireEvent.press(screen.getByTestId('j5-back-e-offer'));
    expect(api.replyToOffer).not.toHaveBeenCalled();
    expect(screen.getByTestId('j5-yes-e-offer')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j5-no-e-offer'));
    await fireEvent.press(screen.getByTestId('j5-send-no-e-offer'));
    await waitFor(() => expect(api.replyToOffer).toHaveBeenCalledTimes(1));
    expect(api.replyToOffer.mock.calls[0]).toEqual(['p-js', 'iv-2', { answer: 'no' }]);
  });

  it('a no the server counts as a warning is asked again, then sent with confirmHit and the same reason', async () => {
    const reply = jest.fn().mockRejectedValueOnce(confirmHit()).mockResolvedValueOnce(answered());
    const api = apiWith({ replyToOffer: reply });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j5-no-e-offer'));
    await fireEvent.press(screen.getByText('Salary too low'));
    await fireEvent.press(screen.getByTestId('j5-send-no-e-offer'));
    expect(await screen.findByText('Saying no counts as a warning')).toBeTruthy();
    // The server said 1 warning so far: this would be the 2nd of 3; the fee Home reports as paid is named.
    expect(await screen.findByText('This offer matches what you asked for. Saying no makes it warning 2 of 3 and ends your ₹499 refund.')).toBeTruthy();
    // The server's own words for staff are not shown.
    expect(screen.queryByText(/counts as 1 hit/)).toBeNull();
    expect(api.replyToOffer).toHaveBeenCalledTimes(1);
    expect(api.replyToOffer.mock.calls[0]).toEqual(['p-js', 'iv-2', { answer: 'no', reason: 'Salary too low' }]);
    await fireEvent.press(screen.getByTestId('j5-no-anyway-e-offer'));
    await waitFor(() => expect(api.replyToOffer).toHaveBeenCalledTimes(2));
    expect(api.replyToOffer.mock.calls[1]).toEqual(['p-js', 'iv-2', { answer: 'no', reason: 'Salary too low', confirmHit: true }]);
    expect(await screen.findByText('You said no to this offer. Laboura has your answer.')).toBeTruthy();
  });

  it('going back from the warning sends nothing more and the offer stays open', async () => {
    const reply = jest.fn().mockRejectedValueOnce(confirmHit());
    const api = apiWith({ replyToOffer: reply });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j5-no-e-offer'));
    await fireEvent.press(screen.getByTestId('j5-send-no-e-offer'));
    await screen.findByText('Saying no counts as a warning');
    await fireEvent.press(screen.getByTestId('j5-back-e-offer'));
    expect(screen.queryByText('Saying no counts as a warning')).toBeNull();
    expect(screen.getByTestId('j5-yes-e-offer')).toBeTruthy();
    expect(api.replyToOffer).toHaveBeenCalledTimes(1);
    expect(api.replyToOffer.mock.calls[0]).toEqual(['p-js', 'iv-2', { answer: 'no' }]);
  });

  it('an answer that cannot be sent says so and can be sent again', async () => {
    const reply = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValueOnce(answered());
    const api = apiWith({ replyToOffer: reply });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j5-yes-e-offer'));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    expect(screen.queryByText('You said yes. Laboura has your answer.')).toBeNull();
    await fireEvent.press(screen.getByTestId('j5-yes-e-offer'));
    expect(await screen.findByText('You said yes. Laboura has your answer.')).toBeTruthy();
    expect(api.replyToOffer).toHaveBeenCalledTimes(2);
  });

  it('an offer the server no longer holds open is told in plain words, not the server\'s', async () => {
    const gone = new ApiError({ status: 409, messages: ['Interview INT-0042 is not awaiting a reply'], body: { code: 'NOT_ALLOWED' } });
    await draw(apiWith({ replyToOffer: jest.fn().mockRejectedValue(gone) }));
    await fireEvent.press(await screen.findByTestId('j5-yes-e-offer'));
    expect(await screen.findByText('This offer is no longer waiting for an answer.')).toBeTruthy();
    expect(screen.getByText('That offer is no longer waiting for an answer. Your answer was not saved.')).toBeTruthy();
    expect(screen.queryByText(/INT-0042/)).toBeNull();
    expect(screen.queryByText('You said yes. Laboura has your answer.')).toBeNull();
  });

  it('with no offer waiting it says so in plain words', async () => {
    await draw(apiWith({ journey: async () => answered() }));
    expect(await screen.findByTestId('j5-empty')).toHaveTextContent(/No interview yet.*When a business wants to meet you, we show it here first\./);
    // Everything of this person is done, so nothing is left to do meanwhile.
    expect(screen.queryByTestId('j5-empty-checks')).toBeNull();
  });

  it('an offer already answered or closed is not asked again', async () => {
    await draw(apiWith({ journey: async () => journey({ entries: [offer({ canReply: false })] }) }));
    expect(await screen.findByTestId('j5-empty')).toBeTruthy();
    expect(screen.queryByTestId('j5-yes-e-offer')).toBeNull();
    await fireEvent.press(screen.getByText('Past · 1'));
    expect(screen.getByTestId('j5-past-e-offer')).toHaveTextContent(/Offer.*Housekeeping/);
  });

  it('an old server and a new person: the page is calm, names no fee, and offers the photo and ID check', async () => {
    await draw(apiWith({ journey: async () => journey({ guarantee: null, entries: [] }), home: async () => jsHome() }));
    expect(await screen.findByTestId('j5-empty')).toHaveTextContent(/No interview yet.*When a business wants to meet you, we show it here first\./);
    expect(screen.queryByText(/\bfee\b|how to pay|₹|sign-up|still to do/i)).toBeNull();
    const checks = screen.getByTestId('j5-empty-checks');
    expect(checks).toHaveTextContent(/Your permission, photo and ID check.*Finish it now and be ready for your first interview/);
    await fireEvent.press(checks);
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify');
  });

  it('a profile paused after its warnings says how to start again, and nothing about paying', async () => {
    const paused = jsHome({ guarantee: { status: 'deactivated', day: null, totalDays: 30, endsOn: null, hits: 3, maxHits: 3 } });
    await draw(apiWith({ journey: async () => journey({ guarantee: null, entries: [] }), home: async () => paused }));
    await waitFor(() => expect(screen.getByTestId('j5-empty')).toHaveTextContent(/Your profile is paused.*To start again, talk to Laboura from Help\./));
    expect(screen.queryByText(/\bfee\b|how to pay/i)).toBeNull();
  });

  it('an offer the person said yes to stands under Accepted until its details come', async () => {
    const yes = offer({ canReply: false });
    await draw(apiWith({ journey: async () => journey({ entries: [yes] }), home: async () => runningJsHome({ interviewAccepted: { startsAt: '2099-01-02T05:30:00Z' } }) }));
    expect(await screen.findByTestId('j5-booked-e-offer')).toHaveTextContent(/You said yes.*Housekeeping.*The details of the business are on their way\./);
  });

  it('what is over is under Past, with what came of it', async () => {
    const entries = [
      entry({ id: 'e-no', kind: 'offer_declined' }),
      entry({ id: 'e-lost', kind: 'interview_done', result: 'not_selected', businessName: 'Example Mess', interviewId: 'iv-3' }),
      entry({ id: 'e-missed', kind: 'interview_missed', businessName: 'Example Mess', hit: true }),
      entry({ id: 'e-shared', kind: 'shared' }),
    ];
    await draw(apiWith({ journey: async () => journey({ entries }) }));
    await fireEvent.press(await screen.findByText('Past · 3'));
    expect(screen.getByTestId('j5-past-e-no')).toHaveTextContent(/You said no.*No warning for this\./);
    expect(screen.getByTestId('j5-past-e-lost')).toHaveTextContent(/Not selected.*Housekeeping · Example Mess.*This is not a warning\./);
    expect(screen.getByTestId('j5-past-e-missed')).toHaveTextContent(/Missed.*This counted as a warning\./);
    expect(screen.queryByTestId('j5-past-e-shared')).toBeNull();
  });

  describe('paid interviews on', () => {
    const TIME = '2099-01-05T05:30:00.000Z';
    const config = async () => ({ ...(await fakeApi({}).config()), appInterviews: true });
    const match = (state: MeetingState, over: Partial<Match> = {}): Match => ({
      key: `v-${state}`, vacancyId: `v-${state}`, job: { trade: 'Cook', roleTitle: null, area: 'Test Nagar', salaryMinPaise: 1_500_000, salaryMaxPaise: 1_800_000, salaryPeriod: 'monthly' }, person: null, place: null,
      meeting: { id: `m-${state}`, state, timesOffered: [TIME], timeChosen: null, payBy: new Date(Date.now() + 5.5 * 3_600_000).toISOString(), startsAt: null, needs: { payment: true, idCheck: true, idWithTeam: false } },
      ...over,
    });
    const show = (matches: Match[], entries: JourneyEntry[] = []) => draw(apiWith({ config, matches: async () => matches, journey: async () => journey({ entries }) }));

    it('each match stands in its own part, with the real numbers', async () => {
      await show([match('waiting_seeker'), match('waiting_business'), match('not_taken')]);
      expect(await screen.findByTestId('match-v-waiting_seeker')).toHaveTextContent(/Reply in 5 hours.*A business in Test Nagar wants to meet you.*Job.*Cook.*Salary.*₹15,000 to ₹18,000 a month.*Mon 5 Jan, 11:00 AM/);
      expect(screen.queryByTestId('match-v-waiting_business')).toBeNull();
      await fireEvent.press(screen.getByText('Accepted · 1'));
      expect(screen.getByTestId('match-v-waiting_business')).toHaveTextContent(/Both said yes.*You pay nothing now/);
      await fireEvent.press(screen.getByText('Past · 1'));
      expect(screen.getByTestId('match-v-not_taken')).toHaveTextContent(/The time to take this interview is over/);
    });

    it('a fixed interview opens the page at Accepted, once, and its page is asked for by its time', async () => {
      const booked = match('booked', { place: { name: 'Test Tiffins', address: '12 Test Road', area: null, contactPerson: 'Meena', latitude: 12.9, longitude: 77.5 } });
      booked.meeting = { ...booked.meeting!, startsAt: TIME };
      await show([booked], [entry({ id: 'e-same', kind: 'interview_booked', interviewId: 'iv-1', businessName: 'Test Tiffins', startsAt: TIME })]);
      await fireEvent.press(await screen.findByTestId('match-v-booked-change'));
      expect(router.push).toHaveBeenLastCalledWith(`/v2/J6Interview?at=${encodeURIComponent(TIME)}`);
      expect(screen.queryByTestId('j5-booked-e-same')).toBeNull();
    });

    it('with nothing yet it says what leads to an interview, and no fee', async () => {
      await show([]);
      expect(await screen.findByTestId('j5-empty')).toHaveTextContent(/No interview yet.*Like a job\? Tap Interested/);
      expect(screen.queryByText(/\bfee\b|₹/)).toBeNull();
    });
  });

  it('a booked interview is under Accepted with its business and opens that interview', async () => {
    const booked = entry({ id: 'e-booked', kind: 'interview_booked', interviewId: 'iv-1', businessName: 'Test Tiffins', address: '12 Test Road', startsAt: '2099-01-03T05:30:00Z' });
    await draw(apiWith({ journey: async () => journey({ entries: [offer(), booked] }) }));
    // What waits for an answer is shown first, and the numbers are the real ones.
    await fireEvent.press(await screen.findByText('Accepted · 1'));
    expect(screen.getByText('New · 1')).toBeTruthy();
    const row = screen.getByTestId('j5-booked-e-booked');
    expect(row).toHaveTextContent(/Interview booked.*Housekeeping · Test Tiffins.*BTM Layout.*Sat 3 Jan, 11:00 AM/);
    await fireEvent.press(row);
    expect(router.push).toHaveBeenCalledWith('/v2/J6Interview?interviewId=iv-1');
  });

  it('My jobs and Help lead to real screens', async () => {
    await draw();
    await fireEvent.press(await screen.findByTestId('j5-my-jobs'));
    expect(router.push).toHaveBeenCalledWith('/v2/J7MyJobs');
    await fireEvent.press(screen.getByTestId('j5-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
  });

  it('offers that cannot be loaded say so and offer a retry', async () => {
    const load = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(journey());
    await draw(apiWith({ journey: load }));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    expect(screen.queryByTestId('j5-empty')).toBeNull();
    await fireEvent.press(screen.getByTestId('j5-retry'));
    expect(await screen.findByTestId('j5-offer-e-offer')).toBeTruthy();
  });

  it('shows no sample value: no made-up shop, message, fee, countdown or number', async () => {
    await draw();
    await screen.findByTestId('j5-offer-e-offer');
    for (const sample of [/restaurant in JP Nagar/i, /JP Nagar/, /Cook\b/, /15,000/, /2\.1 km/, /23h 41m/, /We liked your profile/, /cooking trial/i, /Placement service fee/, /₹499/, /pay ₹499/, /3 jobs/, /money-back/, /Puttenahalli/, /\[Shop name\]/, /Message from the business/, /Accepted · 2/, /Past · 3/]) {
      expect(screen.queryByText(sample)).toBeNull();
    }
    // The normal tabs, with no made-up number on them.
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    expect(screen.queryByText(/^1$/)).toBeNull();
  });

  it('an account with no job seeker profile goes to the start and asks the server nothing', async () => {
    const api = fakeApi();
    await draw(api, account({ profiles: [bizProfile] }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.journey).not.toHaveBeenCalled();
  });

  describe('the switch in J5Requests', () => {
    beforeEach(() => {
      process.env.EXPO_PUBLIC_V2 = '1';
    });
    afterEach(() => {
      delete process.env.EXPO_PUBLIC_V2;
    });

    it('the connected build draws the real offers, not the sample', async () => {
      await renderWithApp(
        <V2Provider>
          <J5Requests />
        </V2Provider>,
        { api: apiWith(), account: account({ profiles: [jsProfile] }) },
      );
      expect(await screen.findByTestId('j5-offer-e-offer')).toBeTruthy();
      expect(screen.queryByText(/A restaurant in JP Nagar is interested in you/)).toBeNull();
      expect(screen.queryByTestId('j5-accept')).toBeNull();
    });
  });
});
