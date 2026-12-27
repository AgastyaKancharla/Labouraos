import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError, networkError } from '@/api/errors';
import { PIN_PROOF } from '@/api/types';
import { addDays, todayKeyIst } from '@/components/form';
import { router } from '@/test/expo-router-mock';
import { readToEnd } from '@/test/readToEnd';
import { account, formOptions, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { mockStepsApi } from '@/verify/mockSteps';
import { PAGE_PASS_REQUEST_ID, type StepsApi } from '@/verify/stepsApi';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import J1Register from '../screens/J1Register';
import { V2Provider } from '../store';
import { ALREADY_WITH_TEAM } from './jobSeekerForm';
import LiveJ1Register from './LiveJ1Register';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const today = todayKeyIst();
/** Born on 1 January seventeen years ago: 17 on every day of this year. */
const YEAR_OF_A_17_YEAR_OLD = String(Number(today.slice(0, 4)) - 17);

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

const registered = async () => ({ profile: { ...jsProfile, id: 'p-new', code: 'JS-2001', displayName: 'Meena' }, existing: false });

const TOKEN = 'c'.repeat(64);
/** The person's own link, as the server issues it after the sign-up. */
const sheetLink = async () => ({ url: `https://app.test/p/register/${TOKEN}` });
const NEEDED = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'agreement_terms'];

function spied(withoutCode = true): jest.Mocked<StepsApi> {
  const steps = mockStepsApi(0, undefined, { withoutCode });
  for (const key of Object.keys(steps) as (keyof StepsApi)[]) jest.spyOn(steps, key);
  return steps as jest.Mocked<StepsApi>;
}

const draw = (api = fakeApi(), me = account(), steps: StepsApi = spied()) =>
  renderWithApp(
    <V2Provider>
      <StepsApiProvider api={steps}>
        <LiveJ1Register />
      </StepsApiProvider>
    </V2Provider>,
    { api, account: me },
  );

const next = () => fireEvent.press(screen.getByTestId('j1-next'));

async function typeDob(day: string, month: string, year: string) {
  await fireEvent.changeText(await screen.findByTestId('j1-dob-day'), day);
  // Two digits, and the months open by themselves.
  // "1" may still become 12: the months open with a tap.
  if (day.length === 1 && Number(day) < 4) await fireEvent.press(screen.getByLabelText('Month: Choose'));
  await fireEvent.press(await screen.findByText(month));
  await fireEvent.changeText(screen.getByTestId('j1-dob-year'), year);
}

/** The age step with an adult's date of birth: lands on the work step. */
async function passAge() {
  await typeDob('10', 'March', '1995');
  await next();
  await screen.findByTestId('j1-trade-Cook');
}

/** The travel control: + or − until it says this many km (it starts at 8). */
async function setKm(km: number) {
  const now = () => screen.getByTestId('j1-travel-slider').props.accessibilityValue.now as number;
  while (now() !== km) await fireEvent.press(screen.getByLabelText(now() < km ? 'More distance' : 'Less distance'));
}

/** Opens the calendar and taps a day, turning to its month first. */
async function pickDay(day: string) {
  await fireEvent.press(screen.getByText('Pick a date'));
  if (!screen.queryByTestId(`j1-start-day-${day}`)) await fireEvent.press(screen.getByLabelText('Month after'));
  await fireEvent.press(screen.getByTestId(`j1-start-day-${day}`));
}

/** Every step answered up to the permission step (Cook, 5 years, BTM Layout, 10 km, ₹16,000 to ₹20,000 a month…). */
async function fillToPermission() {
  await passAge();
  await fireEvent.press(screen.getByTestId('j1-trade-Cook'));
  await next();
  for (let n = 0; n < 5; n += 1) await fireEvent.press(screen.getByLabelText('More years as Cook'));
  await next();
  await fireEvent.press(screen.getByTestId('j1-area-BTM Layout'));
  await next();
  await setKm(10);
  await next();
  await fireEvent.changeText(screen.getByTestId('j1-salary-min'), '16000');
  await fireEvent.changeText(screen.getByTestId('j1-salary-max'), '20000');
  await next();
  await fireEvent.press(screen.getByText('Day'));
  await pickDay(addDays(todayKeyIst(), 7));
  await fireEvent.press(screen.getByText('Full time'));
  await next();
  await fireEvent.changeText(screen.getByTestId('j1-name'), 'Meena Kumari');
  await fireEvent.press(screen.getByText('Female'));
  await next();
  await fireEvent.press(screen.getByText('Kannada'));
  await fireEvent.press(screen.getByText('Hindi'));
  await next();
  expect(screen.getByText('Read, then agree')).toBeTruthy();
}

