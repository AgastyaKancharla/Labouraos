import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import { PIN_PROOF, type BusinessShift } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizHome, bizProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { vacancyView } from '@/test/v3bFixtures';
import Q6Vacancy from '../screens/Q6Vacancy';
import { V2Provider } from '../store';
import { fieldsOf, vacancyChanges } from './bizParts';
import LiveQ6Vacancy from './LiveQ6Vacancy';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const general: BusinessShift = { id: 'sh-1', name: 'General', startTime: '09:00', endTime: '18:00', label: 'General 09:00–18:00', category: 'day' };
const base = {
  config: async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const, jobsAndPeople: true }),
  home: async () => bizHome({ tracker: { ...bizHome().tracker, approval: 'approved' } }),
  shifts: async () => [general],
  vacancyView: async () => vacancyView(),
};
const refused = (status: number, body: Record<string, unknown>) => new ApiError({ status, messages: ['staff words'], body });
const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<V2Provider><LiveQ6Vacancy /></V2Provider>, { api, account: account({ pinSet: true, phoneVerified: false, profiles: [bizProfile] }) });

async function typePin(pin: string) {
  await fireEvent.changeText(await screen.findByTestId('q6-confirm-pin'), pin);
  await fireEvent.press(screen.getByTestId('q6-confirm-go'));
}

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = { vacancyId: 'v-1' };
});

