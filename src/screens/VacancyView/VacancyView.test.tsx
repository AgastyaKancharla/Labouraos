import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import { searchParams } from '@/test/expo-router-mock';
import { account, bizProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { vacancyView } from '@/test/v3bFixtures';
import VacancyViewScreen, { editChanges } from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const opts = (api: ReturnType<typeof fakeApi>) => ({ api, account: account({ profiles: [bizProfile] }), activeProfileId: 'p-biz' });
const conflict = () => new ApiError({ status: 409, messages: ['Waiting for the fee'], body: { statusCode: 409, code: 'NOT_ALLOWED', message: 'Waiting for the fee' } });

describe("A vacancy's own page (v3, 6 Dec 2026)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    searchParams.current = { vacancyId: 'v-1' };
  });

  it('shows the details, everyone shown with how far they got (first names only), and past interviews', async () => {
    const api = fakeApi({ vacancyView: jest.fn(async () => vacancyView()) });
    await renderWithApp(<VacancyViewScreen />, opts(api));
    expect(await screen.findByTestId('vacancy-details')).toHaveTextContent(/1 of 2 filled/);
    expect(screen.getByTestId('vacancy-details')).toHaveTextContent(/General · 9:00 AM–6:00 PM|General · 09:00–18:00/);
    expect(screen.getByTestId('vacancy-pipeline-p-1')).toHaveTextContent(/Ravi · 27 yrs · Housekeeping · 3 yrs experience/);
    expect(screen.getByTestId('vacancy-pipeline-p-1')).toHaveTextContent(/Joined/);
    expect(screen.getByTestId('vacancy-pipeline-p-2')).toHaveTextContent(/Not selected/);
    expect(screen.getByTestId('vacancy-pipeline-p-2')).toHaveTextContent(/Experience/);
    expect(screen.getByTestId('vacancy-past-iv-2')).toHaveTextContent(/Anil/);
    expect(screen.getByTestId('vacancy-upcoming-none')).toBeTruthy();
    expect(api.vacancyView).toHaveBeenCalledWith('p-biz', 'v-1');
  });

  it('the owner changes it, then confirms the changes with a code', async () => {
    const api = fakeApi({
      vacancyView: jest.fn(async () => vacancyView()),
      shifts: jest.fn(async () => [{ id: 'sh-1', name: 'General', startTime: '09:00', endTime: '18:00', label: 'General 09:00–18:00', category: 'day' as const }]),
      editVacancy: jest.fn(async () => vacancyView({ openings: 3, status: 'awaiting_otp' })),
      confirmVacancyEdit: jest.fn(async () => vacancyView({ openings: 3, status: 'open' })),
    });
    await renderWithApp(<VacancyViewScreen />, opts(api));
    await fireEvent.press(await screen.findByTestId('vacancy-edit-open'));
    await fireEvent.press(screen.getByTestId('vacancy-edit-save'));
    expect(await screen.findByText('Nothing has changed yet.')).toBeTruthy();
    expect(api.editVacancy).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('vacancy-edit-openings'), '3');
    await fireEvent.press(screen.getByTestId('vacancy-edit-save'));
    await waitFor(() => expect(api.editVacancy).toHaveBeenCalledWith('p-biz', 'v-1', { openings: 3 }));

    expect(await screen.findByTestId('vacancy-confirm')).toHaveTextContent(/Confirm it with a code/);
    await fireEvent.press(screen.getByTestId('vacancy-confirm-otp-send'));
    expect(api.sendStepUp).toHaveBeenCalledWith('confirm_vacancy', undefined);
    await fireEvent.changeText(await screen.findByTestId('vacancy-confirm-otp-code'), '123456');
    await waitFor(() => expect(api.confirmVacancyEdit).toHaveBeenCalledWith('p-biz', 'v-1', { otp: { requestId: 'step-1', code: '123456' }, ownerToldMinimumWage: false }));
    expect(await screen.findByTestId('vacancy-notice')).toHaveTextContent(/searching with the new details/);
    expect(screen.queryByTestId('vacancy-confirm')).toBeNull();
  });

  it('below the legal minimum: the edit needs the tick, and so does the confirm the server asks for', async () => {
    const api = fakeApi({
      vacancyView: jest.fn(async () => vacancyView()),
      shifts: jest.fn(async () => []),
      editVacancy: jest.fn(async () => vacancyView({ salaryMinPaise: 1_500_000, status: 'awaiting_otp' })),
    });
    await renderWithApp(<VacancyViewScreen />, opts(api));
    await fireEvent.press(await screen.findByTestId('vacancy-edit-open'));
    await fireEvent.changeText(screen.getByTestId('vacancy-edit-salary-min'), '15000');
    expect(screen.getByTestId('vacancy-edit-save')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('vacancy-edit-tick'));
    await fireEvent.press(screen.getByTestId('vacancy-edit-save'));
    await waitFor(() => expect(api.editVacancy).toHaveBeenCalledWith('p-biz', 'v-1', { salaryMinPaise: 1_500_000, ownerToldMinimumWage: true }));
  });

  it('closes it with a reason; a close the server refuses is explained', async () => {
    const api = fakeApi({
      vacancyView: jest.fn(async () => vacancyView()),
      closeVacancy: jest.fn().mockRejectedValueOnce(conflict()).mockResolvedValueOnce(vacancyView({ status: 'closed', canEdit: false, canClose: false })),
    });
    await renderWithApp(<VacancyViewScreen />, opts(api));
    await fireEvent.press(await screen.findByTestId('vacancy-close-open'));
    await fireEvent.press(screen.getByTestId('vacancy-close-confirm'));
    expect(api.closeVacancy).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('I found someone myself'));
    await fireEvent.press(screen.getByTestId('vacancy-close-confirm'));
    expect(await screen.findByTestId('vacancy-close-problem')).toHaveTextContent(/waiting for the fee or the joining day/);
    await fireEvent.press(screen.getByTestId('vacancy-close-confirm'));
    await waitFor(() => expect(api.closeVacancy).toHaveBeenLastCalledWith('p-biz', 'v-1', { reason: 'filled_elsewhere', note: '' }));
    expect(await screen.findByTestId('vacancy-notice')).toHaveTextContent(/closed/);
    expect(screen.getByTestId('vacancy-closed-note')).toBeTruthy();
    expect(screen.queryByTestId('vacancy-edit-open')).toBeNull();
  });

  it('a manager sees it all but cannot change or close it', async () => {
    const api = fakeApi({ vacancyView: jest.fn(async () => vacancyView({ canEdit: false, canClose: false })) });
    await renderWithApp(<VacancyViewScreen />, { api, account: account({ profiles: [{ ...bizProfile, businessRole: 'manager' }] }), activeProfileId: 'p-biz' });
    expect(await screen.findByTestId('vacancy-owner-only')).toBeTruthy();
    expect(screen.queryByTestId('vacancy-edit-open')).toBeNull();
    expect(screen.queryByTestId('vacancy-close-open')).toBeNull();
  });

  it('a changed vacancy waits for its contact person: someone else is told to use the SMS link, no code box', async () => {
    const api = fakeApi({ vacancyView: jest.fn(async () => vacancyView({ status: 'awaiting_otp', canConfirm: false })) });
    await renderWithApp(<VacancyViewScreen />, opts(api));
    expect(await screen.findByTestId('vacancy-confirm-by-sms')).toHaveTextContent(/link we sent you on WhatsApp/);
    expect(screen.queryByTestId('vacancy-confirm')).toBeNull();
  });

  it('editChanges sends only what changed', () => {
    const v = vacancyView();
    expect(editChanges(v, { openings: 2, salaryMinPaise: 2_400_000, salaryMaxPaise: 2_600_000, salaryPeriod: 'monthly', shiftId: 'sh-1', startDate: '2099-12-04', experience: '1', description: '', ownerTold: false })).toEqual({});
    expect(editChanges(v, { openings: 2, salaryMinPaise: 2_400_000, salaryMaxPaise: null, salaryPeriod: 'daily', shiftId: 'sh-2', startDate: '2099-12-10', experience: '3', description: ' Day shift ', ownerTold: false })).toEqual({
      salaryMaxPaise: null, salaryPeriod: 'daily', shiftId: 'sh-2', startDate: '2099-12-10', experienceYears: 3, description: 'Day shift',
    });
  });
});
