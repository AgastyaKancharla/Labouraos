import { Linking } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError, networkError } from '@/api/errors';
import type { Match } from '@/api/meetings';
import type { Journey, JourneyEntry } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, jsHome, jsProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J6Interview from '../screens/J6Interview';
import { V2Provider } from '../store';
import LiveJ6Interview from './LiveJ6Interview';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** One step of a made-up journey (no real person or business). */
const entry = (over: Partial<JourneyEntry> & Pick<JourneyEntry, 'id' | 'kind'>): JourneyEntry => ({
  at: '2026-12-05T06:00:00Z', trade: 'Housekeeping', area: 'BTM Layout', salaryMinPaise: 1_700_000, salaryMaxPaise: 1_900_000, salaryPeriod: 'monthly',
  startsAt: null, replyDueAt: null, businessName: null, address: null, latitude: null, longitude: null, result: null, resultReason: null,
  selectedSalaryPaise: null, joiningDate: null, hit: false, interviewId: null, canReply: false, canAskTimeChange: false, timeChangeRequested: false,
  cancelReason: null, newStartsAt: null, ...over,
});

const booked = (over: Partial<JourneyEntry> = {}): JourneyEntry =>
  entry({
    id: 'e-booked', kind: 'interview_booked', interviewId: 'iv-1', businessName: 'Test Tiffins', address: '12 Test Road, BTM Layout', latitude: 12.9, longitude: 77.6,
    startsAt: '2099-01-03T05:30:00Z', interviewType: 'in_person', canAskTimeChange: true, ...over,
  });

const journey = (entries: JourneyEntry[] = [booked()]): Journey => ({
  guarantee: { day: 12, of: 30, startsAt: '2026-11-25T00:00:00Z', endsAt: '2026-12-25T00:00:00Z' },
  counts: { shared: 1, offers: 1, interviews: 1, hits: 0, hitsMax: 3 },
  entries,
  hits: [],
});

const apiWith = (over: Parameters<typeof fakeApi>[0] = {}) => fakeApi({ journey: async () => journey(), home: async () => runningJsHome(), ...over });

const draw = (api = apiWith()) =>
  renderWithApp(
    <V2Provider>
      <LiveJ6Interview />
    </V2Provider>,
    { api, account: account({ profiles: [jsProfile] }) },
  );