describe('one connected vacancy (LiveQ6Vacancy)', () => {
  it('shows the server\'s details, people and interviews, and no sample value', async () => {
    const api = fakeApi(base);
    await show(api);
    const details = await screen.findByTestId('q6-details');
    expect(api.vacancyView).toHaveBeenCalledWith('p-biz', 'v-1');
    expect(details).toHaveTextContent(/1 of 2 filled/);
    expect(details).toHaveTextContent(/₹24,000 to ₹26,000 a month/);
    expect(details).toHaveTextContent(/General · 9:00 AM to 6:00 PM/);
    expect(screen.getByTestId('q6-person-p-1')).toHaveTextContent(/Ravi · 27 years old · Housekeeping · 3 years of work.*Joined .*4 Dec 2026.*Joined/);
    expect(screen.getByTestId('q6-person-p-2')).toHaveTextContent(/Anil.*Experience.*Not selected/);
    expect(screen.getByTestId('q6-interview-iv-2')).toHaveTextContent(/Anil.*Not selected/);
    expect(screen.queryByText(/₹15,000/)).toBeNull();
    expect(screen.queryByText(/₹354/)).toBeNull();
    expect(screen.queryByText(/Suresh/)).toBeNull();
    expect(screen.queryByText(/ends in 3 days/)).toBeNull();
  });

  it('an open vacancy leads to the people who suit it; a closed one does not', async () => {
    const open = await show(fakeApi(base));
    await fireEvent.press(await screen.findByTestId('q6-people'));
    expect(router.push).toHaveBeenCalledWith('/v2/B3People?vacancyId=v-1');
    await open.unmount();
    await show(fakeApi({ ...base, vacancyView: async () => vacancyView({ status: 'closed', canEdit: false, canClose: false }) }));
    await screen.findByTestId('q6-details');
    expect(screen.queryByTestId('q6-people')).toBeNull();
  });

  it('while there is no list of people in the app, no button leads to an empty page', async () => {
    await show(fakeApi({ ...base, config: async () => ({ ...(await base.config()), jobsAndPeople: false }) }));
    await screen.findByTestId('q6-details');
    expect(screen.queryByTestId('q6-people')).toBeNull();
  });

  it('sends only what changed, then confirms the change with the PIN', async () => {
    const api = fakeApi({
      ...base,
      editVacancy: async () => vacancyView({ openings: 3, status: 'awaiting_otp' }),
      confirmVacancyEdit: async () => vacancyView({ openings: 3, status: 'open' }),
    });
    await show(api);
    await fireEvent.press(await screen.findByTestId('q6-edit-open'));
    await fireEvent.press(screen.getByTestId('q6-save'));
    expect(await screen.findByTestId('q6-problem')).toHaveTextContent('Nothing has changed yet.');
    expect(api.editVacancy).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText('More people'));
    await fireEvent.changeText(screen.getByTestId('q6-pay-to'), '27000');
    await fireEvent.press(screen.getByTestId('q6-save'));
    await waitFor(() => expect(api.editVacancy).toHaveBeenCalledWith('p-biz', 'v-1', { openings: 3, salaryMaxPaise: 2_700_000 }));

    expect(await screen.findByTestId('q6-confirm-card')).toBeTruthy();
    await typePin('4821');
    await waitFor(() => expect(api.confirmVacancyEdit).toHaveBeenCalledWith('p-biz', 'v-1', { otp: { requestId: PIN_PROOF, code: '4821' }, ownerToldMinimumWage: false }));
    expect(await screen.findByTestId('q6-notice')).toHaveTextContent('Your vacancy is confirmed.');
    await waitFor(() => expect(screen.queryByTestId('q6-confirm-card')).toBeNull());
    expect(api.sendStepUp).not.toHaveBeenCalled();
  });

  it('a wrong PIN shows the plain error and the vacancy stays unconfirmed', async () => {
    const confirmVacancyEdit = jest.fn().mockRejectedValue(refused(400, { code: 'PIN_INVALID', attemptsLeft: 4 }));
    await show(fakeApi({ ...base, vacancyView: async () => vacancyView({ status: 'awaiting_otp' }), confirmVacancyEdit }));
    await typePin('1111');
    expect(await screen.findByTestId('q6-confirm-error')).toHaveTextContent('Wrong PIN. 4 tries left.');
    expect(screen.getByTestId('q6-confirm-card')).toBeTruthy();
    expect(screen.queryByTestId('q6-notice')).toBeNull();
  });

  it('pay under the legal minimum needs the tick, and the tick goes with the change', async () => {
    const api = fakeApi({ ...base, editVacancy: async () => vacancyView({ salaryMinPaise: 2_000_000, status: 'awaiting_otp' }) });
    await show(api);
    await fireEvent.press(await screen.findByTestId('q6-edit-open'));
    await fireEvent.changeText(screen.getByTestId('q6-pay-from'), '20000');
    expect(screen.getByTestId('q6-below')).toHaveTextContent(/about ₹23,376 a month/);
    await fireEvent.press(screen.getByTestId('q6-save'));
    expect(screen.getByTestId('q6-missing')).toHaveTextContent('Please add: the tick about the legal minimum wage.');
    expect(api.editVacancy).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('I know the legal minimum wage'));
    await fireEvent.press(screen.getByTestId('q6-save'));
    await waitFor(() => expect(api.editVacancy).toHaveBeenCalledWith('p-biz', 'v-1', { salaryMinPaise: 2_000_000, ownerToldMinimumWage: true }));
  });

  it('when only the server knows the legal minimum, its refusal brings the tick', async () => {
    const editVacancy = jest
      .fn()
      .mockRejectedValueOnce(refused(409, { code: 'BELOW_MINIMUM_WAGE_TICK_REQUIRED', legalMinimumPaise: 2_500_000 }))
      .mockResolvedValue(vacancyView({ openings: 3, status: 'awaiting_otp' }));
    await show(fakeApi({ ...base, vacancyView: async () => vacancyView({ legalMinimumPaise: null }), editVacancy }));
    await fireEvent.press(await screen.findByTestId('q6-edit-open'));
    await fireEvent.press(screen.getByLabelText('More people'));
    await fireEvent.press(screen.getByTestId('q6-save'));
    expect(await screen.findByTestId('q6-below')).toHaveTextContent(/about ₹25,000 a month/);
    await fireEvent.press(screen.getByText('I know the legal minimum wage'));
    await fireEvent.press(screen.getByTestId('q6-save'));
    await waitFor(() => expect(editVacancy).toHaveBeenLastCalledWith('p-biz', 'v-1', { openings: 3, ownerToldMinimumWage: true }));
  });

  it('closing asks first, needs a reason, and sends it with the note', async () => {
    const api = fakeApi({ ...base, closeVacancy: async () => vacancyView({ status: 'closed', canEdit: false, canClose: false }) });
    await show(api);
    await fireEvent.press(await screen.findByTestId('q6-close-open'));
    expect(screen.getByTestId('q6-close-ask')).toHaveTextContent('Close this vacancy?');
    await fireEvent.press(screen.getByTestId('q6-close-yes'));
    expect(screen.getByTestId('q6-problem')).toHaveTextContent('Pick why you are closing it.');
    await fireEvent.press(screen.getByTestId('q6-close-no'));
    expect(api.closeVacancy).not.toHaveBeenCalled();

    await fireEvent.press(await screen.findByTestId('q6-close-open'));
    await fireEvent.press(screen.getByText('I found someone myself'));
    await fireEvent.changeText(screen.getByTestId('q6-close-note'), ' My cousin ');
    await fireEvent.press(screen.getByTestId('q6-close-yes'));
    await waitFor(() => expect(api.closeVacancy).toHaveBeenCalledWith('p-biz', 'v-1', { reason: 'filled_elsewhere', note: 'My cousin' }));
    expect(await screen.findByTestId('q6-notice')).toHaveTextContent('This vacancy is closed.');
    await waitFor(() => expect(screen.queryByTestId('q6-edit-open')).toBeNull());
    expect(screen.queryByTestId('q6-close-open')).toBeNull();
  });

  it('a close the server refuses says why in plain words', async () => {
    const closeVacancy = jest.fn().mockRejectedValue(refused(409, { code: 'VACANCY_NOT_CLOSABLE', why: 'hire_in_progress' }));
    await show(fakeApi({ ...base, closeVacancy }));
    await fireEvent.press(await screen.findByTestId('q6-close-open'));
    await fireEvent.press(screen.getByText('Another reason'));
    await fireEvent.press(screen.getByTestId('q6-close-yes'));
    await waitFor(() => expect(closeVacancy).toHaveBeenCalledWith('p-biz', 'v-1', { reason: 'other' }));
    expect(await screen.findByTestId('q6-problem')).toHaveTextContent(/someone you selected is waiting for the fee or the joining day/);
    expect(screen.queryByText('staff words')).toBeNull();
  });

  it('a selected person\'s fee: not spoken of while paying is switched off; switched on, only shown and never paid here', async () => {
    const person = vacancyView().pipeline.slice(0, 1).map((item) => ({ ...item, stage: 'selected' as const, placement: null }));
    const answers = { ...base, vacancyView: async () => vacancyView({ pipeline: person }) };
    const off = await show(fakeApi(answers));
    expect(await screen.findByTestId('q6-person-p-1')).toHaveTextContent(/Selected/);
    expect(screen.queryByTestId('q6-fee-due')).toBeNull();
    expect(screen.queryByText(/\bfee\b|not paid/i)).toBeNull();
    await off.unmount();

    process.env.EXPO_PUBLIC_V2 = '1';
    try {
      const api = fakeApi({ ...answers, config: async () => ({ ...(await base.config()), appPayments: true }) });
      await show(api);
      expect(await screen.findByTestId('q6-fee-due')).toHaveTextContent('You selected a person. The fee for them is not paid yet.');
      expect(screen.getByTestId('q6-pay-soon')).toHaveTextContent(/The owner can pay this by UPI in this app/);
      expect(api.payFirstHire).not.toHaveBeenCalled();
    } finally {
      delete process.env.EXPO_PUBLIC_V2;
    }
  });

  it('someone who is not the owner cannot change, close or confirm it', async () => {
    await show(fakeApi({ ...base, vacancyView: async () => vacancyView({ status: 'awaiting_otp', canEdit: false, canClose: false, canConfirm: false }) }));
    expect(await screen.findByTestId('q6-owner-only')).toBeTruthy();
    expect(screen.getByTestId('q6-confirm-other')).toBeTruthy();
    expect(screen.queryByTestId('q6-confirm-card')).toBeNull();
    expect(screen.queryByTestId('q6-edit-open')).toBeNull();
    expect(screen.queryByTestId('q6-close-open')).toBeNull();
  });

  it('empty: no one shown and no interviews', async () => {
    await show(fakeApi({ ...base, vacancyView: async () => vacancyView({ pipeline: [], upcoming: [], past: [] }) }));
    expect(await screen.findByTestId('q6-no-people')).toBeTruthy();
    expect(screen.getByTestId('q6-no-interviews')).toBeTruthy();
  });

  it('a vacancy that is not there, one that did not load, and no vacancy at all', async () => {
    const missing = await show(fakeApi({ ...base, vacancyView: jest.fn().mockRejectedValue(refused(404, { code: 'VACANCY_NOT_FOUND' })) }));
    expect(await screen.findByTestId('q6-not-found')).toBeTruthy();
    await missing.unmount();

    const failing = await show(fakeApi({ ...base, vacancyView: jest.fn().mockRejectedValueOnce(refused(500, {})).mockResolvedValue(vacancyView()) }));
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByTestId('q6-details')).toBeTruthy();
    await failing.unmount();

    searchParams.current = {};
    const api = fakeApi(base);
    await show(api);
    expect(await screen.findByTestId('q6-no-vacancy')).toBeTruthy();
    expect(api.vacancyView).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('q6-to-hiring'));
    expect(router.push).toHaveBeenCalledWith('/v2/B5Hiring');
  });

  it('works out the change field by field', () => {
    const v = vacancyView();
    expect(vacancyChanges(v, fieldsOf(v))).toEqual({});
    expect(vacancyChanges(v, { ...fieldsOf(v), salaryMaxPaise: null, shiftId: 'sh-2', startDate: '2099-12-10', experience: '3', description: ' Food ' })).toEqual({
      salaryMaxPaise: null,
      shiftId: 'sh-2',
      startDate: '2099-12-10',
      experienceYears: 3,
      description: 'Food',
    });
  });
});

describe('the switch', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('the connected build draws the connected screen', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><Q6Vacancy /></V2Provider>, { api: fakeApi(base), account: account({ profiles: [bizProfile] }) });
    expect(await screen.findByTestId('q6-details')).toBeTruthy();
    expect(screen.queryByTestId('q6-add-manager')).toBeNull();
  });
});
