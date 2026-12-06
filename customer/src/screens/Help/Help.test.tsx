import { screen } from '@testing-library/react-native';
import { searchParams } from '@/test/expo-router-mock';
import { account, bizProfile, jsProfile, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Help from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('Help (app v3)', () => {
  it('a partner gets partner questions, with the server amount', async () => {
    await renderWithApp(<Help />, { api: fakeApi(), account: account({ profiles: [refProfile] }), activeProfileId: refProfile.id });
    expect(await screen.findByTestId('help-faq-referral_partner')).toHaveTextContent(/₹150 for every person you refer who joins a job/);
  });

  it('a business gets business questions', async () => {
    await renderWithApp(<Help />, { api: fakeApi(), account: account({ profiles: [bizProfile] }), activeProfileId: bizProfile.id });
    expect(await screen.findByTestId('help-faq-business')).toHaveTextContent(/A worker left/);
  });

  it('"Problem with this?" opens Help on its topic', async () => {
    searchParams.current = { topic: 'interview' };
    await renderWithApp(<Help />, { api: fakeApi(), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('help-faq-job_seeker')).toBeTruthy();
    expect(screen.getByTestId('help-topic')).toHaveTextContent(/Interview/);
    searchParams.current = {};
  });
});
