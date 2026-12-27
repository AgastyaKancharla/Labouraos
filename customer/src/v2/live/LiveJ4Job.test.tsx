import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError, networkError } from '@/api/errors';
import type { Interest, SuitableJob } from '@/api/interest';
import type { ProfileDetails } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, jsProfile } from '@/test/fixtures';
import { configWith, jobsPage, suitableJob } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J4Job from '../screens/J4Job';
import { V2Provider } from '../store';
import { fitLines, seekerFacts } from './designSeeker';
import LiveJ4Job from './LiveJ4Job';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const refused = (status: number, body: Record<string, unknown>) => new ApiError({ status, messages: ['staff words'], body });
const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<V2Provider><LiveJ4Job /></V2Provider>, { api, account: account({ profiles: [jsProfile] }) });

/** A pretend server that keeps what was said, as the real one does. */
function serverWith(over: Partial<SuitableJob> = {}, canSayInterested = true) {
  let interest: Interest = over.interest ?? 'none';
  return fakeApi({
    config: configWith(true),
    suitableJobs: async () => jobsPage([suitableJob({ ...over, interest })], { canSayInterested }),
    sayInterestedInJob: async () => (interest = interest === 'other_side' ? 'both' : 'you'),
    takeBackInterestInJob: async () => (interest = 'none'),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = { jobId: 'job-1' };
});

describe('one connected job (LiveJ4Job)', () => {
  it('shows the server\'s details, no business name, no call button and no payment', async () => {
    const api = serverWith();
    await show(api);
    expect(await screen.findByTestId('j4-facts')).toHaveTextContent(/Timing9:00 AM to 6:00 PM.*ShiftDay shift.*Weekly offMonday.*You getUniform, PF and ESI.*BusinessHospital or clinic.*AreaTest Nagar.*Distance1.7 km away/);
    // The job is the board on top: the work, the pay for a month and the kind of place.
    expect(screen.getByTestId('j4-board')).toHaveTextContent(/Housekeeping.*₹17,100 to ₹19,300 a month.*Hospital or clinic · Test Nagar/);
    expect(screen.getByTestId('j4-next-steps')).toHaveTextContent(/You tap Interested.*It is free.*The business says yes too.*The interview is fixed/);
    // His own details did not come: nothing says that the job suits him.
    expect(screen.queryByTestId('j4-fits')).toBeNull();
    expect(screen.getByTestId('j4-name-later')).toHaveTextContent('The name of the business is not shown yet. You see it when the interview is fixed.');
    for (const sample of [/₹499/, /JP Nagar/, /₹15,000/, /Call/, /WhatsApp/, /Verified/i, /3 jobs/, /24 hours/, /address/i, /fee/i, /Best match/, /by bike/, /Pays what you want/]) expect(screen.queryByText(sample)).toBeNull();
    expect(screen.queryByTestId('j4-state')).toBeNull();
    expect(api.payFirstHire).not.toHaveBeenCalled();
  });

  it('why it suits the person: only what is true next to the saved details', async () => {
    const details = (values: ProfileDetails['values']): ProfileDetails => ({ profileId: 'p-js', kind: 'job_seeker', code: 'JS-1234', canEdit: true, values, locked: {} });
    const suits = details({ trades: [{ trade: 'Housekeeping', years: 2 }], minSalary: 1_800_000, salaryPeriod: 'monthly', travelDistanceKm: 5, shiftPreference: 'day' });
    await show(fakeApi({ config: configWith(true), suitableJobs: async () => jobsPage(), profileDetails: async () => suits }));
    expect(await screen.findByTestId('j4-fits')).toHaveTextContent(/This is your work: Housekeeping.*It can pay the ₹18,000 a month you want.*It is within the 5 km you can go.*It is the shift you want/);
    expect(screen.getByText('Pays what you want')).toBeTruthy();
    // Another trade, more pay, a shorter way, another shift; then pay for a day, and no detail at all.
    expect(fitLines(suitableJob(), seekerFacts(details({ trades: [{ trade: 'Cook', years: 2 }], minSalary: 2_500_000, salaryPeriod: 'monthly', travelDistanceKm: 1, shiftPreference: 'any' })))).toEqual([]);
    expect(fitLines(suitableJob(), seekerFacts(details({ minSalary: 60_000, salaryPeriod: 'daily' })))).toEqual([]);
    expect(fitLines(suitableJob(), seekerFacts(undefined))).toEqual([]);
  });

  it('a detail the server did not send is not drawn', async () => {
    await show(serverWith({ businessKind: null, area: null, salaryMinPaise: null, salaryMaxPaise: null, shift: null, workingHours: null, weeklyOff: null, extras: [], distanceKm: null }));
    expect(await screen.findByTestId('j4-name-later')).toBeTruthy();
    for (const gone of ['j4-facts', 'j4-fits']) expect(screen.queryByTestId(gone)).toBeNull();
    expect(screen.getByTestId('j4-board')).not.toHaveTextContent(/₹|·|km/);
    expect(screen.queryByText(/null|undefined|₹/)).toBeNull();
  });

  it('"I\'m interested" sends it once, says what happens next, and can be taken back', async () => {
    const api = serverWith();
    await show(api);
    await fireEvent.press(await screen.findByTestId('j4-interested'));
    expect(await screen.findByTestId('j4-state')).toHaveTextContent(/We told the business. If they also say yes, the next step shows under Interviews./);
    expect(api.sayInterestedInJob.mock.calls).toEqual([['p-js', 'job-1']]);
    expect(screen.queryByTestId('j4-interested')).toBeNull();
    // The list is read again after it.
    await waitFor(() => expect(api.suitableJobs).toHaveBeenCalledTimes(2));

    await fireEvent.press(screen.getByTestId('j4-take-back'));
    expect(await screen.findByTestId('j4-interested')).toBeTruthy();
    expect(api.takeBackInterestInJob.mock.calls).toEqual([['p-js', 'job-1']]);
    expect(screen.queryByTestId('j4-state')).toBeNull();
  });

  it('when the business was interested already, both said yes and nothing is left to press', async () => {
    await show(serverWith({ interest: 'other_side' }));
    expect(await screen.findByTestId('j4-state')).toHaveTextContent(/This business is interested in you/);
    await fireEvent.press(screen.getByTestId('j4-interested'));
    await waitFor(() => expect(screen.getByTestId('j4-state')).toHaveTextContent('Both said yesThe next step shows under Interviews.'));
    expect(screen.queryByTestId('j4-interested')).toBeNull();
    expect(screen.queryByTestId('j4-take-back')).toBeNull();
  });

  it('two quick taps send one answer', async () => {
    let interest: Interest = 'none';
    let finish: (answer: Interest) => void = () => undefined;
    const sayInterestedInJob = jest.fn(() => new Promise<Interest>((resolve) => { finish = resolve; }));
    await show(fakeApi({ config: configWith(true), suitableJobs: async () => jobsPage([suitableJob({ interest })]), sayInterestedInJob }));
    const button = await screen.findByTestId('j4-interested');
    await fireEvent.press(button);
    expect(screen.getByText('Sending…')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j4-interested'));
    expect(sayInterestedInJob).toHaveBeenCalledTimes(1);
    interest = 'you';
    await act(async () => finish('you'));
    expect(await screen.findByTestId('j4-state')).toBeTruthy();
    expect(sayInterestedInJob).toHaveBeenCalledTimes(1);
  });

  it('a sign-up that is not finished: the button finishes the sign-up, and nothing is ever sent', async () => {
    const api = serverWith({ interest: 'other_side' }, false);
    await show(api);
    expect(await screen.findByTestId('j4-why')).toHaveTextContent('Interested is free. Your permission and photo are needed first.');
    expect(screen.queryByTestId('j4-interested')).toBeNull();
    await fireEvent.press(screen.getByTestId('j4-finish'));
    expect(router.push).toHaveBeenCalledWith('/v2/J9Verify');
    expect(api.sayInterestedInJob).not.toHaveBeenCalled();
  });

  it.each([
    ['SIGN_UP_NOT_FINISHED', 409, /Finish your sign-up first/],
    ['NO_LONGER_SUITABLE', 409, /does not suit your details any more, or it is taken/],
    ['VACANCY_NOT_FOUND', 404, /does not suit your details any more, or it is taken/],
    ['PROFILE_NOT_FOUND', 404, /We could not find your profile/],
    ['SOMETHING_NEW', 409, /This cannot be done right now/],
  ])('a refusal %s is said in plain words and the list is read again', async (code, status, words) => {
    const api = fakeApi({ config: configWith(true), suitableJobs: async () => jobsPage(), sayInterestedInJob: jest.fn().mockRejectedValue(refused(status, { code })) });
    await show(api);
    await fireEvent.press(await screen.findByTestId('j4-interested'));
    expect(await screen.findByTestId('j4-problem')).toHaveTextContent(words);
    expect(screen.queryByTestId('j4-state')).toBeNull();
    expect(screen.queryByText('staff words')).toBeNull();
    await waitFor(() => expect(api.suitableJobs).toHaveBeenCalledTimes(2));
  });

  it('taking back after both said yes is refused in plain words', async () => {
    const takeBackInterestInJob = jest.fn().mockRejectedValue(refused(409, { details: { code: 'ALREADY_BOTH' } }));
    const suitableJobs = jest.fn().mockResolvedValueOnce(jobsPage([suitableJob({ interest: 'you' })])).mockResolvedValue(jobsPage([suitableJob({ interest: 'both' })]));
    await show(fakeApi({ config: configWith(true), suitableJobs, takeBackInterestInJob }));
    await fireEvent.press(await screen.findByTestId('j4-take-back'));
    expect(await screen.findByTestId('j4-problem')).toHaveTextContent(/You both said yes already/);
    await waitFor(() => expect(screen.getByTestId('j4-state')).toHaveTextContent(/Both said yes/));
    expect(screen.queryByTestId('j4-take-back')).toBeNull();
  });

  it('no signal: it says so and can be sent again', async () => {
    const sayInterestedInJob = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue('you');
    const suitableJobs = jest.fn(async () => jobsPage([suitableJob({ interest: sayInterestedInJob.mock.calls.length > 1 ? 'you' : 'none' })]));
    await show(fakeApi({ config: configWith(true), suitableJobs, sayInterestedInJob }));
    await fireEvent.press(await screen.findByTestId('j4-interested'));
    expect(await screen.findByTestId('j4-problem')).toHaveTextContent('Could not reach Laboura. Check your internet and try again.');
    await fireEvent.press(screen.getByTestId('j4-interested'));
    expect(await screen.findByTestId('j4-state')).toBeTruthy();
    expect(screen.queryByTestId('j4-problem')).toBeNull();
  });

  it('the feature goes off while answering: the empty state, and the answer is not called saved', async () => {
    const off = refused(404, { code: 'FEATURE_OFF' });
    const suitableJobs = jest.fn().mockResolvedValueOnce(jobsPage()).mockRejectedValue(off);
    await show(fakeApi({ config: configWith(true), suitableJobs, sayInterestedInJob: jest.fn().mockRejectedValue(off) }));
    await fireEvent.press(await screen.findByTestId('j4-interested'));
    expect(await screen.findByTestId('j4-soon')).toBeTruthy();
    expect(screen.getByTestId('j4-problem')).toHaveTextContent('Your answer was not saved. Talk to Laboura in Help and tell them what you want.');
  });

  it('a job on a later page is found, and one that is in no page is said to be gone', async () => {
    const suitableJobs = async (_p: string, page: number) => jobsPage([suitableJob({ id: `job-${page}` })], { page, pageSize: 1, total: 3 });
    searchParams.current = { jobId: 'job-3' };
    const api = fakeApi({ config: configWith(true), suitableJobs });
    const later = await show(api);
    expect(await screen.findByTestId('j4-facts')).toBeTruthy();
    expect(api.suitableJobs.mock.calls.map((c) => c[1])).toEqual([1, 2, 3]);
    await later.unmount();

    searchParams.current = { jobId: 'job-9' };
    await show(fakeApi({ config: configWith(true), suitableJobs }));
    expect(await screen.findByTestId('j4-gone')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j4-to-jobs'));
    expect(router.push).toHaveBeenCalledWith('/v2/J3Jobs');
  });

  it('switched off, waiting, no job in the address, and a load that failed', async () => {
    const offApi = fakeApi({ config: configWith(false) });
    const off = await show(offApi);
    expect(await screen.findByTestId('j4-soon')).toBeTruthy();
    expect(offApi.suitableJobs).not.toHaveBeenCalled();
    await off.unmount();

    const waiting = await show(fakeApi({ config: configWith(true), suitableJobs: async () => jobsPage([], { waiting: 'offer_open' }) }));
    expect(await screen.findByTestId('j4-waiting')).toHaveTextContent(/Your interview comes first/);
    await waiting.unmount();

    const failing = await show(fakeApi({ config: configWith(true), suitableJobs: jest.fn().mockRejectedValueOnce(refused(500, {})).mockResolvedValue(jobsPage()) }));
    await fireEvent.press(await screen.findByTestId('j4-retry'));
    expect(await screen.findByTestId('j4-facts')).toBeTruthy();
    await failing.unmount();

    searchParams.current = {};
    const api = fakeApi({ config: configWith(true) });
    await show(api);
    expect(await screen.findByTestId('j4-no-job')).toBeTruthy();
    expect(api.suitableJobs).not.toHaveBeenCalled();
  });
});

describe('the switch', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('the connected build draws the connected screen', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><J4Job /></V2Provider>, { api: serverWith(), account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('j4-facts')).toBeTruthy();
    expect(screen.queryByTestId('j4-cta')).toBeNull();
  });
});
