import { ApiError, networkError } from '@/api/errors';
import { OTHER_TRADE, emptyJobSeeker, type JobSeekerDraft } from '@/screens/RegisterJobSeeker/form';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import {
  ALREADY_WITH_TEAM,
  CANNOT_FINISH_HERE,
  NOT_SAVED,
  STEP,
  addOwnTrade,
  dobKey,
  dobParts,
  dobUsable,
  firstProblem,
  jobSeekerProfile,
  maskedPhone,
  paiseOf,
  plainError,
  registerProblem,
  rupeesTyped,
  startChoiceOf,
  startDate,
  stepProblem,
  toggleTrade,
  tradeRows,
} from './jobSeekerForm';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const TODAY = '2026-12-25';
/** Stands in for the app's words: the key itself. */
const t = ((key: string) => key) as Parameters<typeof registerProblem>[0];

const refusal = (status: number, code: string | null, message: string, extra: Record<string, unknown> = {}) =>
  new ApiError({ status, messages: [message], body: { statusCode: status, message, ...(code ? { code } : {}), ...extra } });

const filled = (over: Partial<JobSeekerDraft> = {}): JobSeekerDraft => ({
  ...emptyJobSeeker('en'),
  dateOfBirth: '1995-03-10',
  ageConfirmed: true,
  fullName: 'Meena Kumari',
  gender: 'female',
  area: 'BTM Layout',
  pincode: '560076',
  travelKm: 10,
  trades: [{ trade: 'Cook', otherName: '', years: 5 }],
  availableFrom: TODAY,
  salaryMinPaise: 1_600_000,
  salaryMaxPaise: 2_000_000,
  shift: 'day',
  jobType: 'full_time',
  languagesSpoken: ['Kannada'],
  ...over,
});

