import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { todayKeyIst } from '@/components/form';
import { openSecureSheet } from '@/sheet/openSheet';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { checkAge, emptyJobSeeker, salaryHint, validateJobSeeker } from './form';
import RegisterJobSeeker from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('@/sheet/openSheet', () => ({ openSecureSheet: jest.fn(async () => 'returned') }));

beforeEach(() => jest.clearAllMocks());

const today = todayKeyIst();
const month = today.slice(5, 7);

async function pickDob(year: number, day = '10') {
  await fireEvent.press(screen.getByTestId('js-dob'));
  await fireEvent.press(screen.getByTestId(`js-dob-year-${year}`));
  await fireEvent.press(screen.getByTestId(`js-dob-day-${year}-${month}-${day}`));
}

async function choose(testID: string, value: string) {
  await fireEvent.press(screen.getByTestId(testID));
  await fireEvent.press(screen.getByTestId(`${testID}-option-${value}`));
}

const next = () => fireEvent.press(screen.getByTestId('js-wizard-next'));

/** Age step: pick a date of birth and press Continue (lands on the work step). */
async function passAge(year = 1995) {
  await screen.findByTestId('js-age');
  await pickDob(year);
  await next();
  await screen.findByTestId('js-trade');
}

describe('job seeker form rules', () => {
  it('stops under 18 and lets 18 through (to the day)', () => {
    expect(checkAge('', '2026-11-14')).toBe('missing');
    expect(checkAge('2008-11-15', '2026-11-14')).toBe('under18');
    expect(checkAge('2008-11-14', '2026-11-14')).toBe('ok');
  });

  it('requires the agent form fields and a sensible salary range', () => {
    const errors = validateJobSeeker({ ...emptyJobSeeker('en'), salaryMinPaise: 2_000_000, salaryMaxPaise: 1_000_000 });
    expect(Object.keys(errors)).toEqual(
      expect.arrayContaining(['fullName', 'gender', 'area', 'pincode', 'travelKm', 'trade0', 'years0', 'availableFrom', 'shift', 'jobType', 'languagesSpoken', 'salaryMax']),
    );
    expect(errors.salaryMax).toBe('jobSeeker.maxBelowMin');
  });

  it('warns when the minimum is above the market range (monthly only)', () => {
    const cook = { id: 't', name: 'Cook', salaryMinPaise: 1_600_000, salaryMaxPaise: 2_600_000, legalMinimumPaise: 0 };
    expect(salaryHint(cook, { salaryMinPaise: 3_000_000, salaryPeriod: 'monthly' })?.aboveRange).toBe(true);
    expect(salaryHint(cook, { salaryMinPaise: 2_000_000, salaryPeriod: 'monthly' })?.aboveRange).toBe(false);
    expect(salaryHint(cook, { salaryMinPaise: 3_000_000, salaryPeriod: 'daily' })).toBeNull();
  });
});

