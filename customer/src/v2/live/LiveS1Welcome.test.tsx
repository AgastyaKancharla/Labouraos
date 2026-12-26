import { StyleSheet, Text } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { LANGUAGE_STORAGE_KEY, useI18n } from '@/i18n';
import { ApiError } from '@/api/errors';
import { router, searchParams } from '@/test/expo-router-mock';
import { account } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import S1Welcome from '../screens/S1Welcome';
import { V2Provider } from '../store';
import LiveS1Welcome from './LiveS1Welcome';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** GET /config with Laboura's own number on it (made up for the test). */
const withSupport = async () => ({
  googleSignIn: false,
  googleWebClientId: null,
  googleIosClientId: null,
  appleSignIn: false,
  otpTestMode: false,
  signInMode: 'pin' as const,
  support: { phone: '+91 80000 00000', email: null },
});

/** Shows the app's own language, so a test can see that the real setter was called. */
function AppLanguage() {
  const { language } = useI18n();
  return <Text testID="app-language">{language}</Text>;
}

const draw = (api = fakeApi()) =>
  renderWithApp(
    <V2Provider>
      <LiveS1Welcome />
      <AppLanguage />
    </V2Provider>,
    { api },
  );

describe('the connected welcome screen (LiveS1Welcome)', () => {
  beforeEach(() => {
    searchParams.current = {};
    jest.clearAllMocks();
  });

  it("ends above the phone's own bottom bar, so Continue is never half hidden", async () => {
    await renderWithApp(
      <SafeAreaInsetsContext.Provider value={{ top: 0, right: 0, bottom: 48, left: 0 }}>
        <V2Provider><LiveS1Welcome /></V2Provider>
      </SafeAreaInsetsContext.Provider>,
      { api: fakeApi() },
    );
    expect(StyleSheet.flatten(screen.getByTestId('live-s1-welcome').props.style).paddingBottom).toBe(48);
  });

  it('starts on the language picker and offers only the languages the app really has', async () => {
    await draw();
    expect(screen.getByText('Choose your language')).toBeTruthy();
    for (const spoken of ['English', 'Hindi', 'Kannada', 'Telugu', 'Tamil', 'Malayalam']) expect(screen.getByTestId(`s1-lang-${spoken}`)).toBeTruthy();
    // A language whose screens are not written is not offered: the app would be half in English.
    for (const missing of ['Bengali', 'Odia', 'Marathi', 'Gujarati', 'Punjabi', 'Assamese', 'Urdu']) expect(screen.queryByTestId(`s1-lang-${missing}`)).toBeNull();
    expect(screen.queryByText(/coming soon/i)).toBeNull();
    // No sound exists, so nothing says "tap the speaker".
    expect(screen.queryByText(/speaker/i)).toBeNull();
    expect(screen.getByTestId('s1-lang-note')).toHaveTextContent('Your choice is saved on this phone.');
    await fireEvent.press(screen.getByTestId('s1-lang-Hindi'));
    expect(screen.getByText('अपनी भाषा चुनें')).toBeTruthy();
    expect(screen.getByTestId('s1-lang-note')).toHaveTextContent('आपकी पसंद इस फोन में सेव रहती है।');
    expect(screen.queryByText('Get started')).toBeNull();
  });

  it('picking a language and Continue calls the app’s own language setter, which saves it on the phone', async () => {
    const { storage } = await draw();
    expect(screen.getByTestId('app-language')).toHaveTextContent('en');
    await fireEvent.press(screen.getByTestId('s1-lang-Kannada'));
    // Nothing is saved until Continue.
    expect(screen.getByTestId('app-language')).toHaveTextContent('en');
    await fireEvent.press(screen.getByTestId('s1-continue'));
    await waitFor(() => expect(screen.getByTestId('app-language')).toHaveTextContent('kn'));
    await waitFor(async () => expect(await storage.getItem(LANGUAGE_STORAGE_KEY)).toBe('kn'));
    // From here every screen is in Kannada.
    expect(screen.getByText('Laboura ಕೆಲಸಗಾರರನ್ನು ಮತ್ತು ಬಿಸಿನೆಸ್‌ಗಳನ್ನು ಸೇರಿಸುತ್ತದೆ, ಇಂಟರ್ವ್ಯೂವರೆಗೆ ನಿಮ್ಮ ಜೊತೆ ಇರುತ್ತದೆ.')).toBeTruthy();
    expect(screen.getByText('ಭಾಷೆ: ಕನ್ನಡ · ಬದಲಿಸಿ')).toBeTruthy();
    expect(screen.getByText('ಕನ್ನಡ ಭಾಷೆಯಲ್ಲಿ')).toBeTruthy();
    expect(screen.getByText('ಶುರು ಮಾಡಿ')).toBeTruthy();
    expect(screen.queryByText('Get started')).toBeNull();
  });

  it('Continue without tapping a card keeps the language the phone already has', async () => {
    const { storage } = await draw();
    await fireEvent.press(screen.getByTestId('s1-continue'));
    await waitFor(async () => expect(await storage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en'));
    expect(screen.getByText('Language: English · change')).toBeTruthy();
  });

  it('the language line goes back to the picker, with the choice still marked', async () => {
    await draw();
    await fireEvent.press(screen.getByTestId('s1-lang-Kannada'));
    await fireEvent.press(screen.getByTestId('s1-continue'));
    await fireEvent.press(screen.getByTestId('s1-change-lang'));
    expect(screen.getByTestId('s1-lang-Kannada')).toBeSelected();
    expect(screen.getByTestId('s1-lang-English')).not.toBeSelected();
  });

  it('Get started and Log in both open the sign-in screen; the privacy line opens the privacy page', async () => {
    searchParams.current = { step: 'welcome' };
    await draw();
    await fireEvent.press(screen.getByTestId('s1-start'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/S2Login');
    await fireEvent.press(screen.getByTestId('s1-login'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/S2Login?mode=Returning%20user');
    await fireEvent.press(screen.getByTestId('s1-privacy'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X4Privacy');
  });

  it('promises looking around only while the lists are switched on', async () => {
    searchParams.current = { step: 'welcome' };
    const off = await draw(fakeApi({ config: withSupport }));
    expect(await screen.findByText('Free to join')).toBeTruthy();
    expect(screen.queryByText('Free to join and look around')).toBeNull();
    await off.unmount();
    await draw(fakeApi({ config: async () => ({ ...(await withSupport()), jobsAndPeople: true }) }));
    expect(await screen.findByText('Free to join and look around')).toBeTruthy();
  });

  it('someone who was signed out is told why, and starts at Log in', async () => {
    const expired = new ApiError({ status: 401, messages: ['Session expired'] });
    await renderWithApp(
      <V2Provider>
        <LiveS1Welcome />
      </V2Provider>,
      { api: fakeApi({ me: jest.fn().mockRejectedValue(expired) }), account: account() },
    );
    expect(await screen.findByTestId('s1-signed-out')).toHaveTextContent('You were signed out. Log in again with your number and PIN.');
  });

  it('the help number is the server’s own, never one written in the app', async () => {
    searchParams.current = { step: 'welcome' };
    await draw(fakeApi({ config: withSupport }));
    expect(await screen.findByTestId('s1-help')).toHaveTextContent('Need help? Call +91 80000 00000');
    expect(screen.queryByText(/91803 12719|080-4831 8000/)).toBeNull();
  });

  it('with no number from the server there is no help line', async () => {
    searchParams.current = { step: 'welcome' };
    const api = fakeApi();
    await draw(api);
    await waitFor(() => expect(api.config).toHaveBeenCalled());
    expect(screen.queryByTestId('s1-help')).toBeNull();
    expect(screen.queryByText(/Need help/)).toBeNull();
    expect(screen.queryByText(/91803 12719|080-4831 8000/)).toBeNull();
  });

  it('the film "How Laboura works" opens and shuts', async () => {
    await draw();
    await fireEvent.press(screen.getByTestId('s1-continue'));
    expect(screen.getByText('In English')).toBeTruthy();
    expect(screen.queryByTestId('film')).toBeNull();
    await fireEvent.press(screen.getByTestId('s1-video'));
    expect(screen.getByTestId('film')).toBeTruthy();
    expect(screen.getByText('What Laboura does')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('film-close'));
    expect(screen.queryByTestId('film')).toBeNull();
  });

  describe('the switch in S1Welcome', () => {
    afterEach(() => {
      delete process.env.EXPO_PUBLIC_V2;
    });

    it('the connected build draws the connected screen', async () => {
      process.env.EXPO_PUBLIC_V2 = '1';
      await renderWithApp(
        <V2Provider>
          <S1Welcome />
        </V2Provider>,
      );
      expect(screen.getByTestId('live-s1-welcome')).toBeTruthy();
      expect(screen.queryByTestId('s1-welcome')).toBeNull();
    });

    it('every other build draws the sample screen, with no providers', async () => {
      await render(<S1Welcome />);
      expect(screen.getByTestId('s1-welcome')).toBeTruthy();
      expect(screen.queryByTestId('live-s1-welcome')).toBeNull();
    });
  });
});
