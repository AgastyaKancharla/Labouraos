import { Text } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { I18nProvider, LANGUAGE_STORAGE_KEY, type Language, useI18n } from '@/i18n';
import { createMemoryStore } from '@/lib/storage';
import { searchParams } from '@/test/expo-router-mock';
import type { Journey, JourneyEntry, PaymentsView } from '@/api/types';
import { account, bizProfile, jsHome, jsProfile, runningJsHome } from '@/test/fixtures';
import { configWith, jobsPage, peoplePage, suitableJob, suitablePerson } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { mockStepsApi } from '@/verify/mockSteps';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import { V2Provider } from '../store';
import { Btn, List } from '../ui';
import { LanguageRow } from './LanguageRow';
import LiveB4Candidate from './LiveB4Candidate';
import LiveJ1Register from './LiveJ1Register';
import LiveJ2Home from './LiveJ2Home';
import LiveJ4Job from './LiveJ4Job';
import LiveJ7MyJobs from './LiveJ7MyJobs';
import LiveJ8Me from './LiveJ8Me';
import LiveQ1Payment from './LiveQ1Payment';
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
const KEPT = /Laboura|Meena|Deepa|JS-7001|Test Tiffins|12 Test Road|Test Nagar|BTM Layout|WhatsApp|Interested|PIN|ID|AM|PM|PF|ESI|UPI|GST|km|code|ra•••@okaxis/g;
function englishLeft(): string[] {
  const words = wordsOnScreen();
  // The screen was really read: an empty answer must never pass.
  expect(words.length).toBeGreaterThan(3);
  return words.filter((text) => /[A-Za-z]{2,}/.test(text.replace(KEPT, '')));
}