describe('the connected interview (LiveJ6Interview)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    searchParams.current = {};
  });
  afterEach(() => {
    searchParams.current = {};
  });

  it('shows the booked interview asked for: its time, business, address and job, as the server sent them', async () => {
    searchParams.current = { interviewId: 'iv-1' };
    const api = apiWith({ journey: async () => journey([booked({ id: 'e-other', interviewId: 'iv-9', businessName: 'Other Stores', startsAt: '2099-01-01T05:30:00Z' }), booked()]) });
    await draw(api);
    expect(await screen.findByTestId('j6-when')).toHaveTextContent(/Sat.*3.*Jan.*11:00 AM.*Starts in \d+ days.*Walk-in/);
    expect(api.journey).toHaveBeenCalledWith('p-js');
    // The work stands on the board, the business under it with its place.
    expect(screen.getByTestId('j6-when')).toHaveTextContent(/Housekeeping/);
    expect(screen.getByTestId('j6-place')).toHaveTextContent(/Test Tiffins.*12 Test Road, BTM Layout/);
    expect(screen.getByTestId('j6-job')).toHaveTextContent(/Job.*Housekeeping.*Salary.*₹17,000 – ₹19,000 a month.*Area.*BTM Layout/);
    expect(screen.queryByText(/Other Stores/)).toBeNull();
  });

  it('with no id it shows the next interview ahead', async () => {
    await draw(apiWith({ journey: async () => journey([booked({ id: 'e-later', interviewId: 'iv-9', businessName: 'Later Stores', startsAt: '2099-02-01T05:30:00Z' }), booked()]) }));
    expect(await screen.findByTestId('j6-place')).toHaveTextContent(/Test Tiffins/);
    expect(screen.queryByText(/Later Stores/)).toBeNull();
  });

  it('Directions opens the map at the pin the server sent', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await draw();
    await fireEvent.press(await screen.findByTestId('j6-directions'));
    expect(open).toHaveBeenCalledWith('https://www.google.com/maps/dir/?api=1&destination=12.9,77.6');
    open.mockRestore();
  });

  it('asking to change the time sends the request with the words typed, and nothing before "Send request"', async () => {
    const api = apiWith({ askInterviewTimeChange: async () => ({ interviewId: 'iv-1', requested: true as const, alreadyAsked: false }) });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j6-change'));
    await fireEvent.changeText(screen.getByTestId('j6-change-words'), '  Family function in the morning  ');
    expect(api.askInterviewTimeChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('j6-change-send'));
    await waitFor(() => expect(api.askInterviewTimeChange).toHaveBeenCalledTimes(1));
    expect(api.askInterviewTimeChange.mock.calls[0]).toEqual(['p-js', 'iv-1', 'Family function in the morning']);
    expect(await screen.findByText('You asked to change the time. Our team will call you. Your time stays the same until then.')).toBeTruthy();
    expect(screen.queryByTestId('j6-change')).toBeNull();
    // The time on the screen is still the server's: asking changes nothing by itself.
    expect(screen.getByTestId('j6-when')).toHaveTextContent(/Sat.*3.*Jan.*11:00 AM/);
  });

  it('asking with no words sends only the profile and the interview; "Go back" sends nothing', async () => {
    const api = apiWith({ askInterviewTimeChange: async () => ({ interviewId: 'iv-1', requested: true as const, alreadyAsked: false }) });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j6-change'));
    await fireEvent.press(screen.getByTestId('j6-change-back'));
    expect(api.askInterviewTimeChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('j6-change'));
    await fireEvent.press(screen.getByTestId('j6-change-send'));
    await waitFor(() => expect(api.askInterviewTimeChange).toHaveBeenCalledTimes(1));
    expect(api.askInterviewTimeChange.mock.calls[0]).toEqual(['p-js', 'iv-1']);
  });

  it('a request that cannot be sent says so and can be sent again; a refusal is told in plain words', async () => {
    const refused = new ApiError({ status: 409, messages: ['Interview INT-0042 can no longer be changed'], body: { code: 'NOT_ALLOWED' } });
    const ask = jest.fn().mockRejectedValueOnce(networkError()).mockRejectedValueOnce(refused);
    await draw(apiWith({ askInterviewTimeChange: ask }));
    await fireEvent.press(await screen.findByTestId('j6-change'));
    await fireEvent.press(screen.getByTestId('j6-change-send'));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    expect(screen.queryByText(/You asked to change the time/)).toBeNull();
    await fireEvent.press(screen.getByTestId('j6-change-send'));
    expect(await screen.findByText('The time of this interview can no longer be changed from here. Talk to Laboura from Help.')).toBeTruthy();
    expect(screen.queryByText(/INT-0042/)).toBeNull();
    expect(screen.queryByText(/You asked to change the time/)).toBeNull();
  });

  it('offers no change when the server does not allow one', async () => {
    await draw(apiWith({ journey: async () => journey([booked({ canAskTimeChange: false })]) }));
    await screen.findByTestId('j6-place');
    expect(screen.queryByTestId('j6-change')).toBeNull();
    expect(screen.queryByText(/You asked to change the time/)).toBeNull();
  });

  it('says so when a change is already asked for, and does not ask again', async () => {
    const api = apiWith({ journey: async () => journey([booked({ timeChangeRequested: true })]) });
    await draw(api);
    expect(await screen.findByText('You asked to change the time. Our team will call you. Your time stays the same until then.')).toBeTruthy();
    expect(screen.queryByTestId('j6-change')).toBeNull();
    expect(api.askInterviewTimeChange).not.toHaveBeenCalled();
  });

  it('a phone interview has no directions and says to keep the phone on', async () => {
    await draw(apiWith({ journey: async () => journey([booked({ interviewType: 'phone' })]) }));
    expect(await screen.findByTestId('j6-when')).toHaveTextContent(/Phone call/);
    expect(screen.getByText('Keep your phone on and charged at 11:00 AM. No travel needed.')).toBeTruthy();
    expect(screen.queryByTestId('j6-directions')).toBeNull();
  });

  it('before the business details are sent it names no business, address or map', async () => {
    await draw(apiWith({ journey: async () => journey([booked({ businessName: null, address: null, latitude: null, longitude: null })]) }));
    expect(await screen.findByTestId('j6-place')).toHaveTextContent(/The details of the business are on their way/);
    // No place on the map was sent: no map strip either.
    expect(screen.queryByLabelText('Directions')).toBeNull();
    expect(screen.queryByTestId('j6-directions')).toBeNull();
  });

  it('an offer is not an interview yet: it is not shown here, and its business is never named', async () => {
    searchParams.current = { interviewId: 'iv-2' };
    const offer = entry({ id: 'e-offer', kind: 'offer', interviewId: 'iv-2', businessName: 'Secret Shop', address: '5 Hidden Road', startsAt: '2099-01-02T05:30:00Z', canReply: true });
    await draw(apiWith({ journey: async () => journey([offer]) }));
    expect(await screen.findByTestId('j6-none')).toHaveTextContent(/This interview is not in your booked interviews now/);
    expect(screen.queryByText(/Secret Shop/)).toBeNull();
    expect(screen.queryByText(/Hidden Road/)).toBeNull();
    await fireEvent.press(screen.getByTestId('j6-my-jobs'));
    expect(router.push).toHaveBeenCalledWith('/v2/J7MyJobs');
  });

  it('with no interview booked it says so in plain words', async () => {
    await draw(apiWith({ journey: async () => journey([]) }));
    expect(await screen.findByTestId('j6-none')).toHaveTextContent(/No interview is booked right now.*When a business wants to meet you, we show it here first\./);
    await fireEvent.press(screen.getByTestId('j6-offers'));
    expect(router.push).toHaveBeenCalledWith('/v2/J5Requests');
  });

  it('an old server and a new person: calm, no fee, and the photo and ID check can be done meanwhile', async () => {
    await draw(apiWith({ journey: async () => journey([]), home: async () => jsHome() }));
    expect(await screen.findByTestId('j6-none')).toHaveTextContent(/No interview is booked right now/);
    expect(screen.queryByText(/\bfee\b|how to pay|₹|sign-up|still to do/i)).toBeNull();
    await fireEvent.press(screen.getByTestId('j6-none-checks'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify');
  });

  it('a result the server recorded is shown with the pay and the first day it holds, and nothing more', async () => {
    searchParams.current = { interviewId: 'iv-1' };
    const done = booked({ kind: 'interview_done', result: 'selected', selectedSalaryPaise: 1_800_000, joiningDate: '2099-01-06T00:00:00Z' });
    const first = await draw(apiWith({ journey: async () => journey([done]) }));
    expect(await screen.findByTestId('j6-result')).toHaveTextContent(/You are selected.*Tue 6 Jan.*First day.*₹18,000.*Salary/);
    expect(screen.queryByTestId('j6-when')).toBeNull();
    expect(screen.queryByTestId('j6-change')).toBeNull();
    await first.unmount();
    await draw(apiWith({ journey: async () => journey([{ ...done, result: 'not_selected', resultReason: 'attitude_problem' }]) }));
    expect(await screen.findByTestId('j6-result')).toHaveTextContent(/Not selected.*This is not a warning\./);
    expect(screen.queryByText(/attitude_problem/)).toBeNull();
  });

  it('an interview whose time is over waits for its result and cannot be moved', async () => {
    searchParams.current = { interviewId: 'iv-1' };
    await draw(apiWith({ journey: async () => journey([booked({ startsAt: '2026-01-03T05:30:00Z', canAskTimeChange: false })]) }));
    expect(await screen.findByTestId('j6-result')).toHaveTextContent(/Waiting for the result/);
    expect(screen.getByTestId('j6-job')).toHaveTextContent(/Interview.*Sat 3 Jan, 11:00 AM/);
  });

  it('opened from a match: asked for by its time, with whom to ask for', async () => {
    const TIME = '2099-01-03T05:30:00.000Z';
    searchParams.current = { at: TIME };
    const config = async () => ({ ...(await fakeApi({}).config()), appInterviews: true });
    const fixed: Match = {
      key: 'v-1', vacancyId: 'v-1', job: { trade: 'Cook', roleTitle: null, area: 'Test Nagar', salaryMinPaise: 1_500_000, salaryMaxPaise: null, salaryPeriod: 'monthly' }, person: null,
      place: { name: 'Test Tiffins', address: '12 Test Road', area: null, contactPerson: 'Meena', latitude: null, longitude: null },
      meeting: { id: 'm-1', state: 'booked', timesOffered: [TIME], timeChosen: TIME, payBy: null, startsAt: TIME, needs: { payment: false, idCheck: false, idWithTeam: false } },
    };
    const first = await draw(apiWith({ config, matches: async () => [fixed] }));
    await waitFor(() => expect(screen.getByTestId('j6-place')).toHaveTextContent(/Test Tiffins.*Ask for.*Meena/));
    expect(screen.getByTestId('j6-change')).toBeTruthy();
    await first.unmount();
    // The journey does not hold it (yet): the page still shows what the match holds, and offers no change it cannot send.
    await draw(apiWith({ config, matches: async () => [fixed], journey: async () => journey([]) }));
    expect(await screen.findByTestId('j6-place')).toHaveTextContent(/Test Tiffins.*12 Test Road.*Meena/);
    expect(screen.queryByTestId('j6-change')).toBeNull();
  });

  it('a problem on the day is told with the time of the interview', async () => {
    await draw();
    await fireEvent.press(await screen.findByTestId('j6-problem'));
    expect(router.push).toHaveBeenLastCalledWith(`/v2/Q3InterviewIssues?at=${encodeURIComponent('2099-01-03T05:30:00Z')}`);
  });

  it('an interview that cannot be loaded says so and offers a retry', async () => {
    const load = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(journey());
    await draw(apiWith({ journey: load }));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    expect(screen.queryByTestId('j6-none')).toBeNull();
    await fireEvent.press(screen.getByTestId('j6-retry'));
    expect(await screen.findByTestId('j6-place')).toBeTruthy();
  });

  it('shows no sample value: no made-up shop, person, map, check-in or list to bring', async () => {
    await draw();
    await screen.findByTestId('j6-place');
    for (const sample of [/\[Shop name\]/, /\[Shop address\]/, /JP Nagar/, /Ramesh/, /Ravi/, /2\.1 km/, /by bike/, /cooking trial/i, /Aadhaar card/, /Take with you/, /reached the shop/, /Checked in/, /reach by/i, /₹16,000/, /You're selected/]) {
      expect(screen.queryByText(sample)).toBeNull();
    }
    expect(screen.queryByTestId('j6-checkin')).toBeNull();
  });

  it('Help leads to the real Help screen', async () => {
    await draw();
    await fireEvent.press(await screen.findByTestId('j6-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
  });

  describe('the switch in J6Interview', () => {
    beforeEach(() => {
      process.env.EXPO_PUBLIC_V2 = '1';
    });
    afterEach(() => {
      delete process.env.EXPO_PUBLIC_V2;
    });

    it('the connected build draws the real interview, not the sample', async () => {
      await renderWithApp(
        <V2Provider>
          <J6Interview />
        </V2Provider>,
        { api: apiWith(), account: account({ profiles: [jsProfile] }) },
      );
      expect(await screen.findByTestId('j6-place')).toHaveTextContent(/Test Tiffins/);
      expect(screen.queryByText(/\[Shop name\]/)).toBeNull();
      expect(screen.queryByTestId('j6-checkin')).toBeNull();
    });
  });
});
