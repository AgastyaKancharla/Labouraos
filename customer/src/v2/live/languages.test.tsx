import { Text } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { I18nProvider, LANGUAGE_STORAGE_KEY, type Language, useI18n } from '@/i18n';
import { createMemoryStore } from '@/lib/storage';
import { searchParams } from '@/test/expo-router-mock';
import { account, jsHome, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { mockStepsApi } from '@/verify/mockSteps';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import { V2Provider } from '../store';
import { Btn, List } from '../ui';
import { LanguageRow } from './LanguageRow';
import LiveJ1Register from './LiveJ1Register';
import LiveJ2Home from './LiveJ2Home';
import LiveJ8Me from './LiveJ8Me';
import LiveS2Login from './LiveS2Login';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const meena = { ...jsProfile, id: 'p-9', code: 'JS-7001', displayName: 'Meena' };
const meenaHome = async () => jsHome({ firstName: 'Meena', code: 'JS-7001', interview: { status: 'booked', startsAt: '2026-12-28T05:30:00.000Z', businessName: 'Test Tiffins', address: '12 Test Road', latitude: null, longitude: null, replyDueAt: null } });
const pinConfig = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const, support: { phone: '+91 80000 00000', email: null } });

/** Every word on the screen, to look for English that was left over. */
function wordsOnScreen(): string[] {
  const words: string[] = [];
  const walk = (node: unknown): void => {
    if (typeof node === 'string') words.push(node);
    else if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') walk((node as { children?: unknown }).children);
  };
  walk(screen.toJSON());
  return words;
}

/** English words that are right on a Hindi or Kannada screen: names, codes and the few kept as they are. */
const KEPT = /Laboura|Meena|JS-7001|Test Tiffins|12 Test Road|WhatsApp|PIN|ID|AM|PM|code/g;
const englishLeft = () => wordsOnScreen().filter((text) => /[A-Za-z]{2,}/.test(text.replace(KEPT, '')));