describe('the connected job seeker form rules', () => {
  it('a typed date of birth is a real date or nothing', () => {
    expect(dobKey('10', 'March', '1995')).toBe('1995-03-10');
    expect(dobKey('1', 'January', '2000')).toBe('2000-01-01');
    expect(dobKey('29', 'February', '2024')).toBe('2024-02-29');
    expect(dobKey('29', 'February', '2023')).toBe('');
    expect(dobKey('31', 'April', '1990')).toBe('');
    expect(dobKey('0', 'May', '1990')).toBe('');
    expect(dobKey('', 'May', '1990')).toBe('');
    expect(dobKey('10', '', '1990')).toBe('');
    expect(dobKey('10', 'May', '90')).toBe('');
    expect(dobParts('1995-03-10')).toEqual({ day: '10', month: 'March', year: '1995' });
    expect(dobParts('')).toEqual({ day: '', month: '', year: '' });
    expect(dobUsable('1995-03-10', TODAY)).toBe(true);
    expect(dobUsable('2027-01-01', TODAY)).toBe(false);
    expect(dobUsable('1930-01-01', TODAY)).toBe(false);
    expect(dobUsable('', TODAY)).toBe(false);
  });

  it('"Now / In 1 week / In 1 month" become dates, and a date saved on an earlier day is asked again', () => {
    expect(startDate('Now', TODAY)).toBe('2026-12-25');
    expect(startDate('In 1 week', TODAY)).toBe('2027-01-01');
    expect(startDate('In 1 month', TODAY)).toBe('2027-01-24');
    expect(startChoiceOf('2027-01-01', TODAY)).toBe('In 1 week');
    expect(startChoiceOf('2026-12-20', TODAY)).toBe('');
    expect(startChoiceOf('', TODAY)).toBe('');
  });

  it('salaries are typed in rupees and kept in paise', () => {
    expect(paiseOf('16000')).toBe(1_600_000);
    expect(paiseOf('16,000')).toBe(1_600_000);
    expect(paiseOf('')).toBeNull();
    expect(paiseOf('0')).toBeNull();
    expect(rupeesTyped(1_600_000)).toBe('16000');
    expect(rupeesTyped(null)).toBe('');
  });

  it('work: up to three, years start unanswered, one "other" row', () => {
    const one = toggleTrade([], 'Cook');
    expect(one).toEqual({ rows: [{ trade: 'Cook', otherName: '', years: null }], full: false });
    expect(toggleTrade(one.rows, 'Cook').rows).toEqual([]);
    const own = addOwnTrade(one.rows, '  Tailor  ', ['Cook', 'Driver']);
    expect(own.rows[1]).toEqual({ trade: OTHER_TRADE, otherName: 'Tailor', years: null });
    // A typed name that is in the list picks the listed work.
    expect(addOwnTrade(own.rows, 'driver', ['Cook', 'Driver']).rows[2]).toEqual({ trade: 'Driver', otherName: '', years: null });
    expect(addOwnTrade(own.rows, 'Painter', ['Cook', 'Driver']).rows[1]).toEqual({ trade: OTHER_TRADE, otherName: 'Painter', years: null });
    const three = toggleTrade(toggleTrade(one.rows, 'Driver').rows, 'Helper').rows;
    expect(toggleTrade(three, 'Guard')).toEqual({ rows: three, full: true });
    expect(addOwnTrade(three, 'Tailor', ['Cook'])).toEqual({ rows: three, full: true });
    expect(addOwnTrade(one.rows, 'x', ['Cook'])).toEqual({ rows: one.rows, full: false });
    // The draft keeps one empty row, so the old form's rules still ask for a work.
    expect(tradeRows([])).toEqual([{ trade: '', otherName: '', years: null }]);
  });

  it('says what is missing step by step, with the old form\'s rules', () => {
    expect(firstProblem(filled(), TODAY)).toBeNull();
    expect(firstProblem(emptyJobSeeker('en'), TODAY)).toEqual({ step: STEP.age, text: 'Please add your date of birth.' });
    expect(stepProblem(STEP.work, filled({ trades: tradeRows([]) }), TODAY)).toBe('Please pick the work you do.');
    expect(stepProblem(STEP.work, filled({ trades: [{ trade: OTHER_TRADE, otherName: ' ', years: 0 }] }), TODAY)).toBe('Type the name of your work.');
    expect(stepProblem(STEP.years, filled({ trades: [{ trade: 'Cook', otherName: '', years: null }] }), TODAY)).toBe('Set the years for each work, or tap "I am new".');
    expect(stepProblem(STEP.years, filled({ trades: [{ trade: 'Cook', otherName: '', years: 0 }] }), TODAY)).toBeNull();
    expect(stepProblem(STEP.home, filled({ area: '' }), TODAY)).toBe('Pick your area from the list.');
    expect(stepProblem(STEP.home, filled({ pincode: '5600' }), TODAY)).toBe('Type the 6-digit PIN code of your area.');
    expect(stepProblem(STEP.travel, filled({ travelKm: null }), TODAY)).toBe('Please pick how far you can travel.');
    // A distance or shift this form does not offer (saved by the old form) is asked again.
    expect(stepProblem(STEP.travel, filled({ travelKm: 30 }), TODAY)).toBe('Please pick how far you can travel.');
    expect(stepProblem(STEP.when, filled({ shift: 'rotational' }), TODAY)).toBe('Please pick when you can work.');
    expect(stepProblem(STEP.salary, filled({ salaryMinPaise: null }), TODAY)).toBe('Please add the lowest pay you will take.');
    expect(stepProblem(STEP.salary, filled({ salaryMaxPaise: 1_000_000 }), TODAY)).toBe('The salary you hope for cannot be less than your lowest salary.');
    expect(stepProblem(STEP.when, filled({ availableFrom: '2026-12-01' }), TODAY)).toBe('Please pick when you can start.');
    expect(stepProblem(STEP.when, filled({ jobType: '' }), TODAY)).toBe('Please pick the kind of job.');
    expect(stepProblem(STEP.you, filled({ fullName: 'M' }), TODAY)).toBe('Please add your full name.');
    expect(stepProblem(STEP.you, filled({ gender: '' }), TODAY)).toBe('Please pick your gender.');
    expect(stepProblem(STEP.languages, filled({ languagesSpoken: [] }), TODAY)).toBe('Please pick at least one language.');
    expect(firstProblem(filled({ gender: '' }), TODAY)).toEqual({ step: STEP.you, text: 'Please pick your gender.' });
  });

  it('a refused sign-up is said in our own words, never the server\'s', () => {
    expect(registerProblem(t, refusal(409, 'VALIDATION_FAILED', 'Already registered — open it. A job seeker with this mobile number already exists'))).toEqual({ kind: 'already', text: ALREADY_WITH_TEAM });
    expect(registerProblem(t, refusal(409, 'PROFILE_EXISTS', 'You already have this profile'))).toEqual({ kind: 'exists' });
    expect(registerProblem(t, refusal(422, 'UNDER_18', 'You must be 18 or older to register'))).toEqual({ kind: 'under18' });
    expect(registerProblem(t, refusal(400, 'VALIDATION_FAILED', 'Job seeker must be at least 18 years old'))).toEqual({ kind: 'under18' });
    expect(registerProblem(t, refusal(400, 'VALIDATION_FAILED', 'One to three trades are required'))).toEqual({ kind: 'step', step: STEP.work, text: 'Please check the work you picked.' });
    expect(registerProblem(t, refusal(400, 'VALIDATION_FAILED', 'trades[0].yearsExperience must be a nonnegative integer'))).toMatchObject({ kind: 'step', step: STEP.years });
    expect(registerProblem(t, refusal(400, 'VALIDATION_FAILED', 'pincode is required'))).toMatchObject({ kind: 'step', step: STEP.home });
    expect(registerProblem(t, refusal(400, 'VALIDATION_FAILED', 'travelDistanceKm must be a positive integer'))).toMatchObject({ kind: 'step', step: STEP.travel });
    expect(registerProblem(t, refusal(400, 'VALIDATION_FAILED', 'minSalary cannot be greater than maxSalary'))).toMatchObject({ kind: 'step', step: STEP.salary });
    expect(registerProblem(t, refusal(400, 'VALIDATION_FAILED', 'availableFrom must be a valid YYYY-MM-DD date'))).toMatchObject({ kind: 'step', step: STEP.when });
    expect(registerProblem(t, refusal(400, 'VALIDATION_FAILED', 'name is required'))).toMatchObject({ kind: 'step', step: STEP.you });
    expect(registerProblem(t, refusal(400, 'VALIDATION_FAILED', 'At least one spoken language is required'))).toMatchObject({ kind: 'step', step: STEP.languages });
    expect(registerProblem(t, refusal(400, 'VALIDATION_FAILED', 'Something else', { field: 'dateOfBirth' }))).toMatchObject({ kind: 'step', step: STEP.age });
    expect(registerProblem(t, refusal(400, 'VALIDATION_FAILED', 'heardFrom is invalid'))).toEqual({ kind: 'other', text: NOT_SAVED });
    // A server that still wants a code: this build cannot send one.
    expect(registerProblem(t, refusal(400, 'OTP_INVALID', 'Wrong code'))).toEqual({ kind: 'other', text: CANNOT_FINISH_HERE });
    expect(registerProblem(t, networkError())).toEqual({ kind: 'other', text: 'common.networkError' });
    expect(registerProblem(t, new Error('boom'))).toEqual({ kind: 'other', text: 'common.error' });
    expect(registerProblem(t, refusal(409, 'DELETION_PENDING', 'This account is being deleted'))).toEqual({ kind: 'other', text: 'error.deletionPending' });
  });

  it('other failed calls never show a message written for staff', () => {
    expect(plainError(t, refusal(400, 'VALIDATION_FAILED', 'topic must be one of signup, payment'))).toBe('common.error');
    expect(plainError(t, networkError())).toBe('common.networkError');
  });

  it('finds the job seeker profile and masks the number', () => {
    const me = account({ profiles: [bizProfile, jsProfile] });
    expect(jobSeekerProfile(me, bizProfile)).toBe(jsProfile);
    expect(jobSeekerProfile(me, jsProfile)).toBe(jsProfile);
    expect(jobSeekerProfile(account({ profiles: [bizProfile] }), bizProfile)).toBeNull();
    expect(jobSeekerProfile(null, null)).toBeNull();
    expect(maskedPhone(account())).toBe('+91 ••••••4321');
    expect(maskedPhone(account({ phoneLast4: null }))).toBeNull();
  });
});
