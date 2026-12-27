import { screen, fireEvent } from '@testing-library/react-native';
import { toSuitableJobs, toSuitablePeople } from '@/api/interest';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizHome, bizProfile, jsHome, jsProfile } from '@/test/fixtures';
import { configWith, jobsPage, peoplePage, suitableJob, suitablePerson } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { hiringAnswer } from '@/test/v3bFixtures';
import { V2Provider } from '../store';
import LiveB3People from './LiveB3People';
import LiveJ2Home from './LiveJ2Home';
import LiveJ3Jobs from './LiveJ3Jobs';
import LiveJ4Job from './LiveJ4Job';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const config = configWith(true);
const me = account({ profiles: [jsProfile] });
const far = suitableJob({ id: 'job-far', distanceKm: 9, fits: false, notes: [{ code: 'distance', distanceKm: 9, limitKm: 8 }, { code: 'pay', payUpToPaise: 1_400_000, wantedPaise: 1_500_000 }, { code: 'start', date: '2027-01-27' }] });

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('never a dead end (owner, 28 Dec 2026)', () => {
  it('reads the server strictly: an older answer is all fits, a broken note is dropped', () => {
    const old = toSuitableJobs({ jobs: [{ id: 'a' }] }, 1);
    expect(old.jobs[0]).not.toHaveProperty('fits');
    expect(old).not.toHaveProperty('otherOpenings');
    const now = toSuitableJobs({ jobs: [{ id: 'a', fits: false, notes: [{ code: 'pay', payUpToPaise: 1 }, { code: 'shift', shift: 'night' }, { code: 'start', date: 'soon' }, { code: 'x' }] }], otherOpenings: [{ id: 'b' }] }, 1);
    expect(now.jobs[0]).toMatchObject({ fits: false, notes: [{ code: 'shift', shift: 'night' }] });
    expect(now.otherOpenings?.map((job) => job.id)).toEqual(['b']);
    expect(toSuitablePeople({ people: [{ ref: 'r', fits: false }] }, 1).people[0]).toMatchObject({ fits: false, notes: [] });
  });

  it('shows the other jobs in the work under their own heading, each with a short line', async () => {
    await renderWithApp(<V2Provider><LiveJ3Jobs /></V2Provider>, { api: fakeApi({ config, suitableJobs: async () => jobsPage([suitableJob(), far]) }), account: me });
    const card = await screen.findByTestId('j3-job-job-far');
    expect(screen.getByText('More jobs in your work')).toBeTruthy();
    expect(card).toHaveTextContent(/9 km away. You chose 8 km.*Pays up to ₹14,000. You want ₹15,000/);
    expect(card).not.toHaveTextContent(/join|suit/i);
    expect(screen.getByText('2 jobs open in your work')).toBeTruthy();
  });

  it('under the own jobs: jobs of close work, with one tap to add it; on Home too', async () => {
    const api = () => fakeApi({ config, home: async () => jsHome(), suitableJobs: async () => jobsPage([suitableJob()], { otherOpenings: [suitableJob({ id: 'o-1', trade: 'Store helper' })] }) });
    const jobs = await renderWithApp(<V2Provider><LiveJ3Jobs /></V2Provider>, { api: api(), account: me });
    expect(await screen.findByTestId('j3-similar')).toHaveTextContent('Similar work you can do');
    expect(screen.getByTestId('j3-job-o-1')).toHaveTextContent(/Store helper/);
    await fireEvent.press(screen.getByTestId('j3-similar-add-o-1'));
    expect(router.push).toHaveBeenCalledWith('/v2/J2fSalaryNudge?first=trades&add=Store%20helper');
    await jobs.unmount();
    await renderWithApp(<V2Provider><LiveJ2Home /></V2Provider>, { api: api(), account: me });
    expect(await screen.findByTestId('j2-similar')).toBeTruthy();
    expect(screen.getByTestId('j2-add-o-1')).toBeTruthy();
  });

  it('with none in the work, shows other openings and adds the work in one tap', async () => {
    const api = fakeApi({ config, suitableJobs: async () => jobsPage([], { otherOpenings: [suitableJob({ id: 'o-1', trade: 'Cook' })] }) });
    await renderWithApp(<V2Provider><LiveJ3Jobs /></V2Provider>, { api, account: me });
    await fireEvent.press(await screen.findByTestId('j3-add-o-1'));
    expect(router.push).toHaveBeenCalledWith('/v2/J2fSalaryNudge?first=trades&add=Cook');
    expect(screen.getByTestId('j3-other-title')).toHaveTextContent(/Other jobs open now/);
    expect(screen.queryByTestId('j3-empty')).toBeNull();
  });

  it('a job of another work has "Add this work" and no "Interested"', async () => {
    searchParams.current = { jobId: 'o-1' };
    const api = fakeApi({ config, suitableJobs: async () => jobsPage([], { otherOpenings: [suitableJob({ id: 'o-1', trade: 'Cook' })] }) });
    await renderWithApp(<V2Provider><LiveJ4Job /></V2Provider>, { api, account: me });
    expect(await screen.findByTestId('j4-add-work')).toBeTruthy();
    expect(screen.queryByTestId('j4-interested')).toBeNull();
    expect(screen.queryByTestId('j4-fits')).toBeNull();
  });

  it('a business sees who fits best, then the others in the work', async () => {
    searchParams.current = { vacancyId: 'v-1' };
    const later = suitablePerson({ ref: 'ref-2', firstName: 'Mohan', interest: 'other_side', fits: false, notes: [{ code: 'pay', payUpToPaise: 1_400_000, wantedPaise: 1_500_000 }, { code: 'start', date: '2027-01-27' }] });
    const api = fakeApi({ config, hiring: async () => hiringAnswer(), home: async () => bizHome({ vacancies: [] }), suitablePeople: async () => peoplePage([later, suitablePerson()]) });
    await renderWithApp(<V2Provider><LiveB3People /></V2Provider>, { api, account: account({ profiles: [bizProfile] }) });
    expect(await screen.findByTestId('b3-person-ref-2')).toHaveTextContent(/Wants ₹15,000.*Can join from Wed 27 Jan/);
    const page = JSON.stringify(screen.toJSON());
    expect(page.indexOf('b3-person-ref-1')).toBeLessThan(page.indexOf('More people in this work'));
    expect(page.indexOf('More people in this work')).toBeLessThan(page.indexOf('b3-person-ref-2'));
    expect(screen.getByText('Fit best')).toBeTruthy();
    expect(screen.getByTestId('b3-count')).toHaveTextContent('2 people in this work');
  });
});
