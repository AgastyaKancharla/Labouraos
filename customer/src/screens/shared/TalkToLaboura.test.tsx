import { Linking } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { ContactSheet, contactSubject } from './ContactSheet';
import { TalkToLaboura } from './TalkToLaboura';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const config = (support: { phone: string | null; email: string | null } | undefined) =>
  fakeApi({ config: async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, support }) });

beforeEach(() => jest.clearAllMocks());

describe('Talk to Laboura', () => {
  it('Call us dials the server number; the ID and More help show', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderWithApp(<TalkToLaboura code="JS-00013" />, { api: config({ phone: '+91 80 1234 5678', email: 'help@laboura.test' }), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await fireEvent.press(await screen.findByTestId('talk-call'));
    expect(openURL).toHaveBeenCalledWith('tel:+918012345678');
    expect(screen.getByTestId('talk-code')).toHaveTextContent(/JS-00013/);
    await fireEvent.press(screen.getByTestId('talk-more-help'));
    expect(router.push).toHaveBeenCalledWith('/help');
  });

  it('In-app chat (21 Dec 2026): "Chat with us" opens the chat; without a profile it is not shown', async () => {
    await renderWithApp(<TalkToLaboura code="JS-00013" />, { api: config({ phone: null, email: null }), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await fireEvent.press(await screen.findByTestId('talk-chat'));
    expect(router.push).toHaveBeenCalledWith('/chat');
    expect(screen.getByTestId('talk-to-laboura')).toHaveTextContent(/Our own team is here to help/);
  });

  it('no phone: no Call tile; no phone and no email: only the ID and More help', async () => {
    await renderWithApp(<TalkToLaboura code="JS-1" />, { api: config({ phone: null, email: 'help@laboura.test' }) });
    expect(await screen.findByTestId('talk-email')).toBeTruthy();
    expect(screen.queryByTestId('talk-call')).toBeNull();
  });

  it('an older server with no support field hides both tiles', async () => {
    await renderWithApp(<TalkToLaboura code="JS-1" />, { api: config(undefined) });
    expect(await screen.findByTestId('talk-more-help')).toBeTruthy();
    expect(screen.queryByTestId('talk-call')).toBeNull();
    expect(screen.queryByTestId('talk-email')).toBeNull();
    expect(screen.queryByTestId('talk-chat')).toBeNull();
  });
});

describe('Contact sheet', () => {
  it('email subject is "<topic> · <ID>" for the picked topic', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderWithApp(<ContactSheet visible onClose={() => undefined} code="JS-00013" />, {
      api: config({ phone: null, email: 'help@laboura.test' }),
      account: account({ profiles: [jsProfile] }),
      activeProfileId: jsProfile.id,
    });
    await fireEvent.press(await screen.findByTestId('contact-topic-hit'));
    await fireEvent.press(screen.getByTestId('contact-email'));
    expect(openURL).toHaveBeenCalledWith(`mailto:help@laboura.test?subject=${encodeURIComponent('A hit · JS-00013')}`);
    expect(screen.queryByTestId('contact-call')).toBeNull();
    expect(contactSubject('payment', 'JS-1')).toBe('Payment or refund · JS-1');
  });
});