describe('Register a job seeker', () => {
  it('start date pills, and a pencil on the check goes back and returns straight to the check', async () => {
    const api = fakeApi();
    await renderWithApp(<RegisterJobSeeker />, { api, account: account() });
    await passAge();
    await fireEvent.press(screen.getByTestId('js-trade-Cook'));
    await next();
    await fireEvent.changeText(screen.getByTestId('js-name'), 'Ravi Kumar');
    await fireEvent.press(screen.getByTestId('js-gender-male'));
    await next();
    await fireEvent.press(screen.getByTestId('js-languages-Kannada'));
    await next();
    await choose('js-area', 'BTM Layout');
    await fireEvent.press(screen.getByTestId('js-travel-5'));
    await next();
    await fireEvent.press(screen.getByTestId('js-when-tomorrow'));
    expect(screen.getByTestId('js-available-value')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('js-shift-any'));
    await fireEvent.press(screen.getByTestId('js-job-type-part_time'));
    await next();
    await fireEvent.changeText(screen.getByTestId('js-salary-min'), '15000');
    await fireEvent.changeText(screen.getByTestId('js-salary-max'), '20000');
    await next();
    expect(screen.getByTestId('js-edit-when-value')).toHaveTextContent('Tomorrow · Any · Part time');
    await fireEvent.press(screen.getByTestId('js-edit-you'));
    expect(screen.getByText('Step 3 of 8 · About you')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('js-name'), 'Ravi K');
    await next();
    expect(screen.getByText('Step 8 of 8 · Check and save')).toBeTruthy();
    expect(screen.getByTestId('js-edit-you-value')).toHaveTextContent('Ravi K · Male');
  });

  it('the server has the last word on age (POST /me/register/age-check)', async () => {
    const api = fakeApi({ ageCheck: async () => ({ adult: false }) });
    await renderWithApp(<RegisterJobSeeker />, { api, account: account() });
    await screen.findByTestId('js-age');
    await pickDob(1995);
    await next();
    expect(await screen.findByTestId('js-under18')).toBeTruthy();
    expect(api.ageCheck).toHaveBeenCalledWith(`1995-${month}-10`);
  });

  it('asks the date of birth first and stops politely under 18, keeping nothing', async () => {
    const api = fakeApi();
    await renderWithApp(<RegisterJobSeeker />, { api, account: account() });
    await screen.findByTestId('js-age');
    const year = Number(today.slice(0, 4)) - 17;
    await pickDob(year);
    await next();
    expect(screen.getByTestId('js-under18')).toHaveTextContent(/18 or older/);
    expect(screen.queryByTestId('js-form')).toBeNull();
    expect(api.ageCheck).not.toHaveBeenCalled(); // stopped on the phone; nothing was sent
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
  });

  it('stays on a step with a problem, shows only that step\'s red messages, and sends nothing', async () => {
    const api = fakeApi();
    await renderWithApp(<RegisterJobSeeker />, { api, account: account() });
    await passAge();
    expect(screen.getByText('Step 2 of 8 · Work')).toBeTruthy();
    await next(); // no work picked
    expect(screen.getByTestId('js-errors')).toHaveTextContent('Please fix the fields marked in red.');
    expect(screen.getByTestId('js-trade-error')).toBeTruthy();
    // Pick a work (a pick starts at 0 years: new to the work is fine) and move on.
    await fireEvent.press(screen.getByTestId('js-trade-Cook'));
    expect(screen.getByTestId('js-years-0-value')).toHaveTextContent('0');
    await next();
    // About you: the next step starts clean, then shows its own problems.
    expect(screen.queryByTestId('js-errors')).toBeNull();
    await next();
    expect(screen.getByTestId('js-errors')).toBeTruthy();
    expect(screen.getByTestId('js-gender-error')).toBeTruthy();
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
  });

  it('"Something else" asks for the work name; up to 3 works; years per work', async () => {
    await renderWithApp(<RegisterJobSeeker />, { api: fakeApi(), account: account() });
    await passAge();
    await fireEvent.press(screen.getByTestId('js-trade-__other__'));
    await next();
    expect(screen.getByText('This one is still empty.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('js-trade-other-0'), 'Tailor');
    await fireEvent.press(screen.getByTestId('js-years-0-plus'));
    await fireEvent.press(screen.getByTestId('js-years-0-plus'));
    expect(screen.getByTestId('js-years-0-value')).toHaveTextContent('2');
    await fireEvent.press(screen.getByTestId('js-trade-Cook'));
    await fireEvent.press(screen.getByTestId('js-trade-Kitchen helper'));
    // Three works picked: three year steppers; un-picking one removes its stepper.
    expect(screen.getByTestId('js-years-2')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('js-trade-Cook'));
    expect(screen.queryByTestId('js-years-2')).toBeNull();
  });

  it('a fresh OTP to my own number confirms the filled form; then the secure steps (consent → selfie → ID → ₹499)', async () => {
    const api = fakeApi({
      registerJobSeeker: async () => ({ profile: { ...jsProfile, code: 'JS-2001' }, existing: false }),
      sheetLink: async () => ({ url: 'https://app.test/p/register/tok' }),
    });
    await renderWithApp(<RegisterJobSeeker />, { api, account: account() });
    // After saving, the reloaded account has the new profile.
    api.me = jest.fn(async () => account({ profiles: [jsProfile] }));
    await passAge();
    // Step 2: work
    await fireEvent.press(screen.getByTestId('js-trade-Cook'));
    for (let n = 0; n < 5; n++) await fireEvent.press(screen.getByTestId('js-years-0-plus'));
    await next();
    // Step 3: about you
    await fireEvent.changeText(screen.getByTestId('js-name'), 'Ravi Kumar');
    await fireEvent.press(screen.getByTestId('js-gender-male'));
    await next();
    // Step 4: languages
    await fireEvent.press(screen.getByTestId('js-languages-Kannada'));
    await next();
    // Step 5: where
    await choose('js-area', 'BTM Layout');
    expect(screen.getByTestId('js-pincode').props.value).toBe('560076');
    await fireEvent.press(screen.getByTestId('js-travel-10'));
    await next();
    // Step 6: when and how
    await fireEvent.press(screen.getByTestId('js-when-pick'));
    await fireEvent.press(screen.getByTestId('js-available'));
    await fireEvent.press(screen.getByTestId(`js-available-day-${today}`));
    await fireEvent.press(screen.getByTestId('js-shift-day'));
    await fireEvent.press(screen.getByTestId('js-job-type-full_time'));
    await next();
    // Step 7: salary
    await fireEvent.changeText(screen.getByTestId('js-salary-min'), '30000');
    await fireEvent.changeText(screen.getByTestId('js-salary-max'), '32000');
    expect(screen.getByTestId('js-salary-hint')).toHaveTextContent('Usual pay for Cook in Bengaluru: ₹16,000 to ₹26,000 a month.');
    expect(screen.getByTestId('js-salary-warning')).toHaveTextContent(/₹26,000 or more counts as suitable/);
    await next();
    // Step 8: check and save
    expect(screen.getByTestId('js-edit-you-value')).toHaveTextContent('Ravi Kumar · Male');
    expect(screen.getByTestId('js-edit-work-value')).toHaveTextContent('Cook · 5 yrs');
    expect(screen.getByTestId('js-edit-pay-value')).toHaveTextContent('₹30,000 – ₹32,000 a month');
    await fireEvent.press(screen.getByTestId('js-wizard-next'));
    // The OTP step: nothing is sent until the code is typed.
    expect(api.registerJobSeeker).not.toHaveBeenCalled();
    await fireEvent.press(await screen.findByTestId('js-register-otp-send'));
    expect(api.sendStepUp).toHaveBeenCalledWith('register', undefined);
    await fireEvent.changeText(await screen.findByTestId('js-register-otp-code'), '123456');
    await waitFor(() => expect(api.registerJobSeeker).toHaveBeenCalled());
    expect(api.registerJobSeeker.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        fullName: 'Ravi Kumar',
        dateOfBirth: `1995-${month}-10`,
        gender: 'male',
        bestTimeToCall: '09-21',
        area: 'BTM Layout',
        pincode: '560076',
        pin: { latitude: 12.9166, longitude: 77.6101 }, // no GPS: the area's centre
        travelKm: 10,
        trades: [{ trade: 'Cook', years: 5 }],
        lookingSince: today,
        salaryMinPaise: 3_000_000,
        salaryMaxPaise: 3_200_000,
        salaryPeriod: 'monthly',
        languagesSpoken: ['Kannada'],
        heardFrom: 'laboura_app',
      }),
    );
    expect(api.registerJobSeeker.mock.calls[0][1]).toEqual({ requestId: 'step-1', code: '123456' });
    // 1 Dec: saved → straight into the app; Home offers the remaining steps.
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/home'));
    expect(openSecureSheet).not.toHaveBeenCalled();
  });
});
