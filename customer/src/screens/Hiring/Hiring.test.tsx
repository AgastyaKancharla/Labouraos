import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { hiringAnswer } from '@/test/v3bFixtures';
import Hiring from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('Hiring tab (v3, 6 Dec 2026)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('lists every vacancy with how far it got; open ones first; a tap opens its page', async () => {
    const api = fakeApi({ hiring: jest.fn(async () => hiringAnswer()) });
    await renderWithApp(<Hiring />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    const row = await screen.findByTestId('hiring-row-VC-00018');
    expect(row).toHaveTextContent(/Housekeeping · 1 of 2 filled/);
    expect(row).toHaveTextContent(/4 shown · 2 interviews · 1 joined/);
    expect(row).toHaveTextContent(/₹17,000–₹19,000 a month/);
    expect(screen.getByTestId('hiring-row-VC-00012')).toHaveTextContent(/Closed/);
    expect(screen.getByTestId('hiring-stat-open')).toHaveTextContent(/1/);
    expect(screen.getByTestId('hiring-stat-guarantee')).toHaveTextContent(/2/);
    expect(api.hiring).toHaveBeenCalledWith('p-biz');
    await fireEvent.press(row);
    expect(router.push).toHaveBeenCalledWith('/vacancy/view?vacancyId=v-1');
    await fireEvent.press(screen.getByTestId('hiring-add'));
    expect(router.push).toHaveBeenCalledWith('/vacancy/new');
  });

  it('no vacancies: says how to start', async () => {
    const api = fakeApi({ hiring: jest.fn(async () => hiringAnswer({ vacancies: [] })) });
    await renderWithApp(<Hiring />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
    expect(await screen.findByText('No vacancies yet. Add one and we will start finding staff.')).toBeTruthy();
  });

  it('not a business: asks nothing of the server', async () => {
    const api = fakeApi();
    await renderWithApp(<Hiring />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: 'p-js' });
    expect(await screen.findByText('This is for business profiles.')).toBeTruthy();
    expect(api.hiring).not.toHaveBeenCalled();
  });
});