describe('the connected screens in Hindi and Kannada', () => {
  beforeEach(() => {
    searchParams.current = {};
    jest.clearAllMocks();
  });

  const home = (language: Language) =>
    renderWithApp(
      <V2Provider>
        <LiveJ2Home />
      </V2Provider>,
      { api: fakeApi({ home: meenaHome, config: pinConfig }), account: account({ profiles: [meena] }), language },
    );

  it('the job seeker’s home in Hindi', async () => {
    await home('hi');
    expect(await screen.findByText('नमस्ते, Meena')).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['होम', 'नौकरियां', 'इंटरव्यू', 'मैं']);
    expect(screen.getByTestId('j2-news')).toHaveTextContent(/आपका इंटरव्यू तय हो गया.*सोम 28 दिसंबर, 11:00 AM · Test Tiffins · 12 Test Road/);
    expect(screen.getByTestId('j2-left')).toHaveTextContent('आपकी सहमति, फोटो और ID जांचकिसी भी बिज़नेस में जाने से पहले ज़रूरी');
    expect(screen.getByLabelText('मदद')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it('the job seeker’s home in Kannada', async () => {
    await home('kn');
    expect(await screen.findByText('ನಮಸ್ಕಾರ, Meena')).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['ಹೋಮ್', 'ಕೆಲಸಗಳು', 'ಇಂಟರ್ವ್ಯೂ', 'ನಾನು']);
    expect(screen.getByTestId('j2-news')).toHaveTextContent(/ನಿಮ್ಮ ಇಂಟರ್ವ್ಯೂ ನಿಗದಿಯಾಗಿದೆ.*ಸೋಮ 28 ಡಿಸೆಂಬರ್, 11:00 AM · Test Tiffins · 12 Test Road/);
    expect(screen.getByTestId('j2-left')).toHaveTextContent('ನಿಮ್ಮ ಸಮ್ಮತಿ, ಫೋಟೋ ಮತ್ತು ID ಪರಿಶೀಲನೆಯಾವುದೇ ಬಿಸಿನೆಸ್‌ಗೆ ಹೋಗುವ ಮೊದಲು ಬೇಕು');
    expect(englishLeft()).toEqual([]);
  });

  it('a language without lines yet (Telugu) shows the home in English', async () => {
    await home('te');
    expect(await screen.findByText('Hello, Meena')).toBeTruthy();
  });

  const signUp = (language: Language) =>
    renderWithApp(
      <V2Provider>
        <StepsApiProvider api={mockStepsApi(0, undefined, { withoutCode: true })}>
          <LiveJ1Register />
        </StepsApiProvider>
      </V2Provider>,
      { api: fakeApi(), account: account(), language },
    );

  it.each([
    ['hi', 'आपकी उम्र क्या है?', 'महीना: चुनें', 'मार्च', '1 / 10', 'कृपया जन्म की पूरी तारीख लिखें: दिन, महीना और साल।'],
    ['kn', 'ನಿಮ್ಮ ವಯಸ್ಸು ಎಷ್ಟು?', 'ತಿಂಗಳು: ಆರಿಸಿ', 'ಮಾರ್ಚ್', '1 / 10', 'ದಯವಿಟ್ಟು ಹುಟ್ಟಿದ ದಿನಾಂಕ ಪೂರ್ತಿ ಹಾಕಿ: ದಿನ, ತಿಂಗಳು ಮತ್ತು ವರ್ಷ.'],
  ] as const)('sign-up step 1 (%s): the question, the months, the step and what is missing', async (language, question, month, march, step, problem) => {
    await signUp(language);
    expect(await screen.findByText(question)).toBeTruthy();
    expect(screen.getByText(step)).toBeTruthy();
    // Nothing filled in: the person is told what is missing, in their language.
    await fireEvent.press(screen.getByTestId('j1-next'));
    expect(await screen.findByText(problem)).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    // The months of the list are in the language, and picking one still works.
    await fireEvent.press(screen.getByLabelText(month));
    await fireEvent.press(screen.getByText(march));
    await fireEvent.changeText(screen.getByTestId('j1-dob-day'), '10');
    await fireEvent.changeText(screen.getByTestId('j1-dob-year'), '1995');
    await fireEvent.press(screen.getByTestId('j1-next'));
    expect(await screen.findByTestId('j1-trade-Cook')).toBeTruthy();
  });

  it.each([
    ['hi', 'लॉग इन', 'वह नंबर लिखें जिससे आपने रजिस्टर किया था', '10 अंकों का मोबाइल नंबर डालें।', 'अपना 4 अंकों का PIN डालें', '+91 98765 43210 के लिए'],
    ['kn', 'ಲಾಗ್ ಇನ್', 'ನೀವು ನೋಂದಣಿ ಮಾಡಿದ ನಂಬರ್ ಬರೆಯಿರಿ', '10 ಅಂಕಿಯ ಮೊಬೈಲ್ ನಂಬರ್ ಹಾಕಿ.', 'ನಿಮ್ಮ 4 ಅಂಕಿಯ PIN ಹಾಕಿ', '+91 98765 43210 ಗೆ'],
  ] as const)('log in (%s): the number page, a wrong number, the PIN page', async (language, logIn, which, wrong, pinTitle, forNumber) => {
    searchParams.current = { mode: 'Returning user' };
    const api = fakeApi({ config: pinConfig, pinStart: async () => ({ state: 'enter_pin' as const, lockedUntil: null }) });
    await renderWithApp(
      <V2Provider>
        <LiveS2Login />
      </V2Provider>,
      { api, language },
    );
    expect(await screen.findByText(which)).toBeTruthy();
    expect(screen.getAllByText(logIn).length).toBeGreaterThan(0);
    await fireEvent.changeText(screen.getByTestId('s2-phone'), '12345');
    await fireEvent.press(screen.getByTestId('s2-next'));
    expect(await screen.findByText(wrong)).toBeTruthy();
    expect(api.pinStart).not.toHaveBeenCalled();
    expect(englishLeft()).toEqual([]);
    await fireEvent.changeText(screen.getByTestId('s2-phone'), '98765 43210');
    await fireEvent.press(screen.getByTestId('s2-next'));
    expect(await screen.findByText(pinTitle)).toBeTruthy();
    expect(screen.getByText(forNumber)).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });
});

/** Draws the row and a plain button under one provider, the way the app does, with the app's language beside it. */
function Page() {
  const { language } = useI18n();
  return (
    <>
      <Text testID="app-language">{language}</Text>
      <List>
        <LanguageRow testID="row" />
      </List>
      <Btn label="Try again" testID="again" />
    </>
  );
}

describe('the Language row on Me and Account', () => {
  it('is on Me, changes the whole app at once, and is still chosen after a restart', async () => {
    await renderWithApp(
      <V2Provider>
        <LiveJ8Me />
      </V2Provider>,
      { api: fakeApi({ profileDetails: async () => ({ profileId: 'p-9', kind: 'job_seeker' as const, code: 'JS-7001', canEdit: true, values: { name: 'Meena' }, locked: {} }) }), account: account({ profiles: [meena] }) },
    );
    expect(await screen.findByTestId('j8-language')).toHaveTextContent('LanguageEnglish');
    await screen.unmount();

    const storage = createMemoryStore();
    const start = () =>
      render(
        <I18nProvider storage={storage}>
          <V2Provider>
            <Page />
          </V2Provider>
        </I18nProvider>,
      );
    const first = await start();
    await fireEvent.press(screen.getByTestId('row'));
    await fireEvent.press(screen.getByText('ಕನ್ನಡ'));
    expect(screen.getByTestId('app-language')).toHaveTextContent('kn');
    expect(screen.getByTestId('again')).toHaveTextContent('ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ');
    expect(screen.getByTestId('row')).toHaveTextContent('ಭಾಷೆಕನ್ನಡ');
    await waitFor(async () => expect(await storage.getItem(LANGUAGE_STORAGE_KEY)).toBe('kn'));

    // Closed and opened again: the phone's saved choice.
    await act(async () => first.unmount());
    await start();
    await waitFor(() => expect(screen.getByTestId('again')).toHaveTextContent('ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ'));
  });
});
