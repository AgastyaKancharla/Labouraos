import { Linking } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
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

  it('Contact us (21 Dec 2026): Chat on WhatsApp opens a chat with Laboura\'s number and his ID typed in', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const api = fakeApi({
      config: async () => ({ googleSignIn: true, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, support: { phone: '1800 123 4567', email: null, whatsapp: '919876543210' } }) as never,
      callbackRequests: async () => [],
    });
    await renderWithApp(<Help />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('help-whatsapp')).toHaveTextContent(/\+91 98765 43210/);
    expect(screen.getByTestId('help-call')).toHaveTextContent(/1800 123 4567/);
    expect(screen.queryByTestId('help-email')).toBeNull();
    await fireEvent.press(screen.getByTestId('help-whatsapp'));
    expect(openURL).toHaveBeenCalledWith(`https://wa.me/919876543210?text=${encodeURIComponent(`Hi Laboura, my ID is ${jsProfile.code}.`)}`);
    openURL.mockRestore();
  });

  it('Contact us: no WhatsApp number on the server, no WhatsApp row; the job seeker gets the new questions', async () => {
    await renderWithApp(<Help />, { api: fakeApi({ callbackRequests: async () => [] }), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await fireEvent.press(await screen.findByTestId('help-faq-q-faq.js.startQ'));
    expect(screen.getByTestId('help-faq-job_seeker')).toHaveTextContent(/whichever happens last/);
    expect(screen.queryByTestId('help-whatsapp')).toBeNull();
  });

  it('In-app chat (21 Dec 2026): "Chat with us" is the first way to contact us and opens the chat', async () => {
    await renderWithApp(<Help />, { api: fakeApi({ callbackRequests: async () => [] }), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    const row = await screen.findByTestId('help-chat');
    expect(row).toHaveTextContent(/Chat with us/);
    expect(screen.getByTestId('help-contact')).toHaveTextContent(/^Chat with us/);
    await fireEvent.press(row);
    expect(router.push).toHaveBeenCalledWith('/chat');
  });

  it('"Problem with this?" opens Help with the Contact sheet on its topic', async () => {
    searchParams.current = { topic: 'interview' };
    await renderWithApp(<Help />, { api: fakeApi({ callbackRequests: async () => [] }), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('help-faq-job_seeker')).toBeTruthy();
    expect(await screen.findByTestId('contact-sheet')).toBeTruthy();
    searchParams.current = {};
  });
});
