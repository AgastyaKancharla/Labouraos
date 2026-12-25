import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError, networkError } from '@/api/errors';
import type { Interest, SuitableJob } from '@/api/interest';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, jsProfile } from '@/test/fixtures';
import { configWith, jobsPage, suitableJob } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J4Job from '../screens/J4Job';
import { V2Provider } from '../store';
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
    expect(await screen.findByTestId('j4-facts')).toHaveTextContent(/Pay₹17,100 to ₹19,300 a month.*ShiftDay shift.*Hours9:00 AM to 6:00 PM.*Weekly offMonday.*Also givenUniform, PF and ESI/);
    expect(screen.getByText('Hospital or clinic · Test Nagar · 1.7 km away')).toBeTruthy();
    expect(screen.getByTestId('j4-name-later')).toHaveTextContent('The name of the business is not shown yet. Laboura shares it when the interview is fixed.');
    for (const sample of [/₹499/, /JP Nagar/, /₹15,000/, /Call/, /WhatsApp/, /Verified/i, /3 jobs/, /24 hours/, /address/i]) expect(screen.queryByText(sample)).toBeNull();
    expect(screen.queryByTestId('j4-state')).toBeNull();
    expect(api.payFirstHire).not.toHaveBeenCalled();
  });

  it('"I\'m interested" sends it once, says what happens next, and can be taken back', async () => {
    const api = serverWith();
    await show(api);
    await fireEvent.press(await screen.findByTestId('j4-interested'));
    expect(await screen.findByTestId('j4-state')).toHaveTextContent(/We told the business. If they also say yes, Laboura's team calls you to fix the interview./);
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
    await waitFor(() => expect(screen.getByTestId('j4-state')).toHaveTextContent("Both said yesLaboura's team will call you to fix the interview."));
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
    expect(await screen.findByTestId('j4-why')).toHaveTextContent("To say you are interested, your sign-up, ID check and fee are needed first. Laboura's team will tell you how to pay the fee.");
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
