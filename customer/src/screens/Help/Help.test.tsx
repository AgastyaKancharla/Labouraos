import { fireEvent, screen } from '@testing-library/react-native';
import { searchParams } from '@/test/expo-router-mock';
import { account, bizProfile, jsProfile, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Help from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('Help (app v3)', () => {
  it('a partner gets partner questions, with the server amount', async () => {
    await renderWithApp(<Help />, { api: fakeApi(), account: account({ profiles: [refProfile] }), activeProfileId: refProfile.id });
    await fireEvent.press(await screen.findByTestId('help-faq-q-faq.ref.earnQ'));
    expect(screen.getByTestId('help-faq-referral_partner')).toHaveTextContent(/₹150 for every person you refer who joins a job/);
  });

  it('a business gets business questions', async () => {
    await renderWithApp(<Help />, { api: fakeApi(), account: account({ profiles: [bizProfile] }), activeProfileId: bizProfile.id });
    await fireEvent.press(await screen.findByTestId('help-faq-q-faq.biz.replaceQ'));
    expect(screen.getByTestId('help-faq-business')).toHaveTextContent(/A worker left/);
  });

  it('Call us and Email us come from the server; no call-back request; the last requests show with their status', async () => {
    const api = fakeApi({
      config: async () => ({ googleSignIn: true, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, support: { phone: '+91 80 1234 5678', email: 'hello@laboura.test' } }) as never,
      callbackRequests: async () => [{ id: 'r1', topic: 'profile_change', status: 'assigned', preferredFrom: null, preferredTo: null, createdAt: '2026-12-05T06:00:00Z', doneAt: null }],
    });
    await renderWithApp(<Help />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('help-call')).toHaveTextContent(/\+91 80 1234 5678/);
    expect(screen.getByTestId('help-email')).toHaveTextContent(/hello@laboura.test/);
    expect(await screen.findByTestId('help-request-r1')).toHaveTextContent(/Agent will call/);
    expect(screen.queryByTestId('help-submit')).toBeNull();
    expect(screen.getByTestId('help-fraud')).toHaveTextContent(/never ask you to pay anyone for a job/);
    await fireEvent.press(screen.getByTestId('help-email'));
    expect(await screen.findByTestId('contact-sheet')).toBeTruthy();
  });

  it('"Problem with this?" opens Help with the Contact sheet on its topic', async () => {
    searchParams.current = { topic: 'interview' };
    await renderWithApp(<Help />, { api: fakeApi({ callbackRequests: async () => [] }), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('help-faq-job_seeker')).toBeTruthy();
    expect(await screen.findByTestId('contact-sheet')).toBeTruthy();
    searchParams.current = {};
  });
});
