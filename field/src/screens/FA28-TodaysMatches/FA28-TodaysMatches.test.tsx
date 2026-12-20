import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { kiran, renderWithApp, type FetchRoute } from '@/test/render';
import TodaysMatchesScreen from '.';
import { TodaysMatchesCard } from './TodaysMatchesCard';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** Owner, 20 Dec 2026: Today's matches for the field agent's own businesses. */
const fit = { why: ['Same trade', 'Salary fits', '2 km'], missing: [], salaryNearMiss: false, distanceKm: 2 };
const person = (id: string, firstName: string, paid: boolean) => ({
  id, code: `JS-${id}`, firstName, age: 29, trade: 'Cook', yearsExperience: 3, area: 'JP Nagar',
  readiness: { key: paid ? 'ready' : 'pay_and_id_left', label: paid ? 'Ready' : 'Pay ₹499 + ID check left', next: '' }, fit, paid, bookable: paid,
});
const answer = {
  updatedAt: '2026-12-20T05:00:00Z',
  summary: { jobs: 1, people: 2, paid: 1, notPaid: 1, bookable: 1, jobsWithNobody: 0 },
  total: 1,
  rows: [{
    id: 'vac-1', code: 'VC-00087', trade: 'Cook', roleTitle: null, business: { id: 'biz-1', code: 'BZ-00012', name: 'Sri Sai Tea Stall' }, area: 'JP Nagar',
    openings: 2, people: [person('1', 'Ramesh', true), person('2', 'Suresh', false)], total: 3, bookableCount: 1, notPaidCount: 1, moreCount: 1,
  }],
};
const route = (body: object): FetchRoute => (url) => (url.includes('/matches/today') ? { status: 200, body } : undefined);

beforeEach(() => jest.clearAllMocks());

describe('FA28 Today\'s matches', () => {
  it('lists my ready jobs with who fits, paid or not paid, and opens Show candidates for the job', async () => {
    const seen: string[] = [];
    await renderWithApp(<TodaysMatchesScreen />, {
      signedInAs: kiran,
      route: (url, init) => {
        seen.push(url);
        return route(answer)(url, init);
      },
    });
    await waitFor(() => screen.getByTestId('tm-job-VC-00087'));
    expect(seen.some((u) => u.includes('/matches/today') && u.includes('mine=true'))).toBe(true);
    expect(screen.getAllByTestId('tm-person')).toHaveLength(2);
    expect(screen.getByText('Paid')).toBeTruthy();
    expect(screen.getByText('Not paid')).toBeTruthy();
    expect(screen.getByText('+1 more fit')).toBeTruthy();
    fireEvent.press(screen.getByTestId('tm-show-VC-00087'));
    expect(router.push).toHaveBeenCalledWith('/businesses/candidates/biz-1?vacancyId=vac-1');
  });

  it('the Today card counts them and opens the list', async () => {
    await renderWithApp(<TodaysMatchesCard enabled />, { signedInAs: kiran, route: route(answer) });
    await waitFor(() => screen.getByTestId('todays-matches-card'));
    expect(screen.getByText('1 of your jobs have people who fit · 2 people')).toBeTruthy();
    fireEvent.press(screen.getByTestId('todays-matches-open'));
    expect(router.push).toHaveBeenCalledWith('/matches');
  });
});