async function tickAll() {
  await waitFor(() => expect(screen.queryByTestId('j1-terms-loading')).toBeNull());
  await readToEnd('j1-legal-full');
  for (const box of screen.getAllByRole('checkbox')) await fireEvent.press(box);
}

describe('the connected job seeker sign-up (LiveJ1Register)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('starts empty: no made-up date, name, work or area', async () => {
    const api = fakeApi();
    await draw(api);
    expect((await screen.findByTestId('j1-dob-day')).props.value).toBe('');
    expect(screen.getByTestId('j1-dob-year').props.value).toBe('');
    expect(screen.getByLabelText('Month: Choose')).toBeTruthy();
    expect(screen.getByText('1 of 10')).toBeTruthy();
    await passAge();
    expect(screen.queryByTestId('j1-chosen')).toBeNull();
    for (const sample of [/Ravi/, /LB-20481/, /JP Nagar 8th Phase/, /83284/]) expect(screen.queryByText(sample)).toBeNull();
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
  });

  it('the whole sign-up sends exactly the old form\'s request, then shows the real name and Laboura ID', async () => {
    const api = fakeApi({ registerJobSeeker: registered, sheetLink });
    const steps = spied();
    await draw(api, account(), steps);
    await passAge();
    expect(api.ageCheck).toHaveBeenCalledWith('1995-03-10');
    // Work: the server's list. Years start unanswered.
    await fireEvent.press(screen.getByTestId('j1-trade-Cook'));
    await next();
    await next();
    expect(screen.getByTestId('j1-years-red-0')).toBeTruthy();
    for (let n = 0; n < 5; n += 1) await fireEvent.press(screen.getByLabelText('More years as Cook'));
    await next();
    // Where you stay: an area from the server's list, with its PIN code.
    await fireEvent.press(screen.getByTestId('j1-area-BTM Layout'));
    expect(screen.getByTestId('j1-area')).toHaveTextContent('BTM Layout');
    expect(screen.getByTestId('j1-pincode').props.value).toBe('560076');
    await next();
    await setKm(10);
    await next();
    // Salary: typed in rupees, starts empty.
    expect(screen.getByTestId('j1-salary-min').props.value).toBe('');
    expect(screen.getByTestId('j1-range')).toHaveTextContent(/Usual top pay for your experience.*Cook.*up to ₹/);
    await fireEvent.changeText(screen.getByTestId('j1-salary-min'), '16000');
    await fireEvent.changeText(screen.getByTestId('j1-salary-max'), '20000');
    await next();
    await fireEvent.press(screen.getByText('Day'));
    await pickDay(addDays(todayKeyIst(), 7));
    await fireEvent.press(screen.getByText('Full time'));
    await next();
    expect(screen.getByTestId('j1-name').props.value).toBe('');
    await fireEvent.changeText(screen.getByTestId('j1-name'), '  Meena Kumari ');
    await fireEvent.press(screen.getByText('Female'));
    await next();
    await fireEvent.press(screen.getByText('Kannada'));
    await fireEvent.press(screen.getByText('Hindi'));
    await next();
    // Permission: the server's own terms and ticks. Nothing has been sent yet.
    expect(await screen.findByText('Use my details to find me jobs.')).toBeTruthy();
    expect(screen.getByText('Offers (if you want)')).toBeTruthy();
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
    expect(steps.submitConsent).not.toHaveBeenCalled();
    // A partner's code can be typed, and nobody has to: the box is one quiet row until it is opened.
    expect(screen.queryByTestId('j1-partner-code')).toBeNull();
    await fireEvent.press(screen.getByTestId('j1-partner-row'));
    expect(screen.getByTestId('j1-partner-code').props.value).toBe('');
    // The ticks wait for the end of the text.
    await fireEvent.press(screen.getByText('Job matching'));
    expect(screen.getAllByRole('checkbox').every((box) => !box.props.accessibilityState.checked)).toBe(true);
    await next();
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
    await tickAll();
    // After saving, the reloaded account has the new profile.
    api.me = jest.fn(async () => account({ profiles: [{ ...jsProfile, id: 'p-new', code: 'JS-2001', displayName: 'Meena' }] }));
    await next();
    await waitFor(() => expect(api.registerJobSeeker).toHaveBeenCalledTimes(1));
    expect(api.registerJobSeeker.mock.calls[0]?.[0]).toEqual({
      fullName: 'Meena Kumari',
      dateOfBirth: '1995-03-10',
      gender: 'female',
      messageLanguage: 'en',
      bestTimeToCall: '09-21',
      area: 'BTM Layout',
      pincode: '560076',
      pin: { latitude: 12.9166, longitude: 77.6101 },
      travelKm: 10,
      trades: [{ trade: 'Cook', years: 5 }],
      availableFrom: addDays(today, 7),
      lookingSince: today,
      salaryMinPaise: 1_600_000,
      salaryMaxPaise: 2_000_000,
      salaryPeriod: 'monthly',
      shift: 'day',
      jobType: 'full_time',
      languagesSpoken: ['Kannada', 'Hindi'],
      heardFrom: 'laboura_app',
    });
    // PIN sign-in: no code goes with a sign-up.
    expect(api.registerJobSeeker.mock.calls[0]?.[1]).toEqual({ requestId: PIN_PROOF, code: '' });
    // "You are in": the name he typed and the code the server gave.
    expect(await screen.findByTestId('j1-done-name')).toHaveTextContent('Your profile is ready, Meena Kumari');
    // The ID card has only what he typed and the server's code; nobody is called verified.
    expect(screen.getByTestId('j1-done-card')).toHaveTextContent(/Not verified yet.*Meena Kumari.*Cook · 5 years.*BTM Layout · up to 10 km from home.*Wants ₹16,000.*Day · Full time.*ID JS-2001.*Kannada, Hindi/);
    expect(screen.queryByText(/\bfee\b|₹499|to pay\b/i)).toBeNull();
    // His ticks are saved on his own link, once, with the hash of the text he saw.
    expect(api.sheetLink).toHaveBeenCalledWith('p-new', 'registration');
    expect(steps.submitConsent).toHaveBeenCalledTimes(1);
    expect(steps.submitConsent).toHaveBeenCalledWith(TOKEN, PAGE_PASS_REQUEST_ID, [...NEEDED, 'promotions'], 'mock-hash');
    expect(screen.getByTestId('j1-done-next')).toHaveTextContent(/2 steps left.*Take a selfie.*Show your government ID/);
    expect(screen.getByTestId('j1-go-on')).toHaveTextContent('Finish my profile');
    expect(screen.queryByText(/VERIFIED|Verified|LB-/)).toBeNull();
    expect(api.me).toHaveBeenCalled();
    expect(api.setLastProfile).toHaveBeenCalledWith('p-new');
    expect(router.replace).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('j1-home'));
    expect(router.replace).toHaveBeenCalledWith('/v2/J2Home');
    await fireEvent.press(screen.getByTestId('j1-go-on'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/J9Verify');
  });

  it('a partner code goes with the sign-up; one the server refuses is said here, and nothing typed is lost', async () => {
    const refusal = new ApiError({ status: 422, messages: ['staff words'], body: { code: 'REFERRAL_UNUSABLE', field: 'referralCode' } });
    const registerJobSeeker = jest.fn().mockRejectedValueOnce(refusal).mockImplementation(registered);
    const api = fakeApi({ registerJobSeeker, sheetLink });
    await draw(api);
    await fillToPermission();
    await tickAll();
    await fireEvent.press(screen.getByTestId('j1-partner-row'));
    await fireEvent.changeText(screen.getByTestId('j1-partner-code'), 'rf-0042 ');
    await next();
    expect(await screen.findByTestId('j1-note')).toHaveTextContent('This partner code does not work. Check it with the person who gave it, or leave it empty.');
    expect(registerJobSeeker.mock.calls[0]?.[0]).toMatchObject({ fullName: 'Meena Kumari', referralCode: 'RF-0042' });
    expect(screen.getByTestId('j1-partner-code').props.value).toBe('RF-0042');

    // Left empty, the sign-up goes on without it.
    await fireEvent.changeText(screen.getByTestId('j1-partner-code'), '');
    await next();
    await waitFor(() => expect(registerJobSeeker).toHaveBeenCalledTimes(2));
    expect(registerJobSeeker.mock.calls[1]?.[0]).not.toHaveProperty('referralCode');
  });

  it('a link that wants a code: the sign-up is saved, and the permission is said to be still to do', async () => {
    const api = fakeApi({ registerJobSeeker: registered, sheetLink });
    const steps = spied(false);
    await draw(api, account(), steps);
    await fillToPermission();
    await tickAll();
    await next();
    expect(await screen.findByTestId('j1-done-name')).toBeTruthy();
    expect(steps.submitConsent).not.toHaveBeenCalled();
    expect(screen.getByTestId('j1-done-next')).toHaveTextContent(/3 steps left.*Your permission/);
    expect(screen.getByTestId('j1-go-on')).toHaveTextContent('Finish my profile');
  });

  it('with the new interviews: the two steps left come first, and the jobs are one tap away', async () => {
    const api = fakeApi({ registerJobSeeker: registered, sheetLink, config: async () => ({ ...(await withSupport()), appInterviews: true }) });
    await draw(api, account(), spied());
    await fillToPermission();
    await tickAll();
    await next();
    expect(await screen.findByTestId('j1-done-name')).toBeTruthy();
    expect(screen.getByTestId('j1-done-next')).toHaveTextContent(/2 steps left/);
    expect(screen.getByTestId('j1-go-on')).toHaveTextContent('Finish my profile');
    await fireEvent.press(screen.getByTestId('j1-jobs'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/J3Jobs');
  });

  it('the terms do not load: no ticks and nothing is sent; "Try again" brings the page', async () => {
    const api = fakeApi({ registerJobSeeker: registered, sheetLink });
    const steps = spied();
    const real = steps.legalDocument.getMockImplementation()!;
    steps.legalDocument.mockRejectedValue(networkError());
    await draw(api, account(), steps);
    await fillToPermission();
    expect(await screen.findByTestId('j1-terms-failed')).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    await next();
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
    steps.legalDocument.mockImplementation(real);
    await fireEvent.press(screen.getByTestId('j1-terms-retry'));
    expect(await screen.findByText('Use my details to find me jobs.')).toBeTruthy();
  });

  it('the pictures are the works of the server\'s own list, and "All work" opens the whole list', async () => {
    const more = { salaryMinPaise: 1_500_000, salaryMaxPaise: 2_000_000, legalMinimumPaise: 2_340_000 };
    const api = fakeApi({ formOptions: async () => ({ ...formOptions, trades: [...formOptions.trades, { id: 't-barista', name: 'Barista', ...more }] }) });
    await draw(api);
    await passAge();
    expect(screen.getByText('Or tap a picture')).toBeTruthy();
    // No picture for a work the server does not have, and none made up for one without a picture.
    expect(screen.queryByText('Waiter')).toBeNull();
    expect(screen.queryByText('Barista')).toBeNull();
    await fireEvent.press(screen.getByTestId('j1-all-work'));
    expect(screen.queryByText('Or tap a picture')).toBeNull();
    await fireEvent.press(screen.getByTestId('j1-trade-Barista'));
    // Picked: its chip shows, and the pictures are back.
    expect(screen.getByLabelText('Remove Barista')).toBeTruthy();
    expect(screen.getByText('Or tap a picture')).toBeTruthy();
    // Another word for a work finds it, and says why.
    await fireEvent.changeText(screen.getByTestId('j1-work-search'), 'chef');
    expect(screen.getByTestId('j1-trade-Cook')).toHaveTextContent(/^Cook.*also called: chef/);
  });

  it('the salary card: + starts at the usual pay of the server, − and + move it, and more than usual is said', async () => {
    const api = fakeApi();
    await draw(api);
    await passAge();
    await fireEvent.press(screen.getByTestId('j1-trade-Cook'));
    await next();
    await fireEvent.press(screen.getByText('I am new, or less than 1 year'));
    await next();
    await fireEvent.press(screen.getByTestId('j1-area-JP Nagar'));
    await next();
    await setKm(5);
    await next();
    await fireEvent.press(screen.getByLabelText('Raise: Least pay you will accept'));
    expect(screen.getByTestId('j1-salary-min').props.value).toBe('16000');
    await fireEvent.press(screen.getByLabelText('Raise: Least pay you will accept'));
    expect(screen.getByTestId('j1-salary-min').props.value).toBe('17000');
    await fireEvent.press(screen.getByLabelText('Lower: Least pay you will accept'));
    expect(screen.getByTestId('j1-salary-min').props.value).toBe('16000');
    expect(screen.getByTestId('j1-range')).toHaveTextContent(/Usual top pay for your experience.*Cook.*up to ₹/);
    expect(screen.queryByTestId('j1-usual')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('j1-salary-min'), '40000');
    expect(screen.getByTestId('j1-usual')).toHaveTextContent(/^You may not get a job at this pay\. Most businesses pay up to/);
    await fireEvent.press(screen.getByTestId('j1-use-usual'));
    expect(screen.queryByTestId('j1-usual')).toBeNull();
    // How many jobs that is, the server does not say: no number is made up.
    expect(screen.queryByText(/\d+ jobs/)).toBeNull();
  });

  it('registered on a call before: the first step offers a call or a call-back, before any typing', async () => {
    const api = fakeApi({ config: withSupport, requestCallback: async () => ({ id: 'cb-1' }) });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('j1-before'));
    expect(screen.getByTestId('j1-before-card')).toHaveTextContent(/Registered on a call before\?/);
    expect(await screen.findByTestId('j1-before-card-call')).toHaveTextContent('Call Laboura · +91 80000 00000');
    await fireEvent.press(screen.getByTestId('j1-before-card-ask'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledWith(expect.objectContaining({ profileId: null, topic: 'registration', when: 'now' })));
    expect(await screen.findByTestId('j1-before-card-ask-done')).toBeTruthy();
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
  });

  it('with WhatsApp codes on, another number: "Use that number" signs out and opens log-in', async () => {
    const api = fakeApi({ config: async () => ({ ...(await withSupport()), pinNeedsCode: true }) });
    await draw(api);
    expect(await screen.findByText('Joined on a call with another number?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j1-before'));
    expect(screen.getByTestId('j1-before-card')).toHaveTextContent(/Joined with another number\?.*Log in with that number\. Your details are already there\./);
    expect(await screen.findByTestId('j1-before-card-call')).toBeTruthy();
    expect(screen.getByTestId('j1-before-card-ask')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j1-before-card-use'));
    await waitFor(() => expect(router.replace).toHaveBeenLastCalledWith('/v2/S2Login?mode=Returning%20user'));
    expect(api.signOut).toHaveBeenCalled();
  });

  it('an area with phases asks which part; the distance says which areas it covers', async () => {
    const phase = (n: string, latitude: number) => ({ name: `BTM Layout ${n}`, city: 'Bengaluru', latitude, longitude: 77.6 });
    const api = fakeApi({
      places: async (q: string) => (q === 'BTM Layout' ? [phase('1st Stage', 12.91), phase('2nd Stage', 12.93)] : []),
      placesAround: async () => [{ name: 'Jayanagar', km: 2 }, { name: 'Koramangala', km: 4 }, { name: 'Hebbal', km: 14 }],
    });
    await draw(api);
    await passAge();
    await fireEvent.press(screen.getByTestId('j1-trade-Cook'));
    expect(screen.getByTestId('j1-chosen')).toHaveTextContent(/You chose.*1 of 3.*Cook/);
    await next();
    await fireEvent.press(screen.getByText('I am new, or less than 1 year'));
    await next();
    await fireEvent.press(screen.getByTestId('j1-area-BTM Layout'));
    await fireEvent.press(await screen.findByText('2nd Stage'));
    expect(screen.getByTestId('j1-area')).toHaveTextContent('BTM Layout 2nd Stage');
    expect(screen.getByTestId('j1-pincode').props.value).toBe('560076');
    await next();
    await setKm(3);
    expect(await screen.findByTestId('j1-covers')).toHaveTextContent('Covers 1 areaJayanagar');
    await setKm(5);
    expect(screen.getByTestId('j1-covers')).toHaveTextContent('Covers 2 areasJayanagar · Koramangala1 more area than 3 km');
    // The whole city and the whole State; the slider also answers a screen reader.
    await fireEvent.press(screen.getByText('Whole Bengaluru'));
    expect(screen.getByTestId('j1-travel-km')).toHaveTextContent('Whole Bengaluru');
    expect(screen.getByTestId('j1-covers')).toHaveTextContent('Covers 3 areasJayanagar · Koramangala · Hebbal');
    await fireEvent.press(screen.getByText('Whole Karnataka', { exact: true }));
    expect(screen.getByTestId('j1-covers')).toHaveTextContent('We look for jobs anywhere in Karnataka.');
    expect(screen.queryByTestId('j1-travel-map')).toBeNull();
    await fireEvent(screen.getByTestId('j1-travel-slider'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(screen.getByTestId('j1-travel-km')).toHaveTextContent('30 km');
  });

  it('every language: more than the common ten, found by another name, or typed', async () => {
    const api = fakeApi();
    const { LanguagePicker } = jest.requireActual<typeof import('./LanguagePicker')>('./LanguagePicker');
    const { ALL_LANGUAGES } = jest.requireActual<typeof import('../data/languages')>('../data/languages');
    expect(ALL_LANGUAGES.length).toBeGreaterThan(190);
    expect(new Set(ALL_LANGUAGES.map((l) => l.name)).size).toBe(ALL_LANGUAGES.length);
    const change = jest.fn();
    await renderWithApp(<LanguagePicker values={['Kannada']} onChange={change} />, { api, account: account() });
    await fireEvent.press(screen.getByTestId('lang-more'));
    await fireEvent.changeText(screen.getByTestId('lang-search'), 'lambadi');
    await fireEvent.press(screen.getByTestId('lang-Banjara'));
    expect(change).toHaveBeenLastCalledWith(['Kannada', 'Banjara']);
    await fireEvent.changeText(screen.getByTestId('lang-search'), 'zzz tongue');
    await fireEvent.press(screen.getByTestId('lang-own'));
    expect(change).toHaveBeenLastCalledWith(['Kannada', 'Zzz tongue']);
  });

  it('own work, "Use my location" and the other choices are sent as the server names them', async () => {
    const api = fakeApi({ registerJobSeeker: registered });
    await draw(api, account({ contactMe: true }));
    await passAge();
    // A work that is not in the list, in his own words, and one from the list.
    await fireEvent.changeText(screen.getByTestId('j1-work-search'), 'Tailor');
    await fireEvent.press(screen.getByTestId('j1-add-own'));
    await fireEvent.press(screen.getByTestId('j1-trade-Kitchen helper'));
    await next();
    await fireEvent.press(screen.getAllByText('I am new, or less than 1 year')[0]);
    await fireEvent.press(screen.getByLabelText('More years as Kitchen helper'));
    await fireEvent.press(screen.getByLabelText('More years as Kitchen helper'));
    await next();
    // The phone's place only finds the area: the exact position is not kept or sent.
    await fireEvent.press(screen.getByTestId('j1-locate'));
    expect(await screen.findByTestId('j1-area')).toHaveTextContent('BTM Layout');
    await next();
    await setKm(5);
    await next();
    await fireEvent.changeText(screen.getByTestId('j1-salary-min'), '16000');
    await fireEvent.changeText(screen.getByTestId('j1-salary-max'), '18000');
    await next();
    await fireEvent.press(screen.getByText('Any shift'));
    await fireEvent.press(screen.getByText('Now'));
    await fireEvent.press(screen.getByText('Stay at the workplace'));
    await next();
    await fireEvent.changeText(screen.getByTestId('j1-name'), 'Arul Raj');
    await fireEvent.press(screen.getByText('Male'));
    await next();
    await fireEvent.press(screen.getByText('Tamil'));
    await next();
    await tickAll();
    api.me = jest.fn(async () => account({ contactMe: true, profiles: [{ ...jsProfile, id: 'p-new', code: 'JS-2001' }] }));
    await next();
    await waitFor(() => expect(api.registerJobSeeker).toHaveBeenCalledTimes(1));
    expect(api.registerJobSeeker.mock.calls[0]?.[0]).toEqual({
      fullName: 'Arul Raj',
      dateOfBirth: '1995-03-10',
      gender: 'male',
      messageLanguage: 'en',
      bestTimeToCall: '09-21',
      area: 'BTM Layout',
      pincode: '560076',
      // The area's centre, with no GPS accuracy: not the phone's own position.
      pin: { latitude: 12.92, longitude: 77.61 },
      travelKm: 5,
      trades: [
        { trade: 'other', otherName: 'Tailor', years: 0 },
        { trade: 'Kitchen helper', years: 2 },
      ],
      availableFrom: today,
      lookingSince: today,
      salaryMinPaise: 1_600_000,
      salaryMaxPaise: 1_800_000,
      salaryPeriod: 'monthly',
      shift: 'any',
      jobType: 'live_in',
      languagesSpoken: ['Tamil'],
      heardFrom: 'laboura_app',
    });
    // He ticked "Laboura may call me" at sign-in: the team's call is promised.
    expect(await screen.findByTestId("j1-done-next")).toHaveTextContent(/3 steps left/);
  });

  it('under 18 stops on the first step: nothing is sent, not even the age check', async () => {
    const api = fakeApi();
    await draw(api);
    await typeDob('1', 'January', YEAR_OF_A_17_YEAR_OLD);
    await next();
    expect(await screen.findByTestId('j1-under18')).toHaveTextContent(/You are under 18/);
    expect(screen.getByText('1 of 10')).toBeTruthy();
    expect(screen.queryByTestId('j1-work-search')).toBeNull();
    expect(api.ageCheck).not.toHaveBeenCalled();
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
  });

  it('the server has the last word on age', async () => {
    const api = fakeApi({ ageCheck: async () => ({ adult: false }) });
    await draw(api);
    await typeDob('10', 'March', '1995');
    await next();
    expect(await screen.findByTestId('j1-under18')).toBeTruthy();
    expect(screen.queryByTestId('j1-work-search')).toBeNull();
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
  });

  it('a date that is not real is asked again', async () => {
    const api = fakeApi();
    await draw(api);
    await typeDob('30', 'February', '1995');
    await next();
    expect(screen.getByTestId('j1-note')).toHaveTextContent('There is no such date. Please check the day, the month and the year.');
    expect(api.ageCheck).not.toHaveBeenCalled();
  });

  it('a step with an answer missing stays put, says what is missing and sends nothing', async () => {
    const api = fakeApi();
    await draw(api);
    await passAge();
    await next(); // no work picked
    expect(screen.queryByTestId('j1-note')).toBeNull();
    expect(screen.getByText('2 of 10')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j1-trade-Cook'));
    await next();
    await fireEvent.press(screen.getByText('I am new, or less than 1 year'));
    await next();
    await next(); // no area picked
    expect(screen.getByTestId('j1-area-search-red')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j1-area-JP Nagar'));
    await next();
    // The distance starts at 8 km, so this step never has a missing answer.
    expect(screen.getByTestId('j1-travel-km')).toHaveTextContent('8 km');
    await setKm(3);
    await next();
    // The salary he hopes for cannot be below the lowest one.
    await fireEvent.changeText(screen.getByTestId('j1-salary-min'), '20000');
    await next();
    expect(screen.getByTestId('j1-salary-max-red')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('j1-salary-max'), '15000');
    await next();
    expect(screen.getByText('This is less than your least pay.')).toBeTruthy();
    expect(screen.getByText('6 of 10')).toBeTruthy();
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
  });

  it('at most three kinds of work (the server\'s limit): a fourth is refused, a second own work replaces the first', async () => {
    const more = { salaryMinPaise: 1_500_000, salaryMaxPaise: 2_000_000, legalMinimumPaise: 2_340_000 };
    const api = fakeApi({
      formOptions: async () => ({ ...formOptions, trades: [...formOptions.trades, { id: 't-driver', name: 'Driver', ...more }, { id: 't-guard', name: 'Security guard', ...more }] }),
    });
    await draw(api);
    await passAge();
    await fireEvent.press(screen.getByTestId('j1-trade-Cook'));
    await fireEvent.press(screen.getByTestId('j1-trade-Driver'));
    await fireEvent.changeText(screen.getByTestId('j1-work-search'), 'Tailor');
    await fireEvent.press(screen.getByTestId('j1-add-own'));
    expect(screen.getByText('Tailor')).toBeTruthy();
    // A second own work changes the one "other" row the old form has.
    await fireEvent.changeText(screen.getByTestId('j1-work-search'), 'Painter');
    await fireEvent.press(screen.getByTestId('j1-add-own'));
    expect(screen.getByText('Painter')).toBeTruthy();
    expect(screen.queryByText('Tailor')).toBeNull();
    // Three are picked: a fourth is not added.
    await fireEvent.press(screen.getByTestId('j1-trade-Security guard'));
    expect(screen.getByTestId('j1-note')).toHaveTextContent('You can pick up to 3. Remove one to add another.');
    // A picked work shows twice (its chip and its row in the list); the refused one only in the list.
    expect(screen.getAllByText('Cook')).toHaveLength(2);
    expect(screen.getAllByText('Security guard')).toHaveLength(1);
  });

  it('the permission ticks are needed: without all of them nothing is sent', async () => {
    const api = fakeApi({ registerJobSeeker: registered });
    await draw(api);
    await fillToPermission();
    await waitFor(() => expect(screen.queryByTestId('j1-terms-loading')).toBeNull());
    // Before the end of the text: no tick is asked for yet, only the reading.
    await next();
    expect(screen.queryByText('Please tick this to continue')).toBeNull();
    expect(screen.getByTestId('j1-legal-wait')).toHaveTextContent('Read to the end first');
    await readToEnd('j1-legal-full');
    await next();
    // Five permissions and the terms are needed; "Offers" is his choice.
    expect(screen.getAllByText('Please tick this to continue')).toHaveLength(6);
    // The reason stands beside the button too: the boxes can be far up the page.
    expect(screen.getByTestId('j1-tick-missing')).toHaveTextContent('Tick the box marked in red to go on.');
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(7);
    // The terms tick stands first, then the permissions.
    for (const box of boxes.slice(0, 5)) await fireEvent.press(box);
    await next();
    expect(screen.getAllByText('Please tick this to continue')).toHaveLength(1);
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
    // The privacy notice is the app's real screen.
    await fireEvent.press(screen.getByTestId('j1-privacy'));
    expect(router.push).toHaveBeenCalledWith('/v2/X4Privacy');
  });

  it('a number the team already registered on a call: "call Laboura", never the server\'s staff wording', async () => {
    const api = fakeApi({
      config: withSupport,
      registerJobSeeker: async () => {
        throw new ApiError({
          status: 409,
          messages: ['Already registered — open it. A job seeker with this mobile number already exists'],
          body: { statusCode: 409, code: 'VALIDATION_FAILED', message: 'Already registered — open it. A job seeker with this mobile number already exists' },
        });
      },
    });
    await draw(api);
    await fillToPermission();
    await tickAll();
    await next();
    expect(await screen.findByTestId('j1-note')).toHaveTextContent(ALREADY_WITH_TEAM);
    expect(ALREADY_WITH_TEAM).toBe("This number is already with Laboura's team. Talk to them and they will help you go on.");
    // More than a number to call: a call-back can be asked for here.
    expect(screen.getByTestId('j1-ask')).toBeTruthy();
    expect(screen.getByTestId('j1-call')).toHaveTextContent('Call Laboura +91 80000 00000');
    expect(screen.queryByText(/Already registered/)).toBeNull();
    expect(screen.queryByTestId('j1-done-name')).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('a field the server refuses: back on that step with our own words', async () => {
    const api = fakeApi({
      registerJobSeeker: async () => {
        throw new ApiError({ status: 400, messages: ['minSalary cannot be greater than maxSalary'], body: { statusCode: 400, code: 'VALIDATION_FAILED', message: 'minSalary cannot be greater than maxSalary' } });
      },
    });
    await draw(api);
    await fillToPermission();
    await tickAll();
    await next();
    expect(await screen.findByTestId('j1-note')).toHaveTextContent('Please check the salary you typed.');
    expect(screen.getByText('6 of 10')).toBeTruthy();
    expect(screen.queryByText(/minSalary/)).toBeNull();
  });

  it('no network: says so, keeps the answers, and the same button tries again', async () => {
    const register = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(await registered());
    const api = fakeApi({ registerJobSeeker: register });
    await draw(api);
    await fillToPermission();
    await tickAll();
    await next();
    expect(await screen.findByTestId('j1-note')).toHaveTextContent('Could not reach Laboura. Check your internet and try again.');
    expect(screen.getByText('Read, then agree')).toBeTruthy();
    await next();
    expect(await screen.findByTestId('j1-done-name')).toHaveTextContent('Your profile is ready, Meena Kumari');
    expect(api.registerJobSeeker).toHaveBeenCalledTimes(2);
  });

  it('a profile that already exists is opened: home, no second record', async () => {
    const api = fakeApi({ registerJobSeeker: async () => ({ profile: { ...jsProfile, code: null }, existing: true }) });
    await draw(api);
    await fillToPermission();
    await tickAll();
    await next();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/J2Home'));
    expect(screen.queryByTestId('j1-done-name')).toBeNull();
  });

  it('someone who already has a job seeker profile goes straight home', async () => {
    const api = fakeApi();
    await draw(api, account({ profiles: [jsProfile] }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/J2Home'));
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
  });

  it('the work list that cannot be loaded offers a retry', async () => {
    const options = jest.fn().mockRejectedValueOnce(networkError());
    const api = fakeApi({ formOptions: options });
    await draw(api);
    await typeDob('10', 'March', '1995');
    await next();
    const retry = await screen.findByTestId('j1-retry');
    options.mockResolvedValue(formOptions);
    await fireEvent.press(retry);
    expect(await screen.findByTestId('j1-trade-Cook')).toBeTruthy();
  });

  describe('the switch in J1Register', () => {
    beforeEach(() => {
      process.env.EXPO_PUBLIC_V2 = '1';
    });
    afterEach(() => {
      delete process.env.EXPO_PUBLIC_V2;
    });

    it('the connected build draws the real sign-up, empty', async () => {
      await renderWithApp(
        <V2Provider>
          <J1Register />
        </V2Provider>,
        { api: fakeApi(), account: account() },
      );
      expect((await screen.findByTestId('j1-dob-day')).props.value).toBe('');
      expect(screen.queryByText(/Ravi/)).toBeNull();
    });
  });
});
