import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError, networkError } from '@/api/errors';
import type { JobsWaiting } from '@/api/interest';
import type { ProfileDetails } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import { configWith, jobsPage, suitableJob } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J3Jobs from '../screens/J3Jobs';
import { V2Provider } from '../store';
import { hoursWords, yearsWords } from './interestParts';
import { payRange } from './designSeeker';
import LiveJ3Jobs, { inOrder } from './LiveJ3Jobs';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const on = { config: configWith(true) };
const refused = (status: number, body: Record<string, unknown>) => new ApiError({ status, messages: ['staff words'], body });
const show = (api: ReturnType<typeof fakeApi>, me = account({ profiles: [jsProfile] })) => renderWithApp(<V2Provider><LiveJ3Jobs /></V2Provider>, { api, account: me });

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected Jobs for you (LiveJ3Jobs)', () => {
  it('shows the server\'s jobs with only what it sent, and opens one', async () => {
    const api = fakeApi({
      ...on,
      suitableJobs: async () => jobsPage([suitableJob(), suitableJob({ id: 'job-2', trade: 'Cook', roleTitle: 'Tandoor', businessKind: null, area: null, salaryMinPaise: null, salaryMaxPaise: null, shift: null, workingHours: null, weeklyOff: null, extras: [], distanceKm: 4, interest: 'other_side' })]),
    });
    await show(api);
    const first = await screen.findByTestId('j3-job-job-1');
    expect(api.suitableJobs.mock.calls).toEqual([['p-js', 1]]);
    expect(first).toHaveTextContent(/Housekeeping.*Hospital or clinic · Test Nagar.*Salary every month.*₹17,100–19,300.*See this job.*1.7 km away.*Day shift · 9:00 AM to 6:00 PM.*Weekly off: Monday.*Uniform.*PF and ESI/);
    expect(first).not.toHaveTextContent(/interested/i);
    const second = screen.getByTestId('j3-job-job-2');
    expect(second).toHaveTextContent(/They are interested.*Cook · Tandoor.*4 km away/);
    expect(second).not.toHaveTextContent(/₹|Salary|shift|Weekly off|null|undefined/);
    expect(screen.getByText('2 jobs suit you')).toBeTruthy();
    // The business that waits for an answer stands first.
    expect(screen.getAllByTestId(/^j3-job-/).map((x) => x.props.testID)).toEqual(['j3-job-job-2', 'j3-job-job-1']);
    expect(screen.queryByTestId('j3-preview')).toBeNull();
    expect(screen.queryByTestId('j3-more')).toBeNull();
    await fireEvent.press(first);
    expect(router.push).toHaveBeenCalledWith('/v2/J4Job?jobId=job-1');
  });

  it('hours typed as the shift are said once, and names are written as people write them', async () => {
    await show(fakeApi({ ...on, suitableJobs: async () => jobsPage([suitableJob({ area: 'Btm', shift: '9:10 AM–8:13 PM', workingHours: '09:10-20:13', weeklyOff: 'sunday' })]) }));
    const card = await screen.findByTestId('j3-job-job-1');
    expect(card).toHaveTextContent(/· BTM.*9:10 AM to 8:13 PM.*Weekly off: Sunday/);
    expect(card).not.toHaveTextContent(/9:10 AM–8:13 PM/);
  });

  it('shows no sample value', async () => {
    await show(fakeApi({ ...on, suitableJobs: async () => jobsPage() }));
    await screen.findByTestId('j3-job-job-1');
    for (const sample of [/JP Nagar/, /Best match/, /Verified/i, /Whitefield/, /Puttenahalli/, /Outside your areas/, /posted/i, /₹15,000/, /₹16,000/, /WhatsApp/, /3 jobs/]) expect(screen.queryByText(sample)).toBeNull();
  });

  it('"Show more jobs" asks for the next page, and a job is never drawn twice', async () => {
    const api = fakeApi({
      ...on,
      suitableJobs: async (_p: string, page: number) =>
        page === 1 ? jobsPage([suitableJob(), suitableJob({ id: 'job-2' })], { pageSize: 2, total: 3 }) : jobsPage([suitableJob({ id: 'job-2' }), suitableJob({ id: 'job-3' })], { page: 2, pageSize: 2, total: 3 }),
    });
    await show(api);
    await fireEvent.press(await screen.findByTestId('j3-more'));
    expect(await screen.findByTestId('j3-job-job-3')).toBeTruthy();
    expect(api.suitableJobs.mock.calls).toEqual([['p-js', 1], ['p-js', 2]]);
    expect(screen.getAllByTestId('j3-job-job-2')).toHaveLength(1);
    expect(screen.queryByTestId('j3-more')).toBeNull();
  });

  it('a next page that fails keeps the jobs on screen and can be asked again', async () => {
    let fails = true;
    await show(
      fakeApi({
        ...on,
        suitableJobs: async (_p: string, page: number) => {
          if (page === 1) return jobsPage([suitableJob()], { pageSize: 1, total: 2 });
          if (fails) throw networkError();
          return jobsPage([suitableJob({ id: 'job-2' })], { page: 2, pageSize: 1, total: 2 });
        },
      }),
    );
    await fireEvent.press(await screen.findByTestId('j3-more'));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    expect(screen.getByTestId('j3-job-job-1')).toBeTruthy();
    fails = false;
    await fireEvent.press(screen.getByTestId('j3-more'));
    expect(await screen.findByTestId('j3-job-job-2')).toBeTruthy();
  });

  it('the order can be changed; while more pages wait it says which jobs it covers, and no job is hidden', async () => {
    const near = suitableJob({ id: 'job-near', salaryMinPaise: 1_500_000, salaryMaxPaise: 1_600_000 });
    const noPay = suitableJob({ id: 'job-nopay', salaryMinPaise: null, salaryMaxPaise: null });
    const best = suitableJob({ id: 'job-best', salaryMinPaise: 1_800_000, salaryMaxPaise: 2_200_000 });
    expect(inOrder([near, noPay, best], 'Nearest').map((j) => j.id)).toEqual(['job-near', 'job-nopay', 'job-best']);
    expect(inOrder([near, noPay, best], 'Highest pay').map((j) => j.id)).toEqual(['job-best', 'job-near', 'job-nopay']);
    await show(fakeApi({ ...on, suitableJobs: async () => jobsPage([near, noPay, best], { pageSize: 3, total: 9 }) }));
    await screen.findByTestId('j3-job-job-near');
    const order = () => screen.getAllByTestId(/^j3-job-/).map((card) => card.props.testID);
    expect(order()).toEqual(['j3-job-job-near', 'j3-job-job-nopay', 'j3-job-job-best']);
    expect(screen.queryByTestId('j3-sort-covers')).toBeNull();
    await fireEvent.press(screen.getByText('Highest pay'));
    expect(order()).toEqual(['j3-job-job-best', 'j3-job-job-near', 'j3-job-job-nopay']);
    expect(screen.getByTestId('j3-sort-covers')).toHaveTextContent(/for the 3 jobs shown here/);
  });

  it('the salary the person saved, with the way to change it; left out when it is not known', async () => {
    const details: ProfileDetails = { profileId: 'p-js', kind: 'job_seeker', code: 'JS-1234', canEdit: true, values: { minSalary: 1_800_000, maxSalary: 2_200_000, salaryPeriod: 'monthly' }, locked: {} };
    const first = await show(fakeApi({ ...on, suitableJobs: async () => jobsPage(), profileDetails: async () => details }));
    expect(await screen.findByTestId('j3-salary')).toHaveTextContent(/Salary you want.*₹18,000 to ₹22,000 a month.*Change/);
    await fireEvent.press(screen.getByTestId('j3-salary'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J2fSalaryNudge?first=minSalary');
    await first.unmount();
    await show(fakeApi({ ...on, suitableJobs: async () => jobsPage(), profileDetails: jest.fn().mockRejectedValue(networkError()) }));
    expect(await screen.findByTestId('j3-job-job-1')).toBeTruthy();
    expect(screen.queryByTestId('j3-salary')).toBeNull();
  });

  it('no word about a fee, switched on or off', async () => {
    const first = await show(fakeApi({ ...on, suitableJobs: async () => jobsPage() }));
    await screen.findByTestId('j3-job-job-1');
    expect(screen.queryByText(/fee|₹499|how to pay/i)).toBeNull();
    await first.unmount();
    await show(fakeApi({ config: configWith(undefined) }));
    await screen.findByTestId('j3-soon');
    expect(screen.queryByText(/fee|₹|sign-up/i)).toBeNull();
  });

  it('a sign-up that is not finished may look, and is told what to do first', async () => {
    await show(fakeApi({ ...on, suitableJobs: async () => jobsPage([suitableJob()], { canSayInterested: false }) }));
    expect(await screen.findByTestId('j3-preview')).toHaveTextContent(/finish your sign-up first/);
    await fireEvent.press(screen.getByTestId('j3-finish'));
    expect(router.push).toHaveBeenCalledWith('/v2/J9Verify');
  });

  it.each([[false], [undefined]])('switched off in the config (%s): an honest empty state, never "coming soon", and no list is asked for', async (flag) => {
    const api = fakeApi({ config: configWith(flag) });
    await show(api);
    expect(await screen.findByTestId('j3-soon')).toHaveTextContent(/Jobs that suit you will show here.*it shows under Interviews/);
    expect(screen.queryByText(/coming soon/i)).toBeNull();
    expect(api.suitableJobs).not.toHaveBeenCalled();
    expect(screen.queryByTestId('j3-retry')).toBeNull();
    await fireEvent.press(screen.getByTestId('j3-soon-offers'));
    expect(router.push).toHaveBeenCalledWith('/v2/J5Requests');
    await fireEvent.press(screen.getByTestId('j3-soon-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
  });

  it.each([
    ['FEATURE_OFF', { code: 'FEATURE_OFF' }],
    ['a plain 404', { statusCode: 404, message: 'Cannot GET' }],
  ])('the server answers %s: the empty state, never an error', async (_name, body) => {
    await show(fakeApi({ ...on, suitableJobs: jest.fn().mockRejectedValue(refused(404, body)) }));
    expect(await screen.findByTestId('j3-soon')).toBeTruthy();
    expect(screen.queryByTestId('j3-retry')).toBeNull();
    expect(screen.queryByText('staff words')).toBeNull();
  });

  it('when the config cannot be read, the list answers for itself', async () => {
    await show(fakeApi({ config: jest.fn().mockRejectedValue(networkError()), suitableJobs: async () => jobsPage() }));
    expect(await screen.findByTestId('j3-job-job-1')).toBeTruthy();
  });

  it.each<[JobsWaiting, RegExp, string]>([
    ['consent', /Your permission is needed first/, '/v2/J9Verify'],
    ['details', /Some of your details are missing/, '/v2/J2fSalaryNudge'],
    ['placed', /You have a job/, '/v2/J7MyJobs'],
    ['offer_open', /Your interview comes first/, '/v2/J5Requests'],
    ['paused', /Jobs are not showing for you right now/, '/v2/X2Help'],
    ['other', /Jobs are not showing for you right now/, '/v2/X2Help'],
  ])('waiting "%s" says why in plain words and leads on', async (waiting, words, route) => {
    await show(fakeApi({ ...on, suitableJobs: async () => jobsPage([], { waiting, canSayInterested: false }) }));
    expect(await screen.findByTestId('j3-waiting')).toHaveTextContent(words);
    expect(screen.queryByTestId('j3-empty')).toBeNull();
    await fireEvent.press(screen.getByTestId('j3-waiting-next'));
    expect(router.push).toHaveBeenCalledWith(route);
  });

  it('no job suits: it says so', async () => {
    await show(fakeApi({ ...on, suitableJobs: async () => jobsPage([]) }));
    expect(await screen.findByTestId('j3-empty')).toHaveTextContent(/No job suits you right now/);
  });

  it('a list that does not load can be tried again', async () => {
    const suitableJobs = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(jobsPage());
    await show(fakeApi({ ...on, suitableJobs }));
    await fireEvent.press(await screen.findByTestId('j3-retry'));
    expect(await screen.findByTestId('j3-job-job-1')).toBeTruthy();
  });

  it('a profile the server does not find is a plain message, not the empty state', async () => {
    await show(fakeApi({ ...on, suitableJobs: jest.fn().mockRejectedValue(refused(404, { code: 'PROFILE_NOT_FOUND' })) }));
    expect(await screen.findByText('We could not find your profile. Talk to Laboura in Help.')).toBeTruthy();
    expect(screen.queryByTestId('j3-soon')).toBeNull();
  });

  it('an account with no job seeker profile goes to the start', async () => {
    const api = fakeApi(on);
    await show(api, account({ profiles: [bizProfile] }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.suitableJobs).not.toHaveBeenCalled();
  });

  it('words for hours and years', () => {
    expect(hoursWords('09:00-18:00')).toBe('9:00 AM to 6:00 PM');
    expect(hoursWords('9 to 6, half day Saturday')).toBe('9 to 6, half day Saturday');
    expect(yearsWords(0)).toBe('New to this work');
    expect(yearsWords(1)).toBe('1 year of work');
    expect(yearsWords(null)).toBeNull();
    expect(payRange({ salaryMinPaise: 1_500_000, salaryMaxPaise: 1_500_000 })).toBe('₹15,000');
    expect(payRange({ salaryMinPaise: null, salaryMaxPaise: 1_800_000 })).toBe('₹18,000');
    expect(payRange({ salaryMinPaise: null, salaryMaxPaise: null })).toBeNull();
  });
});

describe('the switch', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('the connected build draws the connected screen', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><J3Jobs /></V2Provider>, { api: fakeApi({ ...on, suitableJobs: async () => jobsPage() }), account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('j3-job-job-1')).toBeTruthy();
    expect(screen.queryByText(/Salary you want/)).toBeNull();
  });
});