describe('the connected screens in the other languages', () => {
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
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['होम', 'नौकरियां', 'इंटरव्यू', 'मैं', 'संपर्क']);
    expect(screen.getByTestId('j2-interview')).toHaveTextContent(/सोम 28 दिसंबर.*11:00 AM.*Test Tiffins.*12 Test Road/);
    expect(screen.getByTestId('j2-left')).toHaveTextContent(/आपकी सहमति, फोटो और ID जांच.*इसे अभी पूरा करें और अपने पहले इंटरव्यू के लिए तैयार रहें/);
    expect(screen.getByLabelText('मदद')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it('the job seeker’s home in Kannada', async () => {
    await home('kn');
    expect(await screen.findByText('ನಮಸ್ಕಾರ, Meena')).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['ಹೋಮ್', 'ಕೆಲಸಗಳು', 'ಇಂಟರ್ವ್ಯೂ', 'ನಾನು', 'ಸಂಪರ್ಕ']);
    expect(screen.getByTestId('j2-interview')).toHaveTextContent(/ಸೋಮ 28 ಡಿಸೆಂಬರ್.*11:00 AM.*Test Tiffins.*12 Test Road/);
    expect(screen.getByTestId('j2-left')).toHaveTextContent(/ನಿಮ್ಮ ಸಮ್ಮತಿ, ಫೋಟೋ ಮತ್ತು ID ಪರಿಶೀಲನೆ.*ಈಗಲೇ ಮುಗಿಸಿ, ನಿಮ್ಮ ಮೊದಲ ಇಂಟರ್ವ್ಯೂಗೆ ಸಿದ್ಧರಾಗಿರಿ/);
    expect(englishLeft()).toEqual([]);
  });

  it.each([
    ['te', 'నమస్తే, Meena'],
    ['ta', 'வணக்கம், Meena'],
    ['ml', 'നമസ്കാരം, Meena'],
  ] as const)('the job seeker’s home (%s): no English is left', async (language, hello) => {
    await home(language);
    expect(await screen.findByText(hello)).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it.each([
    ['te', 'మీరు ఎప్పుడు పుట్టారు?'],
    ['ta', 'நீங்கள் எப்போது பிறந்தீர்கள்?'],
    ['ml', 'നിങ്ങൾ എന്നാണ് ജനിച്ചത്?'],
  ] as const)('sign-up step 1 (%s): no English is left, with what is missing on the page too', async (language, question) => {
    await signUp(language);
    expect(await screen.findByText(question)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j1-next'));
    expect(englishLeft()).toEqual([]);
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
    ['hi', 'आपका जन्म कब हुआ?', 'महीना: चुनें', 'मार्च', '1 / 10', 'इसका जवाब बाकी है'],
    ['kn', 'ನೀವು ಯಾವಾಗ ಹುಟ್ಟಿದಿರಿ?', 'ತಿಂಗಳು: ಆರಿಸಿ', 'ಮಾರ್ಚ್', '1 / 10', 'ಇದಕ್ಕೆ ಇನ್ನೂ ಉತ್ತರ ಬೇಕು'],
  ] as const)('sign-up step 1 (%s): the question, the months, the step and what is missing', async (language, question, month, march, step, problem) => {
    await signUp(language);
    expect(await screen.findByText(question)).toBeTruthy();
    expect(screen.getByText(step)).toBeTruthy();
    // Nothing filled in: the boxes are red, and a screen reader says so in their language.
    await fireEvent.press(screen.getByTestId('j1-next'));
    expect(await screen.findByTestId('j1-dob-day-red')).toBeTruthy();
    expect(screen.getByTestId('j1-dob-day').props.accessibilityHint).toBe(problem);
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

// ------------------------------------------------------------ screens full of what the server sent

const step = (over: Partial<JourneyEntry> & Pick<JourneyEntry, 'id' | 'kind'>): JourneyEntry => ({
  at: '2026-12-05T06:00:00Z', trade: 'Housekeeping', area: 'BTM Layout', salaryMinPaise: 1_700_000, salaryMaxPaise: 1_900_000, salaryPeriod: 'monthly',
  startsAt: null, replyDueAt: null, businessName: null, address: null, latitude: null, longitude: null, result: null, resultReason: null,
  selectedSalaryPaise: null, joiningDate: null, hit: false, interviewId: null, canReply: false, canAskTimeChange: false, timeChangeRequested: false,
  cancelReason: null, newStartsAt: null, ...over,
});

const journey: Journey = {
  guarantee: { day: 12, of: 30, startsAt: '2098-12-20T00:00:00Z', endsAt: '2099-01-19T00:00:00Z' },
  counts: { shared: 3, offers: 2, interviews: 1, hits: 1, hitsMax: 3 },
  entries: [
    step({ id: 'e-offer', kind: 'offer', interviewId: 'iv-2', startsAt: '2099-01-02T05:30:00Z', replyDueAt: '2099-01-01T12:00:00Z', canReply: true, interviewType: 'in_person' }),
    step({ id: 'e-booked', kind: 'interview_booked', interviewId: 'iv-1', businessName: 'Test Tiffins', address: '12 Test Road', startsAt: '2099-01-03T05:30:00Z' }),
    step({ id: 'e-missed', kind: 'interview_missed', interviewId: 'iv-0', businessName: 'Test Tiffins', hit: true }),
    step({ id: 'e-shared', kind: 'shared' }),
  ],
  hits: [{ id: 'h-1', reason: 'interview_no_show', at: '2026-12-01T06:00:00Z', interviewId: 'iv-0', reversed: false }],
};

const payments: PaymentsView = {
  due: [],
  paid: [{ id: 'pay-1', kind: 'job_seeker_fee', amountPaise: 49_900, paidAt: '2026-12-01T06:00:00Z', method: 'bank_transfer', referenceLast4: '4821', receiptUrl: 'https://app.test/r/1', invoiceUrl: null }],
  refunds: [{ id: 'rf-1', amountPaise: 49_900, status: 'approved', dueBy: '2026-12-20', paidAt: null, referenceLast4: null }],
  payoutDetails: { type: 'upi', masked: 'ra•••@okaxis' },
};

describe.each(['hi', 'kn'] as const)('no English is left over in %s on a screen full of server data', (language) => {
  beforeEach(() => {
    searchParams.current = {};
    jest.clearAllMocks();
  });
  const words = { hi: { shift: 'दिन की शिफ्ट', booked: 'इंटरव्यू तय', way: 'बैंक ट्रांसफर', work: 'हाउसकीपिंग' }, kn: { shift: 'ಹಗಲು ಶಿಫ್ಟ್', booked: 'ಇಂಟರ್ವ್ಯೂ ನಿಗದಿಯಾಗಿದೆ', way: 'ಬ್ಯಾಂಕ್ ಟ್ರಾನ್ಸ್‌ಫರ್', work: 'ಹೌಸ್‌ಕೀಪಿಂಗ್' } }[language];

  it('one job', async () => {
    searchParams.current = { jobId: 'job-1' };
    const api = fakeApi({ config: configWith(true), suitableJobs: async () => jobsPage([suitableJob()]) });
    await renderWithApp(<V2Provider><LiveJ4Job /></V2Provider>, { api, account: account({ profiles: [jsProfile] }), language });
    expect(await screen.findByText(new RegExp(words.shift))).toBeTruthy();
    expect(screen.getAllByText(words.work).length).toBeGreaterThan(0);
    expect(englishLeft()).toEqual([]);
  });

  it('one person', async () => {
    searchParams.current = { vacancyId: 'v-1', ref: 'ref-1' };
    const api = fakeApi({ config: configWith(true), suitablePeople: async () => peoplePage([suitablePerson()]) });
    await renderWithApp(<V2Provider><LiveB4Candidate /></V2Provider>, { api, account: account({ profiles: [bizProfile] }), language });
    expect(await screen.findByTestId('b4-facts')).toHaveTextContent(new RegExp(words.work));
    expect(englishLeft()).toEqual([]);
  });

  it('my jobs, with an offer, an interview, a warning and the guarantee', async () => {
    const api = fakeApi({ journey: async () => journey, home: async () => runningJsHome() });
    await renderWithApp(<V2Provider><LiveJ7MyJobs /></V2Provider>, { api, account: account({ profiles: [jsProfile] }), language });
    expect(await screen.findByTestId('j7-entry-e-booked')).toHaveTextContent(new RegExp(words.booked));
    expect(englishLeft()).toEqual([]);
  });

  it('my payments, with a refund on its way', async () => {
    const api = fakeApi({ payments: async () => payments });
    await renderWithApp(<V2Provider><LiveQ1Payment /></V2Provider>, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id, language });
    expect(await screen.findByTestId('q1-paid-pay-1')).toHaveTextContent(new RegExp(words.way));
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
